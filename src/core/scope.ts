/**
 * What a search covers: one project (a workspace folder) or every folder of the workspace.
 * Keys are URI strings, as produced by `vscode.Uri.toString()`.
 */

export type SearchScope =
  | { readonly kind: 'project'; readonly name: string; readonly rootKey: string }
  | { readonly kind: 'everything' };

export const EVERYTHING: SearchScope = { kind: 'everything' };

export function projectScope(name: string, rootKey: string): SearchScope {
  return { kind: 'project', name, rootKey: rootKey.replace(/\/+$/, '') };
}

/** True when the file or folder `key` belongs to the scope. */
export function isInScope(key: string, scope: SearchScope): boolean {
  if (scope.kind === 'everything') return true;
  return key === scope.rootKey || key.startsWith(scope.rootKey + '/');
}

/** The line shown at the top of the popup. */
export function scopeTitle(scope: SearchScope): string {
  return scope.kind === 'everything' ? 'Searching in EVERYTHING' : `Searching in project ${scope.name}`;
}
