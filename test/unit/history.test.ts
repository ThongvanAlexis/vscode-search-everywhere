import { describe, expect, it } from 'vitest';
import { RecentHistory } from '../../src/history/recentHistory';
import { MAX_USAGE_BONUS, UsageStats } from '../../src/history/usageStats';

describe('RecentHistory', () => {
  it('keeps the newest first and moves a touched entry to the front', () => {
    const h = new RecentHistory(3);
    h.touch('a');
    h.touch('b');
    h.touch('c');
    h.touch('a');
    expect(h.list()).toEqual(['a', 'c', 'b']);
  });

  it('drops the oldest entries beyond the maximum', () => {
    const h = new RecentHistory(2, ['x', 'y', 'z']);
    expect(h.list()).toEqual(['x', 'y']);
    h.touch('w');
    expect(h.list()).toEqual(['w', 'x']);
  });

  it('reports whether something changed', () => {
    const h = new RecentHistory(5, ['a']);
    expect(h.touch('a')).toBe(false);
    expect(h.remove('zzz')).toBe(false);
    expect(h.remove('a')).toBe(true);
    expect(h.list()).toEqual([]);
  });
});

describe('UsageStats', () => {
  const now = Date.UTC(2026, 11, 1);
  const day = 24 * 60 * 60 * 1000;

  it('gives nothing to a command never used', () => {
    expect(new UsageStats().bonus('x', now)).toBe(0);
  });

  it('grows with use and with recency, within the cap', () => {
    const stats = new UsageStats({ old: { count: 1, lastUsed: now - 60 * day } });
    const oldBonus = stats.bonus('old', now);
    stats.record('fresh', now);
    expect(stats.bonus('fresh', now)).toBeGreaterThan(oldBonus);
    for (let i = 0; i < 1100; i++) stats.record('heavy', now);
    expect(stats.bonus('heavy', now)).toBe(MAX_USAGE_BONUS);
  });

  it('lists the most recently used first and round-trips through JSON', () => {
    const stats = new UsageStats();
    stats.record('a', now - 2 * day);
    stats.record('b', now);
    expect(stats.mostRecent(5)).toEqual(['b', 'a']);
    expect(new UsageStats(JSON.parse(JSON.stringify(stats))).get('a')).toEqual({ count: 1, lastUsed: now - 2 * day });
  });
});
