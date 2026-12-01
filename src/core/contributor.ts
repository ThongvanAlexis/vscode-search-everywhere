import type { SearchScope } from './scope';
import type { ContributorId, SearchResult, TabId } from './types';

/** PyCharm's `SearchEverywhereUI`: results per contributor in a dedicated tab, and in the All tab. */
export const SINGLE_CONTRIBUTOR_LIMIT = 30;
export const MULTIPLE_CONTRIBUTORS_LIMIT = 15;

export interface SearchRequest {
  /** What the user typed, with `∗` turned back into `*`. */
  readonly query: string;
  readonly tab: TabId;
  /** The active project only, or every workspace folder. Commands ignore it. */
  readonly scope: SearchScope;
  /** Stop after this many results; report `hasMore` when there were more. */
  readonly limit: number;
  /** True once the user typed something else or closed the popup. */
  readonly isCancelled: () => boolean;
}

export interface ContributorOutcome {
  readonly hasMore: boolean;
}

/** A source of results, like PyCharm's `SearchEverywhereContributor`. */
export interface Contributor {
  readonly id: ContributorId;
  /** Tabs this contributor runs in. */
  readonly tabs: readonly TabId[];
  /** Sends results in one or more batches through `emit`. */
  search(request: SearchRequest, emit: (results: readonly SearchResult[]) => void): Promise<ContributorOutcome>;
}
