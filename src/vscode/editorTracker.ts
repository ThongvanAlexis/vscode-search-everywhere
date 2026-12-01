/**
 * Watches the editor tabs: keeps the recent-files history (PyCharm's `EditorHistoryManager`) and
 * answers "which files are open / shown" for proximity and for the recent-files list.
 */
import * as vscode from 'vscode';
import { RecentHistory } from '../history/recentHistory';
import type { ProximityContext } from '../ranking/proximity';
import type { WorkspaceIndex } from './workspaceIndex';

const STORAGE_KEY = 'searchEverywhere.recentFiles';
const SAVE_DELAY_MS = 1000;

export function tabUri(tab: vscode.Tab | undefined): vscode.Uri | undefined {
  const input = tab?.input;
  if (input instanceof vscode.TabInputText) return input.uri;
  if (input instanceof vscode.TabInputTextDiff) return input.modified;
  if (input instanceof vscode.TabInputCustom) return input.uri;
  if (input instanceof vscode.TabInputNotebook) return input.uri;
  return undefined;
}

export class EditorTracker implements vscode.Disposable {
  private readonly history: RecentHistory;
  private readonly disposables: vscode.Disposable[] = [];
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly state: vscode.Memento,
    private readonly index: WorkspaceIndex,
    maxRecentFiles: number,
  ) {
    this.history = new RecentHistory(maxRecentFiles, state.get<string[]>(STORAGE_KEY, []));
    if (this.history.list().length === 0) {
      // First run: start from the tabs that are already open, the active one last so it ends up first.
      for (const uri of this.openUris()) this.history.touch(uri.toString());
    }
    this.recordActive();
    this.disposables.push(
      vscode.window.tabGroups.onDidChangeTabs(() => this.recordActive()),
      vscode.window.tabGroups.onDidChangeTabGroups(() => this.recordActive()),
    );
  }

  private recordActive(): void {
    const uri = tabUri(vscode.window.tabGroups.activeTabGroup.activeTab);
    if (uri && uri.scheme !== 'untitled' && this.history.touch(uri.toString())) {
      this.scheduleSave();
    }
  }

  /** Called when a recent file turns out to be gone. */
  forget(key: string): void {
    if (this.history.remove(key)) this.scheduleSave();
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.state.update(STORAGE_KEY, this.history.list()), SAVE_DELAY_MS);
  }

  /** Newest first, as URI strings. */
  recent(): readonly string[] {
    return this.history.list();
  }

  /** PyCharm's `getSelectedFiles`: the file shown in each editor group. */
  shownKeys(): Set<string> {
    const keys = new Set<string>();
    for (const group of vscode.window.tabGroups.all) {
      const uri = tabUri(group.activeTab);
      if (uri) keys.add(uri.toString());
    }
    return keys;
  }

  private openUris(): vscode.Uri[] {
    const uris: vscode.Uri[] = [];
    for (const group of vscode.window.tabGroups.all) {
      for (const tab of group.tabs) {
        const uri = tabUri(tab);
        if (uri && !tab.isActive) uris.push(uri);
      }
    }
    const active = tabUri(vscode.window.tabGroups.activeTabGroup.activeTab);
    if (active) uris.push(active);
    return uris;
  }

  proximity(): ProximityContext {
    const openFiles = new Set(this.openUris().map((u) => u.toString()));
    const active = tabUri(vscode.window.tabGroups.activeTabGroup.activeTab);
    if (!active) return { openFiles, currentDirectory: undefined, currentRoot: undefined };
    const file = this.index.describe(active);
    const slash = file.parentPath.indexOf('/');
    return {
      openFiles,
      currentDirectory: file.parentPath,
      currentRoot: slash >= 0 ? file.parentPath.slice(0, slash) : undefined,
    };
  }

  dispose(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      void this.state.update(STORAGE_KEY, this.history.list());
    }
    this.disposables.forEach((d) => d.dispose());
  }
}
