/** Types shared by the search core and the VS Code layer. Nothing here imports `vscode`. */

export type TabId = 'all' | 'classes' | 'files' | 'symbols' | 'actions' | 'text';

export const TABS: readonly { id: TabId; title: string }[] = [
  { id: 'all', title: 'All' },
  { id: 'classes', title: 'Classes' },
  { id: 'files', title: 'Files' },
  { id: 'symbols', title: 'Symbols' },
  { id: 'actions', title: 'Actions' },
  { id: 'text', title: 'Text' },
];

export type ContributorId = 'recentFiles' | 'files' | 'classes' | 'symbols' | 'actions' | 'text';

/** PyCharm's `getSortWeight()`: on equal priority, the lower weight is listed first. */
export const SORT_WEIGHT: Readonly<Record<ContributorId, number>> = {
  recentFiles: 70,
  classes: 100,
  files: 200,
  symbols: 300,
  actions: 400,
  text: 1500,
};

/** A position in a document, 0-based like VS Code. */
export interface Position {
  readonly line: number;
  readonly character: number;
}

export type ResultAction =
  | { readonly kind: 'openFile'; readonly uri: string; readonly position?: Position }
  | { readonly kind: 'openRange'; readonly uri: string; readonly start: Position; readonly end: Position }
  | { readonly kind: 'runCommand'; readonly command: string }
  | { readonly kind: 'commandPalette'; readonly query: string };

export interface SearchResult {
  /** Identity used to drop duplicates: the same file or symbol found twice has the same key. */
  readonly key: string;
  readonly contributor: ContributorId;
  /** PyCharm's element priority: higher is better. */
  readonly priority: number;
  readonly label: string;
  readonly description?: string;
  readonly detail?: string;
  /** Codicon id (`file-code`, `symbol-class`, ...). */
  readonly icon: string;
  readonly action: ResultAction;
}
