/**
 * The two file contributors: recently opened files (PyCharm's `RecentFilesSEContributor`) and all
 * workspace files (`FileSearchEverywhereContributor`).
 */
import * as path from 'node:path';
import type { Contributor, ContributorOutcome, SearchRequest } from '../../core/contributor';
import { fileIcon, fileLocation } from '../../core/presentation';
import { isInScope } from '../../core/scope';
import type { Position, SearchResult } from '../../core/types';
import type { IndexedFile } from '../../matching/fileIndex';
import { parseFilePattern, searchFiles } from '../../matching/fileMatcher';
import { buildMatcher, MatchingCaseSensitivity } from '../../matching/minusculeMatcher';
import type { EditorTracker } from '../editorTracker';
import type { WorkspaceIndex } from '../workspaceIndex';
import * as vscode from 'vscode';

function positionOf(line: number | undefined, column: number | undefined): Position | undefined {
  if (line === undefined) return undefined;
  return { line: Math.max(0, line - 1), character: Math.max(0, (column ?? 1) - 1) };
}

function fileResult(
  file: IndexedFile,
  contributor: 'recentFiles' | 'files',
  priority: number,
  position: Position | undefined,
): SearchResult {
  return {
    key: file.key,
    contributor,
    priority,
    label: file.name,
    description: fileLocation(file, path.sep),
    icon: fileIcon(file.name),
    action: { kind: 'openFile', uri: file.key, ...(position ? { position } : {}) },
  };
}

export class RecentFilesContributor implements Contributor {
  readonly id = 'recentFiles' as const;
  readonly tabs = ['all', 'files'] as const;

  constructor(
    private readonly tracker: EditorTracker,
    private readonly index: WorkspaceIndex,
  ) {}

  async search(request: SearchRequest, emit: (results: readonly SearchResult[]) => void): Promise<ContributorOutcome> {
    const { pattern, line, column } = parseFilePattern(request.query.trim());
    const shown = this.tracker.shownKeys();
    const preferStart = !pattern.startsWith('*');
    const matcher = buildMatcher('*' + pattern, { caseSensitivity: MatchingCaseSensitivity.NONE, preferStartMatches: preferStart });
    const position = positionOf(line, column);

    const found: SearchResult[] = [];
    for (const key of this.tracker.recent()) {
      if (shown.has(key) || !isInScope(key, request.scope)) continue;
      const file = this.index.describe(vscode.Uri.parse(key));
      const fragments = pattern.trim() === '' ? [] : matcher.matchingFragments(file.name);
      if (fragments === null) continue;
      found.push(fileResult(file, 'recentFiles', matcher.matchingDegree(file.name, false, fragments), position));
    }
    // Stable: equal scores keep the history order, newest first.
    found.sort((a, b) => b.priority - a.priority);
    emit(found.slice(0, request.limit));
    return { hasMore: found.length > request.limit };
  }
}

export class FilesContributor implements Contributor {
  readonly id = 'files' as const;
  readonly tabs = ['all', 'files'] as const;

  constructor(
    private readonly tracker: EditorTracker,
    private readonly index: WorkspaceIndex,
  ) {}

  async search(request: SearchRequest, emit: (results: readonly SearchResult[]) => void): Promise<ContributorOutcome> {
    const { pattern, line, column } = parseFilePattern(request.query.trim());
    if (pattern.trim() === '') return { hasMore: false };
    await this.index.fresh();
    if (request.isCancelled()) return { hasMore: false };
    const snapshot = this.index.scoped(request.scope);
    const matches = searchFiles(snapshot, pattern, { proximity: this.tracker.proximity(), limit: request.limit + 1 });
    const position = positionOf(line, column);
    emit(matches.slice(0, request.limit).map((m) => fileResult(m.file, 'files', m.weight, position)));
    return { hasMore: matches.length > request.limit };
  }
}
