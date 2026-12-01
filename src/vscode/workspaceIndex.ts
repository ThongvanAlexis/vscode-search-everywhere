/**
 * Keeps the list of workspace files in memory for the file search.
 *
 * The list comes from `workspace.findFiles` (ripgrep under the hood). File creations and deletions
 * mark it stale; it is rebuilt a moment after the last change, or when the popup needs it.
 */
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { SearchScope } from '../core/scope';
import { buildSnapshot, type FileIndexSnapshot, type IndexedFile, makeIndexedFile } from '../matching/fileIndex';
import { affectsSettings, excludeGlobs, readSettings } from './settings';

const REBUILD_DELAY_MS = 2000;

const EMPTY = buildSnapshot([]);

export class WorkspaceIndex implements vscode.Disposable {
  private snapshot: FileIndexSnapshot = EMPTY;
  /** One snapshot per workspace folder, keyed by the folder URI string. */
  private byRoot = new Map<string, FileIndexSnapshot>();
  private stale = true;
  private building: Promise<FileIndexSnapshot> | undefined;
  private rebuildTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly disposables: vscode.Disposable[] = [];
  /** True when the last build stopped at `maxIndexedFiles`. */
  truncated = false;

  constructor() {
    const watcher = vscode.workspace.createFileSystemWatcher('**/*', false, true, false);
    this.disposables.push(
      watcher,
      watcher.onDidCreate(() => this.markStale()),
      watcher.onDidDelete(() => this.markStale()),
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.markStale()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (affectsSettings(e)) this.markStale();
      }),
    );
  }

  /** The current list, possibly stale. */
  current(): FileIndexSnapshot {
    return this.snapshot;
  }

  /** The files of one project, or of all of them. Call `fresh()` first for an up-to-date list. */
  scoped(scope: SearchScope): FileIndexSnapshot {
    if (scope.kind === 'everything') return this.snapshot;
    return this.byRoot.get(scope.rootKey) ?? EMPTY;
  }

  /** The list, rebuilt first if files were created or deleted since the last build. */
  fresh(): Promise<FileIndexSnapshot> {
    if (this.building) return this.building;
    if (!this.stale) return Promise.resolve(this.snapshot);
    this.stale = false;
    this.building = this.build().finally(() => {
      this.building = undefined;
    });
    return this.building;
  }

  private markStale(): void {
    this.stale = true;
    if (this.rebuildTimer) clearTimeout(this.rebuildTimer);
    this.rebuildTimer = setTimeout(() => void this.fresh(), REBUILD_DELAY_MS);
  }

  private async build(): Promise<FileIndexSnapshot> {
    const settings = readSettings();
    const globs = excludeGlobs(settings);
    const exclude = globs.length === 0 ? null : `{${globs.join(',')}}`;
    const folders = vscode.workspace.workspaceFolders ?? [];
    const files: IndexedFile[] = [];
    const byRoot = new Map<string, FileIndexSnapshot>();
    let truncated = false;
    for (const folder of folders) {
      const remaining = settings.maxIndexedFiles - files.length;
      if (remaining <= 0) {
        truncated = true;
        break;
      }
      const uris = await vscode.workspace.findFiles(new vscode.RelativePattern(folder, '**/*'), exclude, remaining);
      if (uris.length >= remaining) truncated = true;
      const folderFiles = uris.map((uri) => indexedFile(uri, folder));
      files.push(...folderFiles);
      byRoot.set(folder.uri.toString().replace(/\/+$/, ''), buildSnapshot(folderFiles));
    }
    this.truncated = truncated;
    this.snapshot = buildSnapshot(files);
    this.byRoot = byRoot;
    return this.snapshot;
  }

  /** The index entry for a URI, or one made on the fly for a file outside the index. */
  describe(uri: vscode.Uri): IndexedFile {
    const known = this.snapshot.byAbsolutePath.get(uri.fsPath.replaceAll('\\', '/').toLowerCase());
    if (known) return known;
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    if (folder) return indexedFile(uri, folder);
    // Outside the workspace: the full path stands in for the full name.
    return makeIndexedFile(uri.toString(), uri.fsPath.replaceAll('\\', '/').replace(/^\/+/, ''), uri.fsPath);
  }

  dispose(): void {
    if (this.rebuildTimer) clearTimeout(this.rebuildTimer);
    this.disposables.forEach((d) => d.dispose());
  }
}

function indexedFile(uri: vscode.Uri, folder: vscode.WorkspaceFolder): IndexedFile {
  const relative = path.relative(folder.uri.fsPath, uri.fsPath).replaceAll('\\', '/');
  return makeIndexedFile(uri.toString(), `${folder.name}/${relative}`, uri.fsPath);
}
