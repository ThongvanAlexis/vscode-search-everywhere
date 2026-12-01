/**
 * Text tab: full-text search with the ripgrep binary that ships with VS Code (the stable API has no
 * text search, docs/02). Same excludes as the file index, `.gitignore` not applied, like PyCharm.
 * Results keep the order ripgrep finds them in, as PyCharm gives every text result the weight 0.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { Contributor, ContributorOutcome, SearchRequest } from '../../core/contributor';
import { previewLine } from '../../core/presentation';
import type { SearchResult } from '../../core/types';
import { excludeGlobs, readSettings } from '../settings';
import type { WorkspaceIndex } from '../workspaceIndex';

export interface TextSearchOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
}

const BATCH_MS = 50;

/** Finds `rg` inside the VS Code installation; `undefined` when this VS Code moved it elsewhere. */
export function findRipgrep(): string | undefined {
  const exe = process.platform === 'win32' ? 'rg.exe' : 'rg';
  const candidates = [
    path.join(vscode.env.appRoot, 'node_modules', '@vscode', 'ripgrep', 'bin', exe),
    path.join(vscode.env.appRoot, 'node_modules.asar.unpacked', '@vscode', 'ripgrep', 'bin', exe),
    path.join(vscode.env.appRoot, 'node_modules', 'vscode-ripgrep', 'bin', exe),
    path.join(vscode.env.appRoot, 'node_modules.asar.unpacked', 'vscode-ripgrep', 'bin', exe),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

interface RgMatch {
  type: 'match';
  data: {
    path: { text?: string };
    lines: { text?: string };
    line_number: number;
    submatches: { start: number; end: number }[];
  };
}

/** ripgrep reports byte offsets in UTF-8; VS Code wants UTF-16 columns. */
function byteToCharOffset(line: string, byteOffset: number): number {
  return Buffer.from(line, 'utf8').subarray(0, byteOffset).toString('utf8').length;
}

export class TextContributor implements Contributor {
  readonly id = 'text' as const;
  readonly tabs = ['all', 'text'] as const;
  private readonly rg = findRipgrep();

  constructor(
    private readonly options: TextSearchOptions,
    private readonly index: WorkspaceIndex,
  ) {}

  get available(): boolean {
    return this.rg !== undefined;
  }

  async search(request: SearchRequest, emit: (results: readonly SearchResult[]) => void): Promise<ContributorOutcome> {
    const settings = readSettings();
    const query = request.query;
    if (query.trim() === '') return { hasMore: false };
    if (request.tab === 'all' && (!settings.textSearchInAllTab || query.trim().length < settings.textSearchMinQueryLength)) {
      return { hasMore: false };
    }
    const folders = (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme === 'file');
    if (!this.rg || folders.length === 0) return { hasMore: false };

    const args = ['--json', '--no-config', '--no-ignore', '--hidden', '--max-columns', '1000', '--max-filesize', '10M'];
    args.push(this.options.caseSensitive ? '--case-sensitive' : '--ignore-case');
    if (this.options.wholeWord) args.push('--word-regexp');
    if (!this.options.regex) args.push('--fixed-strings');
    for (const glob of excludeGlobs(settings)) args.push('--glob', `!${glob}`);
    args.push('--', query, ...folders.map((f) => f.uri.fsPath));

    return new Promise<ContributorOutcome>((resolve) => {
      let child: ChildProcess;
      try {
        child = spawn(this.rg!, args, { stdio: ['ignore', 'pipe', 'ignore'] });
      } catch {
        resolve({ hasMore: false });
        return;
      }
      let count = 0;
      let hasMore = false;
      let pending: SearchResult[] = [];
      let buffered = '';
      let finished = false;

      const flush = (): void => {
        if (pending.length > 0 && !request.isCancelled()) emit(pending);
        pending = [];
      };
      const timer = setInterval(flush, BATCH_MS);
      const stop = (): void => {
        if (finished) return;
        finished = true;
        clearInterval(timer);
        child.kill();
        flush();
        resolve({ hasMore });
      };

      child.stdout!.setEncoding('utf8');
      child.stdout!.on('data', (chunk: string) => {
        if (finished) return;
        if (request.isCancelled()) {
          stop();
          return;
        }
        buffered += chunk;
        let newline: number;
        while ((newline = buffered.indexOf('\n')) >= 0) {
          const line = buffered.slice(0, newline);
          buffered = buffered.slice(newline + 1);
          if (!line.startsWith('{"type":"match"')) continue;
          if (count >= request.limit) {
            hasMore = true;
            stop();
            return;
          }
          const result = this.toResult(JSON.parse(line) as RgMatch);
          if (result) {
            pending.push(result);
            count++;
          }
        }
      });
      child.on('error', stop);
      child.on('close', stop);
    });
  }

  private toResult(match: RgMatch): SearchResult | undefined {
    const file = match.data.path.text;
    const text = match.data.lines.text;
    const first = match.data.submatches[0];
    if (file === undefined || text === undefined || first === undefined) return undefined; // not UTF-8
    const lineText = text.replace(/\r?\n$/, '');
    const start = byteToCharOffset(lineText, first.start);
    const end = byteToCharOffset(lineText, first.end);
    const uri = vscode.Uri.file(file);
    const indexed = this.index.describe(uri);
    const line = match.data.line_number - 1;
    return {
      key: `${uri.toString()}#${line}`,
      contributor: 'text',
      priority: 0,
      label: previewLine(lineText, start),
      description: `${indexed.name}:${match.data.line_number} — ${indexed.parentPath.slice(0, -1).replaceAll('/', path.sep)}`,
      icon: 'search',
      action: {
        kind: 'openRange',
        uri: uri.toString(),
        start: { line, character: start },
        end: { line, character: end },
      },
    };
  }
}
