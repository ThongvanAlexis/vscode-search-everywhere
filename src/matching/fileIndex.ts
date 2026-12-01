/**
 * In-memory list of the workspace files, shaped the way PyCharm's file search needs it.
 * Pure data: building it from VS Code is done in src/index/workspaceFiles.ts.
 */

export interface IndexedFile {
  /** Stable identity (the VS Code URI as a string). */
  readonly key: string;
  /** File name with extension: `capture_dialogs.py`. */
  readonly name: string;
  /**
   * PyCharm's "full name": workspace folder name, then the path inside it, `/`-separated:
   * `GitPane/tools/capture_dialogs.py`.
   */
  readonly fullName: string;
  /** Parent of `fullName` with a trailing slash (`GitPane/tools/`); `/` for a file at no depth. */
  readonly parentPath: string;
  /** Number of `/` in `parentPath`; fewer means closer to the root. */
  readonly depth: number;
  /** Absolute path with `/` separators, for "paste a full path" lookups. */
  readonly absolutePath: string;
}

export interface FileIndexSnapshot {
  readonly files: readonly IndexedFile[];
  /** Files grouped by exact name. */
  readonly byName: ReadonlyMap<string, readonly IndexedFile[]>;
  /** Every directory full name (without trailing slash), ancestors included. */
  readonly directories: readonly string[];
  /** Absolute path, lower-cased, to file. */
  readonly byAbsolutePath: ReadonlyMap<string, IndexedFile>;
}

export function makeIndexedFile(key: string, fullName: string, absolutePath: string): IndexedFile {
  const slash = fullName.lastIndexOf('/');
  const parentPath = (slash >= 0 ? fullName.slice(0, slash) : '') + '/';
  let depth = 0;
  for (let i = 0; i < parentPath.length; i++) {
    if (parentPath.charCodeAt(i) === 47) depth++;
  }
  return {
    key,
    name: fullName.slice(slash + 1),
    fullName,
    parentPath,
    depth,
    absolutePath: absolutePath.replaceAll('\\', '/'),
  };
}

export function buildSnapshot(files: readonly IndexedFile[]): FileIndexSnapshot {
  const byName = new Map<string, IndexedFile[]>();
  const directories = new Set<string>();
  const byAbsolutePath = new Map<string, IndexedFile>();
  for (const file of files) {
    const list = byName.get(file.name);
    if (list) list.push(file);
    else byName.set(file.name, [file]);

    let dir = file.parentPath.slice(0, -1);
    while (dir !== '' && !directories.has(dir)) {
      directories.add(dir);
      const slash = dir.lastIndexOf('/');
      dir = slash >= 0 ? dir.slice(0, slash) : '';
    }
    byAbsolutePath.set(file.absolutePath.toLowerCase(), file);
  }
  return { files, byName, directories: [...directories], byAbsolutePath };
}
