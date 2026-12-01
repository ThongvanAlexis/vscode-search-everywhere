/**
 * Classes and Symbols tabs. VS Code has no symbol index of its own, so the candidates come from the
 * language servers (`vscode.executeWorkspaceSymbolProvider`, i.e. Pylance for Python). Each candidate
 * is then scored with the PyCharm matcher, the way `DefaultChooseByNameItemProvider` does it:
 * middle matching (`*` prefix) once the pattern has two characters, start matches preferred, and a
 * `Container.name` pattern must also fit the container name.
 */
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { Contributor, ContributorOutcome, SearchRequest } from '../../core/contributor';
import { fileLocation } from '../../core/presentation';
import type { SearchResult } from '../../core/types';
import { buildMatcher, MatchingCaseSensitivity } from '../../matching/minusculeMatcher';
import { compareProximity } from '../../ranking/proximity';
import { type EditorTracker, folderKey } from '../editorTracker';
import type { WorkspaceIndex } from '../workspaceIndex';

const CLASS_KINDS = new Set([vscode.SymbolKind.Class, vscode.SymbolKind.Interface, vscode.SymbolKind.Struct, vscode.SymbolKind.Enum]);

const KIND_ICONS: Partial<Record<vscode.SymbolKind, string>> = {
  [vscode.SymbolKind.File]: 'symbol-file',
  [vscode.SymbolKind.Module]: 'symbol-module',
  [vscode.SymbolKind.Namespace]: 'symbol-namespace',
  [vscode.SymbolKind.Package]: 'symbol-package',
  [vscode.SymbolKind.Class]: 'symbol-class',
  [vscode.SymbolKind.Method]: 'symbol-method',
  [vscode.SymbolKind.Property]: 'symbol-property',
  [vscode.SymbolKind.Field]: 'symbol-field',
  [vscode.SymbolKind.Constructor]: 'symbol-constructor',
  [vscode.SymbolKind.Enum]: 'symbol-enum',
  [vscode.SymbolKind.Interface]: 'symbol-interface',
  [vscode.SymbolKind.Function]: 'symbol-function',
  [vscode.SymbolKind.Variable]: 'symbol-variable',
  [vscode.SymbolKind.Constant]: 'symbol-constant',
  [vscode.SymbolKind.String]: 'symbol-string',
  [vscode.SymbolKind.Number]: 'symbol-number',
  [vscode.SymbolKind.Boolean]: 'symbol-boolean',
  [vscode.SymbolKind.Array]: 'symbol-array',
  [vscode.SymbolKind.Object]: 'symbol-object',
  [vscode.SymbolKind.Key]: 'symbol-key',
  [vscode.SymbolKind.Null]: 'symbol-null',
  [vscode.SymbolKind.EnumMember]: 'symbol-enum-member',
  [vscode.SymbolKind.Struct]: 'symbol-struct',
  [vscode.SymbolKind.Event]: 'symbol-event',
  [vscode.SymbolKind.Operator]: 'symbol-operator',
  [vscode.SymbolKind.TypeParameter]: 'symbol-type-parameter',
};

/** Splits `Outer.Inner.name` into the container part and the name part. */
export function splitQualified(query: string): { container: string; name: string } {
  const dot = query.lastIndexOf('.');
  if (dot <= 0 || dot === query.length - 1) return { container: '', name: query };
  return { container: query.slice(0, dot), name: query.slice(dot + 1) };
}

const SHARED_QUERY_MS = 2000;
let lastQuery: { query: string; at: number; symbols: Promise<vscode.SymbolInformation[]> } | undefined;

/** The All tab runs both symbol contributors on the same text: ask the language servers once. */
function workspaceSymbols(query: string): Promise<vscode.SymbolInformation[]> {
  const now = Date.now();
  if (lastQuery && lastQuery.query === query && now - lastQuery.at < SHARED_QUERY_MS) return lastQuery.symbols;
  const symbols = Promise.resolve(
    vscode.commands.executeCommand<vscode.SymbolInformation[] | undefined>('vscode.executeWorkspaceSymbolProvider', query),
  ).then((found) => found ?? [], () => []);
  lastQuery = { query, at: now, symbols };
  return symbols;
}

export class SymbolContributor implements Contributor {
  readonly tabs: readonly ('all' | 'classes' | 'symbols')[];

  constructor(
    readonly id: 'classes' | 'symbols',
    private readonly tracker: EditorTracker,
    private readonly index: WorkspaceIndex,
  ) {
    this.tabs = ['all', id];
  }

  async search(request: SearchRequest, emit: (results: readonly SearchResult[]) => void): Promise<ContributorOutcome> {
    const query = request.query.trim();
    if (query === '') return { hasMore: false };
    const { container, name } = splitQualified(query);

    // What the language server receives: the bare name, without wildcards or spaces.
    const serverQuery = name.replace(/[*\s]/g, '');
    if (serverQuery === '') return { hasMore: false };
    const symbols = await workspaceSymbols(serverQuery);
    if (request.isCancelled()) return { hasMore: false };

    const middle = name.trim().length > 1 && !name.startsWith('*') ? '*' : '';
    const nameMatcher = buildMatcher(middle + name, {
      caseSensitivity: MatchingCaseSensitivity.NONE,
      preferStartMatches: !name.startsWith('*'),
    });
    const containerMatcher = container === '' ? undefined : buildMatcher('*' + container, { caseSensitivity: MatchingCaseSensitivity.NONE });
    const proximity = this.tracker.proximity();

    const scored: { result: SearchResult; fileKey: string; parentPath: string; nameLower: string }[] = [];
    const seen = new Set<string>();
    for (const symbol of symbols) {
      if (this.id === 'classes' && !CLASS_KINDS.has(symbol.kind)) continue;
      const fragments = nameMatcher.matchingFragments(symbol.name);
      if (fragments === null) continue;
      if (containerMatcher && !containerMatcher.matches(symbol.containerName ?? '')) continue;

      const uri = symbol.location.uri;
      if (request.scope.kind === 'project') {
        const folder = vscode.workspace.getWorkspaceFolder(uri);
        if (!folder || folderKey(folder) !== request.scope.rootKey) continue;
      }
      const start = symbol.location.range.start;
      const key = `${uri.toString()}#${start.line}:${start.character}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const file = this.index.describe(uri);
      const where = fileLocation(file, path.sep);
      const fileName = file.name;
      const description = symbol.containerName ? `${symbol.containerName} · ${fileName} — ${where}` : `${fileName} — ${where}`;
      scored.push({
        fileKey: file.key,
        parentPath: file.parentPath,
        nameLower: symbol.name.toLowerCase(),
        result: {
          key,
          contributor: this.id,
          priority: nameMatcher.matchingDegree(symbol.name, false, fragments),
          label: symbol.name,
          description,
          icon: KIND_ICONS[symbol.kind] ?? 'symbol-misc',
          action: {
            kind: 'openRange',
            uri: uri.toString(),
            start: { line: start.line, character: start.character },
            end: { line: symbol.location.range.end.line, character: symbol.location.range.end.character },
          },
        },
      });
    }

    // getSortedNames: exact name first, then by degree, then by name; then proximity of the file.
    const exact = name.toLowerCase();
    scored.sort((a, b) => {
      const ea = a.nameLower === exact;
      const eb = b.nameLower === exact;
      if (ea !== eb) return ea ? -1 : 1;
      if (a.result.priority !== b.result.priority) return b.result.priority - a.result.priority;
      if (a.nameLower !== b.nameLower) return a.nameLower < b.nameLower ? -1 : 1;
      return compareProximity({ key: a.fileKey, parentPath: a.parentPath }, { key: b.fileKey, parentPath: b.parentPath }, proximity);
    });
    emit(scored.slice(0, request.limit).map((s) => s.result));
    return { hasMore: scored.length > request.limit };
  }
}
