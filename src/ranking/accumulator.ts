/**
 * Merges the results of several contributors into one list, like PyCharm's
 * `MixedResultsSearcher.ResultsAccumulator` and `MixedListFactory` (docs/01 §2).
 */
import { type ContributorId, SORT_WEIGHT, type SearchResult } from '../core/types';

export interface AccumulatorOptions {
  /** PyCharm's `search.everywhere.recent.at.top`: recent files always come first. */
  readonly recentAtTop: boolean;
}

interface Entry {
  readonly result: SearchResult;
  /** Arrival order, so that sorting is stable across batches. */
  readonly sequence: number;
}

/** `SearchEverywhereFoundElementInfo.COMPARATOR`: positive when `a` is better than `b`. */
export function compareFound(a: SearchResult, b: SearchResult): number {
  if (a.priority !== b.priority) return a.priority > b.priority ? 1 : -1;
  return -Math.sign(SORT_WEIGHT[a.contributor] - SORT_WEIGHT[b.contributor]);
}

export class ResultsAccumulator {
  private readonly byKey = new Map<string, Entry>();
  private sequence = 0;

  constructor(private readonly options: AccumulatorOptions) {}

  private contributorPriority(contributor: ContributorId): number {
    return this.options.recentAtTop && contributor === 'recentFiles' ? 1 : 0;
  }

  /** Adds a batch. Returns true when the visible list changed. */
  add(results: readonly SearchResult[]): boolean {
    let changed = false;
    for (const result of results) {
      const existing = this.byKey.get(result.key);
      if (existing !== undefined) {
        // AbstractEqualityProvider: keep the better one. With recent-at-top, a recent file stays.
        const keepExisting =
          (this.options.recentAtTop && existing.result.contributor === 'recentFiles') ||
          compareFound(result, existing.result) <= 0;
        if (keepExisting) continue;
      }
      this.byKey.set(result.key, { result, sequence: this.sequence++ });
      changed = true;
    }
    return changed;
  }

  /** Every kept result, best first. */
  sorted(): SearchResult[] {
    return [...this.byKey.values()]
      .sort((a, b) => {
        const byContributor =
          this.contributorPriority(b.result.contributor) - this.contributorPriority(a.result.contributor);
        if (byContributor !== 0) return byContributor;
        const byFound = compareFound(b.result, a.result);
        if (byFound !== 0) return byFound;
        return a.sequence - b.sequence;
      })
      .map((entry) => entry.result);
  }

  get size(): number {
    return this.byKey.size;
  }
}
