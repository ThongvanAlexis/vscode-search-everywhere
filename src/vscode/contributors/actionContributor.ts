/**
 * Actions tab: VS Code commands. Readable titles exist only for commands declared by extensions
 * (built-in ones included), so the catalog is read from every extension's package.json. A last row
 * hands the query over to VS Code's own Command Palette for everything else (docs/02).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { Contributor, ContributorOutcome, SearchRequest } from '../../core/contributor';
import type { SearchResult } from '../../core/types';
import type { UsageStats } from '../../history/usageStats';
import { buildMatcher, MatchingCaseSensitivity, MIN_DEGREE } from '../../matching/minusculeMatcher';

export interface CommandEntry {
  readonly id: string;
  readonly title: string;
  readonly category: string | undefined;
  readonly extension: string;
}

/** Loads `package.nls.<lang>.json`, then `package.nls.json`, to resolve `%key%` titles. */
function loadNls(extensionPath: string): Record<string, string> {
  const language = vscode.env.language.toLowerCase();
  for (const file of [`package.nls.${language}.json`, 'package.nls.json']) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(extensionPath, file), 'utf8')) as Record<string, unknown>;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw)) {
        if (typeof v === 'string') out[k] = v;
        else if (v && typeof v === 'object' && typeof (v as { message?: unknown }).message === 'string') {
          out[k] = (v as { message: string }).message;
        }
      }
      return out;
    } catch {
      // no such file: try the next one
    }
  }
  return {};
}

function localize(value: unknown, nls: Record<string, string>): string | undefined {
  if (typeof value === 'object' && value !== null && 'value' in value) value = (value as { value: unknown }).value;
  if (typeof value !== 'string') return undefined;
  const m = /^%(.+)%$/.exec(value);
  return m ? (nls[m[1]!] ?? value) : value;
}

export function loadCommandCatalog(): CommandEntry[] {
  const entries = new Map<string, CommandEntry>();
  for (const extension of vscode.extensions.all) {
    const contributes = (extension.packageJSON as { contributes?: Record<string, unknown> }).contributes;
    if (!contributes) continue;
    const declared = contributes['commands'];
    const commands = Array.isArray(declared) ? declared : declared ? [declared] : [];
    if (commands.length === 0) continue;

    const palette = (contributes['menus'] as Record<string, unknown> | undefined)?.['commandPalette'];
    const hidden = new Set(
      (Array.isArray(palette) ? palette : [])
        .filter((m: { when?: unknown }) => m.when === 'false')
        .map((m: { command?: unknown }) => m.command),
    );

    const nls = loadNls(extension.extensionPath);
    const extensionName =
      localize((extension.packageJSON as { displayName?: unknown }).displayName, nls) ?? extension.id;
    for (const command of commands as { command?: unknown; title?: unknown; category?: unknown }[]) {
      if (typeof command.command !== 'string' || hidden.has(command.command) || entries.has(command.command)) continue;
      const title = localize(command.title, nls);
      if (!title) continue;
      entries.set(command.command, {
        id: command.command,
        title,
        category: localize(command.category, nls),
        extension: extensionName,
      });
    }
  }
  return [...entries.values()];
}

export class ActionContributor implements Contributor, vscode.Disposable {
  readonly id = 'actions' as const;
  readonly tabs = ['all', 'actions'] as const;
  private catalog: CommandEntry[] | undefined;
  private readonly subscription: vscode.Disposable;

  constructor(private readonly usage: UsageStats) {
    this.subscription = vscode.extensions.onDidChange(() => {
      this.catalog = undefined;
    });
  }

  dispose(): void {
    this.subscription.dispose();
  }

  private commands(): CommandEntry[] {
    this.catalog ??= loadCommandCatalog();
    return this.catalog;
  }

  private result(entry: CommandEntry, priority: number): SearchResult {
    return {
      key: `command:${entry.id}`,
      contributor: 'actions',
      priority,
      label: entry.category ? `${entry.category}: ${entry.title}` : entry.title,
      description: entry.extension,
      icon: 'symbol-event',
      action: { kind: 'runCommand', command: entry.id },
    };
  }

  async search(request: SearchRequest, emit: (results: readonly SearchResult[]) => void): Promise<ContributorOutcome> {
    const query = request.query.trim();
    const now = Date.now();

    if (query === '') {
      if (request.tab !== 'actions') return { hasMore: false };
      const byId = new Map(this.commands().map((c) => [c.id, c]));
      const recent = this.usage
        .mostRecent(request.limit)
        .flatMap((id, i) => (byId.has(id) ? [this.result(byId.get(id)!, -i)] : []));
      emit(recent);
      return { hasMore: false };
    }

    const preferStart = !query.startsWith('*');
    const matcher = buildMatcher('*' + query, { caseSensitivity: MatchingCaseSensitivity.NONE, preferStartMatches: preferStart });
    const found: SearchResult[] = [];
    for (const entry of this.commands()) {
      // The title alone, and "Category: Title", like PyCharm matches an action and its group.
      const byTitle = matcher.matchingDegree(entry.title);
      const full = entry.category ? matcher.matchingDegree(`${entry.category}: ${entry.title}`) : MIN_DEGREE;
      const degree = Math.max(byTitle, full);
      if (degree === MIN_DEGREE) continue;
      found.push(this.result(entry, degree + this.usage.bonus(entry.id, now)));
    }
    found.sort((a, b) => b.priority - a.priority);
    const shown = found.slice(0, request.limit);
    if (request.tab === 'actions') {
      shown.push({
        key: 'command-palette',
        contributor: 'actions',
        priority: MIN_DEGREE,
        label: `Search "${query}" in the Command Palette`,
        description: 'VS Code built-in commands',
        icon: 'terminal-cmd',
        action: { kind: 'commandPalette', query },
      });
    }
    emit(shown);
    return { hasMore: found.length > request.limit };
  }
}
