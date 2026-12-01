/**
 * The popup: a QuickPick with PyCharm's tabs. Each keystroke starts a new search across the
 * contributors of the current tab; results are merged by the accumulator and shown in its order.
 */
import * as vscode from 'vscode';
import { type Contributor, MULTIPLE_CONTRIBUTORS_LIMIT, SINGLE_CONTRIBUTOR_LIMIT } from '../core/contributor';
import { escapeIcons, fromInputValue, opaqueLabel, toInputValue } from '../core/quickPickText';
import { EVERYTHING, projectScope, type SearchScope, scopeTitle } from '../core/scope';
import { type ContributorId, type SearchResult, TABS, type TabId } from '../core/types';
import type { UsageStats } from '../history/usageStats';
import { ResultsAccumulator } from '../ranking/accumulator';
import type { TextSearchOptions } from './contributors/textContributor';
import { type EditorTracker, folderKey } from './editorTracker';
import { navigate } from './navigate';
import { readSettings } from './settings';

interface ResultItem extends vscode.QuickPickItem {
  readonly result?: SearchResult;
  readonly more?: true;
}

interface TabButton extends vscode.QuickInputButton {
  readonly tab?: TabId;
  readonly textOption?: keyof TextSearchOptions;
  readonly everything?: true;
}

export interface ShowOptions {
  /** Search this workspace folder instead of the active project (explorer context menu). */
  readonly project?: vscode.WorkspaceFolder;
}

const TAB_ICONS: Record<TabId, string> = {
  all: 'list-flat',
  classes: 'symbol-class',
  files: 'file',
  symbols: 'symbol-method',
  actions: 'symbol-event',
  text: 'search',
};

/** Wait before asking slow sources, so that fast typing does not flood the language server or ripgrep. */
const DELAY_MS: Record<ContributorId, number> = {
  recentFiles: 0,
  files: 0,
  actions: 0,
  classes: 120,
  symbols: 120,
  text: 200,
};

const RENDER_THROTTLE_MS = 30;

const OPEN_TO_SIDE: vscode.QuickInputButton = {
  iconPath: new vscode.ThemeIcon('split-horizontal'),
  tooltip: 'Open to the side (Shift+Enter)',
};

export interface UIDependencies {
  readonly contributors: readonly Contributor[];
  readonly tracker: EditorTracker;
  readonly usage: UsageStats;
  readonly saveUsage: () => void;
  readonly textOptions: TextSearchOptions;
  readonly textSearchAvailable: boolean;
}

export class SearchEverywhereUI implements vscode.Disposable {
  private quickPick: vscode.QuickPick<ResultItem> | undefined;
  private tab: TabId = 'all';
  private generation = 0;
  /** How many times "more" was chosen for the current query. */
  private moreCount = 0;
  /** The active project when the popup opened; `undefined` when there is none. */
  private project: SearchScope | undefined;
  /** The EVERYTHING toggle: search all workspace folders instead of the active project. */
  private everything = false;

  constructor(private readonly deps: UIDependencies) {}

  get visible(): boolean {
    return this.quickPick !== undefined;
  }

  /** The open QuickPick, for the integration tests only. */
  get quickPickForTests(): vscode.QuickPick<vscode.QuickPickItem & { result?: SearchResult }> | undefined {
    return this.quickPick;
  }

  get currentTab(): TabId {
    return this.tab;
  }

  get scope(): SearchScope {
    return this.everything || this.project === undefined ? EVERYTHING : this.project;
  }

  show(tab: TabId, options: ShowOptions = {}): void {
    const folder = options.project ?? this.deps.tracker.activeProject();
    if (options.project) this.deps.tracker.rememberProject(options.project);
    if (this.quickPick) {
      if (options.project) this.setProject(folder);
      this.switchTab(tab);
      return;
    }
    const qp = vscode.window.createQuickPick<ResultItem>();
    this.quickPick = qp;
    this.tab = tab;
    this.project = folder ? projectScope(folder.name, folderKey(folder)) : undefined;
    // Like PyCharm's "Include non-project items": off each time the popup opens, unless set otherwise.
    this.everything = readSettings().defaultScope === 'everything';
    qp.matchOnDescription = false;
    qp.matchOnDetail = false;
    qp.placeholder = 'Search files, classes, symbols, commands and text — Tab: next tab, Shift+Enter: open to the side';
    qp.onDidChangeValue((value) => this.onValueChanged(value));
    qp.onDidAccept(() => void this.accept(false));
    qp.onDidTriggerButton((button) => this.onButton(button as TabButton));
    qp.onDidTriggerItemButton((event) => void this.accept(true, event.item));
    qp.onDidHide(() => this.onHidden());
    this.updateChrome();
    void vscode.commands.executeCommand('setContext', 'searchEverywhere.visible', true);
    qp.show();
    this.search();
  }

  switchTab(tab: TabId): void {
    if (!this.quickPick || tab === this.tab) return;
    this.tab = tab;
    this.moreCount = 0;
    this.updateChrome();
    this.search();
  }

  nextTab(step: 1 | -1): void {
    const i = TABS.findIndex((t) => t.id === this.tab);
    this.switchTab(TABS[(i + step + TABS.length) % TABS.length]!.id);
  }

  toggleTextOption(option: keyof TextSearchOptions, value = !this.deps.textOptions[option]): void {
    this.deps.textOptions[option] = value;
    this.updateChrome();
    if (this.tab === 'text' || this.tab === 'all') this.search();
  }

  /** Switches between the active project and EVERYTHING (Shift Shift in the popup). */
  toggleEverything(value = !this.everything): void {
    if (!this.quickPick) return;
    this.everything = value;
    this.moreCount = 0;
    this.updateChrome();
    this.search();
  }

  private setProject(folder: vscode.WorkspaceFolder | undefined): void {
    this.project = folder ? projectScope(folder.name, folderKey(folder)) : undefined;
    this.everything = false;
    this.updateChrome();
    this.search();
  }

  openActiveToSide(): void {
    void this.accept(true);
  }

  private onValueChanged(value: string): void {
    const shown = toInputValue(value);
    if (shown !== value && this.quickPick) {
      // Triggers this handler again with the look-alike star.
      this.quickPick.value = shown;
      return;
    }
    this.moreCount = 0;
    this.search();
  }

  private onButton(button: TabButton): void {
    // VS Code flips `toggle.checked` before calling us; read the new state from there.
    if (button.tab) {
      this.switchTab(button.tab);
      this.updateChrome(); // re-check the current tab if it was the one clicked
    } else if (button.textOption) {
      this.toggleTextOption(button.textOption, button.toggle?.checked ?? !this.deps.textOptions[button.textOption]);
    } else if (button.everything) {
      this.toggleEverything(button.toggle?.checked ?? !this.everything);
    }
  }

  private updateChrome(): void {
    const qp = this.quickPick;
    if (!qp) return;
    const options = this.deps.textOptions;
    // Top line: what is searched. Below the input box: the tabs, like PyCharm's tab row.
    qp.title =
      this.project === undefined && !this.everything
        ? `${scopeTitle(EVERYTHING)} (no active project)`
        : scopeTitle(this.scope);
    let tabs = TABS.map((t) => (t.id === this.tab ? `[ ${t.title} ]` : t.title)).join('     ');
    if (this.tab === 'text' && !this.deps.textSearchAvailable) tabs += '     —     ripgrep not found in this VS Code';
    qp.prompt = tabs;
    void vscode.commands.executeCommand('setContext', 'searchEverywhere.tab', this.tab);

    const buttons: TabButton[] = TABS.map((t) => ({
      tab: t.id,
      iconPath: new vscode.ThemeIcon(TAB_ICONS[t.id]),
      tooltip: t.id === this.tab ? `${t.title} (current tab)` : `${t.title} (Tab / Shift+Tab)`,
      toggle: { checked: t.id === this.tab },
    }));
    const inline = (button: TabButton): TabButton => ({ ...button, location: vscode.QuickInputButtonLocation.Inline });
    if (this.tab === 'text') {
      const toggle = (option: keyof TextSearchOptions, icon: string, name: string, key: string): TabButton =>
        inline({
          textOption: option,
          iconPath: new vscode.ThemeIcon(icon),
          tooltip: `${name} (${key})`,
          toggle: { checked: options[option] },
        });
      buttons.push(
        toggle('caseSensitive', 'case-sensitive', 'Match Case', 'Alt+C'),
        toggle('wholeWord', 'whole-word', 'Words', 'Alt+W'),
        toggle('regex', 'regex', 'Regex', 'Alt+X'),
      );
    }
    buttons.push(
      inline({
        everything: true,
        iconPath: new vscode.ThemeIcon('globe'),
        tooltip: 'EVERYTHING: search every project of the workspace (Shift Shift)',
        toggle: { checked: this.everything || this.project === undefined },
      }),
    );
    qp.buttons = buttons;
  }

  private search(): void {
    const qp = this.quickPick;
    if (!qp) return;
    const generation = ++this.generation;
    const isCancelled = (): boolean => generation !== this.generation || this.quickPick !== qp;
    const query = fromInputValue(qp.value);
    const tab = this.tab;
    const scope = this.scope;
    const contributors = this.deps.contributors.filter((c) => c.tabs.includes(tab));
    const limit = (tab === 'all' ? MULTIPLE_CONTRIBUTORS_LIMIT : SINGLE_CONTRIBUTOR_LIMIT) * (1 + this.moreCount);
    const accumulator = new ResultsAccumulator({ recentAtTop: readSettings().recentFilesAtTop });

    let running = contributors.length;
    let hasMore = false;
    let firstRender = true;
    let renderTimer: ReturnType<typeof setTimeout> | undefined;
    const render = (): void => {
      renderTimer = undefined;
      if (isCancelled()) return;
      // Keep the scroll position while batches of the same query arrive, not across queries.
      qp.keepScrollPosition = !firstRender || this.moreCount > 0;
      firstRender = false;
      this.render(accumulator.sorted(), hasMore && running === 0);
    };
    const scheduleRender = (): void => {
      renderTimer ??= setTimeout(render, RENDER_THROTTLE_MS);
    };

    qp.busy = running > 0;
    if (running === 0) this.render([], false);
    for (const contributor of contributors) {
      const delay = query.trim() === '' ? 0 : DELAY_MS[contributor.id];
      setTimeout(() => {
        void (async () => {
          try {
            if (isCancelled()) return;
            const outcome = await contributor.search({ query, tab, scope, limit, isCancelled }, (results) => {
              if (!isCancelled() && accumulator.add(results)) scheduleRender();
            });
            hasMore ||= outcome.hasMore;
          } catch (error) {
            console.error(`Search Everywhere: ${contributor.id} failed`, error);
          } finally {
            running--;
            if (!isCancelled() && running === 0) {
              qp.busy = false;
              if (renderTimer) clearTimeout(renderTimer);
              render();
            }
          }
        })();
      }, delay);
    }
  }

  private render(results: readonly SearchResult[], hasMore: boolean): void {
    const qp = this.quickPick;
    if (!qp) return;
    const previous = qp.activeItems[0];
    const previousWasFirst = previous === undefined || previous === qp.items[0];

    const items: ResultItem[] = results.map((result) => ({
      result,
      label: opaqueLabel(result.label),
      ...(result.description ? { description: escapeIcons(result.description) } : {}),
      iconPath: new vscode.ThemeIcon(result.icon),
      alwaysShow: true,
      ...(result.action.kind === 'openFile' || result.action.kind === 'openRange' ? { buttons: [OPEN_TO_SIDE] } : {}),
    }));
    if (hasMore) {
      items.push({ more: true, label: opaqueLabel('… more'), iconPath: new vscode.ThemeIcon('ellipsis'), alwaysShow: true });
    }
    qp.items = items;

    // Results arriving later must not steal the selection the user moved to.
    if (!previousWasFirst && previous?.result) {
      const again = items.find((item) => item.result?.key === previous.result!.key);
      if (again) qp.activeItems = [again];
    }
  }

  private async accept(toSide: boolean, item?: ResultItem): Promise<void> {
    const qp = this.quickPick;
    if (!qp) return;
    const chosen = item ?? qp.activeItems[0];
    if (!chosen) return;
    if (chosen.more) {
      this.moreCount++;
      this.search();
      return;
    }
    const result = chosen.result;
    if (!result) return;
    if (result.action.kind === 'runCommand') {
      this.deps.usage.record(result.action.command, Date.now());
      this.deps.saveUsage();
    }
    qp.hide();
    const opened = await navigate(result.action, { toSide });
    if (!opened && result.contributor === 'recentFiles') this.deps.tracker.forget(result.key);
  }

  private onHidden(): void {
    this.generation++;
    this.quickPick?.dispose();
    this.quickPick = undefined;
    void vscode.commands.executeCommand('setContext', 'searchEverywhere.visible', false);
  }

  dispose(): void {
    this.quickPick?.dispose();
  }
}
