import * as vscode from 'vscode';
import type { Contributor } from './core/contributor';
import type { TabId } from './core/types';
import { type UsageRecord, UsageStats } from './history/usageStats';
import { ActionContributor } from './vscode/contributors/actionContributor';
import { FilesContributor, RecentFilesContributor } from './vscode/contributors/fileContributors';
import { SymbolContributor } from './vscode/contributors/symbolContributor';
import { TextContributor, type TextSearchOptions } from './vscode/contributors/textContributor';
import { EditorTracker } from './vscode/editorTracker';
import { explorerSelectedProject } from './vscode/explorerSelection';
import { SearchEverywhereUI } from './vscode/searchEverywhereUI';
import { readSettings } from './vscode/settings';
import { WorkspaceIndex } from './vscode/workspaceIndex';

const USAGE_KEY = 'searchEverywhere.commandUsage';

/** Returned by `activate`; used by the integration tests to drive the popup. */
export interface SearchEverywhereApi {
  readonly ui: SearchEverywhereUI;
  readonly index: WorkspaceIndex;
  readonly tracker: EditorTracker;
}

export function activate(context: vscode.ExtensionContext): SearchEverywhereApi {
  const settings = readSettings();
  const index = new WorkspaceIndex();
  const tracker = new EditorTracker(context.workspaceState, index, settings.maxRecentFiles);
  const usage = new UsageStats(context.globalState.get<Record<string, UsageRecord>>(USAGE_KEY, {}));
  const textOptions: TextSearchOptions = { caseSensitive: false, wholeWord: false, regex: false };
  const text = new TextContributor(textOptions, index);
  const actions = new ActionContributor(usage);

  const contributors: Contributor[] = [
    new RecentFilesContributor(tracker, index),
    new FilesContributor(tracker, index),
    new SymbolContributor('classes', tracker, index),
    new SymbolContributor('symbols', tracker, index),
    actions,
    text,
  ];
  const ui = new SearchEverywhereUI({
    contributors,
    tracker,
    usage,
    saveUsage: () => void context.globalState.update(USAGE_KEY, usage.toJSON()),
    textOptions,
    textSearchAvailable: text.available,
  });

  const open = (tab: TabId) => () => ui.show(tab);
  context.subscriptions.push(
    index,
    tracker,
    actions,
    ui,
    vscode.commands.registerCommand('searchEverywhere.open', open('all')),
    vscode.commands.registerCommand('searchEverywhere.openClasses', open('classes')),
    vscode.commands.registerCommand('searchEverywhere.openFiles', open('files')),
    vscode.commands.registerCommand('searchEverywhere.openSymbols', open('symbols')),
    vscode.commands.registerCommand('searchEverywhere.openActions', open('actions')),
    vscode.commands.registerCommand('searchEverywhere.openText', open('text')),
    vscode.commands.registerCommand('searchEverywhere.openInProject', (resource?: vscode.Uri) => {
      // From the explorer context menu: the project of the clicked file or folder.
      const target = resource ?? vscode.window.activeTextEditor?.document.uri;
      const project = target ? vscode.workspace.getWorkspaceFolder(target) : undefined;
      ui.show('all', project ? { project } : {});
    }),
    vscode.commands.registerCommand('searchEverywhere.openFromExplorer', async () => {
      // Shift Shift with the explorer focused: the project of the selected file or folder.
      const project = readSettings().followExplorerSelection ? await explorerSelectedProject() : undefined;
      ui.show('all', project ? { project } : {});
    }),
    vscode.commands.registerCommand('searchEverywhere.toggleEverything', () => ui.toggleEverything()),
    vscode.commands.registerCommand('searchEverywhere.nextTab', () => ui.nextTab(1)),
    vscode.commands.registerCommand('searchEverywhere.previousTab', () => ui.nextTab(-1)),
    vscode.commands.registerCommand('searchEverywhere.openToSide', () => ui.openActiveToSide()),
    vscode.commands.registerCommand('searchEverywhere.toggleMatchCase', () => ui.toggleTextOption('caseSensitive')),
    vscode.commands.registerCommand('searchEverywhere.toggleWholeWord', () => ui.toggleTextOption('wholeWord')),
    vscode.commands.registerCommand('searchEverywhere.toggleRegex', () => ui.toggleTextOption('regex')),
  );

  // Build the file list in the background so that the first Shift Shift is fast.
  void index.fresh();
  return { ui, index, tracker };
}

export function deactivate(): void {
  // Everything is disposed through context.subscriptions.
}
