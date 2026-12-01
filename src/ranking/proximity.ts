/**
 * Tie-breaking between results with the same name, after PyCharm's `PsiProximityComparator`.
 * PyCharm's weighers, in order: opened in an editor, same directory as the current file, same
 * source root, same module, in resolve scope, source/test/resource root, SDK or library.
 * VS Code has no modules, resolve scopes or source-root types, so only the first three are kept;
 * "same source root" becomes "same workspace folder".
 */

export interface ProximityContext {
  /** Keys (URI strings) of every file open in a tab. */
  readonly openFiles: ReadonlySet<string>;
  /** `parentPath` of the file in the active editor, if any. */
  readonly currentDirectory: string | undefined;
  /** Workspace folder name of the file in the active editor, if any. */
  readonly currentRoot: string | undefined;
}

export const NO_PROXIMITY: ProximityContext = {
  openFiles: new Set(),
  currentDirectory: undefined,
  currentRoot: undefined,
};

export interface Locatable {
  readonly key: string;
  readonly parentPath: string;
}

function rootOf(parentPath: string): string {
  const slash = parentPath.indexOf('/');
  return slash >= 0 ? parentPath.slice(0, slash) : parentPath;
}

/** Negative when `a` is closer than `b`. */
export function compareProximity(a: Locatable, b: Locatable, context: ProximityContext): number {
  const openA = context.openFiles.has(a.key);
  const openB = context.openFiles.has(b.key);
  if (openA !== openB) return openA ? -1 : 1;

  // SameDirectoryWeigher answers TRUE for everything when there is no current file.
  if (context.currentDirectory !== undefined) {
    const sameA = a.parentPath === context.currentDirectory;
    const sameB = b.parentPath === context.currentDirectory;
    if (sameA !== sameB) return sameA ? -1 : 1;
  }

  if (context.currentRoot !== undefined) {
    const rootA = rootOf(a.parentPath) === context.currentRoot;
    const rootB = rootOf(b.parentPath) === context.currentRoot;
    if (rootA !== rootB) return rootA ? -1 : 1;
  }
  return 0;
}
