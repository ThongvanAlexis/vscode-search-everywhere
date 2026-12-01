import * as vscode from 'vscode';

export interface Settings {
  /** Extra globs left out of the file index and the text search. */
  readonly exclude: readonly string[];
  readonly useFilesExclude: boolean;
  readonly useSearchExclude: boolean;
  readonly recentFilesAtTop: boolean;
  readonly maxRecentFiles: number;
  readonly maxIndexedFiles: number;
  readonly textSearchInAllTab: boolean;
  readonly textSearchMinQueryLength: number;
  /** What the popup searches when it opens: the active project or every workspace folder. */
  readonly defaultScope: 'project' | 'everything';
  /** Shift Shift in the explorer searches the project of the selected item (uses the clipboard). */
  readonly followExplorerSelection: boolean;
}

const SECTION = 'searchEverywhere';

export function readSettings(): Settings {
  const c = vscode.workspace.getConfiguration(SECTION);
  return {
    exclude: c.get<string[]>('exclude', []),
    useFilesExclude: c.get<boolean>('useFilesExclude', true),
    useSearchExclude: c.get<boolean>('useSearchExclude', true),
    recentFilesAtTop: c.get<boolean>('recentFilesAtTop', true),
    maxRecentFiles: c.get<number>('maxRecentFiles', 50),
    maxIndexedFiles: c.get<number>('maxIndexedFiles', 200000),
    textSearchInAllTab: c.get<boolean>('textSearchInAllTab', true),
    textSearchMinQueryLength: c.get<number>('textSearchMinQueryLength', 3),
    defaultScope: c.get<string>('defaultScope', 'project') === 'everything' ? 'everything' : 'project',
    followExplorerSelection: c.get<boolean>('followExplorerSelection', true),
  };
}

export function affectsSettings(event: vscode.ConfigurationChangeEvent): boolean {
  return (
    event.affectsConfiguration(SECTION) ||
    event.affectsConfiguration('files.exclude') ||
    event.affectsConfiguration('search.exclude')
  );
}

/** `{a,b}` → `a`, `b` (one level), so that globs can be joined into a single `{...}` pattern. */
export function expandBraces(glob: string): string[] {
  const m = /^(.*?)\{([^{}]*)\}(.*)$/.exec(glob);
  if (!m) return [glob];
  return m[2]!.split(',').flatMap((alt) => expandBraces(m[1] + alt + m[3]));
}

function enabledGlobs(section: string, key: string): string[] {
  const map = vscode.workspace.getConfiguration(section).get<Record<string, unknown>>(key, {});
  // `true` only: `{ when: ... }` entries depend on sibling files and are not supported here.
  return Object.entries(map)
    .filter(([, value]) => value === true)
    .map(([glob]) => glob);
}

/** Every exclude glob in force: our setting, plus `files.exclude` and `search.exclude` when enabled. */
export function excludeGlobs(settings: Settings): string[] {
  const globs = [...settings.exclude];
  if (settings.useFilesExclude) globs.push(...enabledGlobs('files', 'exclude'));
  if (settings.useSearchExclude) globs.push(...enabledGlobs('search', 'exclude'));
  return [...new Set(globs.flatMap(expandBraces))];
}
