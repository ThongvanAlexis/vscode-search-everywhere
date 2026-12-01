/**
 * How often and how recently each command was run from Search Everywhere.
 *
 * PyCharm's Actions tab is sorted by a learned model whose main inputs are usage counts and
 * recency (docs/01 §7). This replaces the model by a bounded bonus added to the match degree. The
 * bonus stays below 1000 so it never lifts a result over a better kind of match: a start-of-name
 * match (+10000) or a start-of-word match (+1000) still wins.
 */

export interface UsageRecord {
  readonly count: number;
  /** Milliseconds since the epoch. */
  readonly lastUsed: number;
}

const DAY = 24 * 60 * 60 * 1000;
export const MAX_USAGE_BONUS = 600;

export class UsageStats {
  private readonly records: Map<string, UsageRecord>;

  constructor(initial: Readonly<Record<string, UsageRecord>> = {}) {
    this.records = new Map(Object.entries(initial));
  }

  record(id: string, now: number): void {
    const previous = this.records.get(id);
    this.records.set(id, { count: (previous?.count ?? 0) + 1, lastUsed: now });
  }

  get(id: string): UsageRecord | undefined {
    return this.records.get(id);
  }

  /** 0 for a command never run; at most `MAX_USAGE_BONUS`. */
  bonus(id: string, now: number): number {
    const record = this.records.get(id);
    if (record === undefined) return 0;
    const frequency = Math.min(400, Math.round(40 * Math.log2(1 + record.count)));
    const age = now - record.lastUsed;
    const recency = age < DAY ? 200 : age < 7 * DAY ? 100 : age < 30 * DAY ? 50 : 0;
    return Math.min(MAX_USAGE_BONUS, frequency + recency);
  }

  /** Ids by most recent use, for the Actions tab with an empty query. */
  mostRecent(limit: number): string[] {
    return [...this.records.entries()]
      .sort((a, b) => b[1].lastUsed - a[1].lastUsed)
      .slice(0, limit)
      .map(([id]) => id);
  }

  toJSON(): Record<string, UsageRecord> {
    return Object.fromEntries(this.records);
  }
}
