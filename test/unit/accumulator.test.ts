import { describe, expect, it } from 'vitest';
import type { ContributorId, SearchResult } from '../../src/core/types';
import { ResultsAccumulator } from '../../src/ranking/accumulator';

function result(key: string, contributor: ContributorId, priority: number): SearchResult {
  return { key, contributor, priority, label: key, icon: 'file', action: { kind: 'openFile', uri: key } };
}

const labels = (acc: ResultsAccumulator): string[] => acc.sorted().map((r) => `${r.contributor}:${r.key}`);

describe('ResultsAccumulator', () => {
  it('lists recent files first when recentAtTop is on, whatever their priority', () => {
    const acc = new ResultsAccumulator({ recentAtTop: true });
    acc.add([result('a.py', 'files', 11003), result('Caption', 'classes', 11003)]);
    acc.add([result('old.py', 'recentFiles', 1002)]);
    expect(labels(acc)).toEqual(['recentFiles:old.py', 'classes:Caption', 'files:a.py']);
  });

  it('sorts by priority, then lower sort weight first, when recentAtTop is off', () => {
    const acc = new ResultsAccumulator({ recentAtTop: false });
    acc.add([
      result('run', 'actions', 11003),
      result('a.py', 'files', 11003),
      result('Caption', 'classes', 11003),
      result('old.py', 'recentFiles', 1002),
      result('b.py', 'files', 20000),
    ]);
    expect(labels(acc)).toEqual(['files:b.py', 'classes:Caption', 'files:a.py', 'actions:run', 'recentFiles:old.py']);
  });

  it('keeps arrival order between equal results', () => {
    const acc = new ResultsAccumulator({ recentAtTop: true });
    acc.add([result('x', 'files', 5), result('y', 'files', 5)]);
    acc.add([result('z', 'files', 5)]);
    expect(labels(acc)).toEqual(['files:x', 'files:y', 'files:z']);
  });

  it('never replaces a recent file by the same file from the files contributor', () => {
    const acc = new ResultsAccumulator({ recentAtTop: true });
    acc.add([result('same.py', 'recentFiles', 10)]);
    acc.add([result('same.py', 'files', 99999)]);
    expect(labels(acc)).toEqual(['recentFiles:same.py']);
  });

  it('replaces a duplicate by a better one otherwise', () => {
    const acc = new ResultsAccumulator({ recentAtTop: false });
    acc.add([result('Foo', 'symbols', 10)]);
    acc.add([result('Foo', 'classes', 10)]);
    expect(labels(acc)).toEqual(['classes:Foo']);
    acc.add([result('Foo', 'symbols', 10)]);
    expect(labels(acc)).toEqual(['classes:Foo']);
  });
});
