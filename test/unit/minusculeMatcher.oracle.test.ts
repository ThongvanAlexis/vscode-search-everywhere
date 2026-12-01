/**
 * Differential test: every case in fixtures/matcher-oracle.jsonl was answered by PyCharm's own
 * MinusculeMatcher (tools/pycharm-oracle/MatcherOracle.java). The TypeScript port must give the
 * same fragments and the same degree.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildMatcher, MatchingCaseSensitivity } from '../../src/matching/minusculeMatcher';

interface OracleCase {
  p: string;
  n: string;
  cs: keyof typeof MatchingCaseSensitivity;
  sep: string;
  start: boolean;
  f: [number, number][] | null;
  d: number;
}

const cases: OracleCase[] = readFileSync(join(__dirname, 'fixtures', 'matcher-oracle.jsonl'), 'utf8')
  .split('\n')
  .filter((line) => line.trim() !== '')
  .map((line) => JSON.parse(line) as OracleCase);

function run(c: OracleCase): { f: [number, number][] | null; d: number } {
  const matcher = buildMatcher(c.p, {
    caseSensitivity: MatchingCaseSensitivity[c.cs],
    separators: c.sep,
    preferStartMatches: c.start,
  });
  const fragments = matcher.matchingFragments(c.n);
  return {
    f: fragments === null ? null : fragments.map((r) => [r.start, r.end] as [number, number]),
    d: matcher.matchingDegree(c.n, false, fragments),
  };
}

describe('MinusculeMatcher port agrees with PyCharm', () => {
  it('loads the recorded cases', () => {
    expect(cases.length).toBeGreaterThan(10000);
  });

  it('gives the same fragments and degree for every recorded case', () => {
    const failures: string[] = [];
    for (const c of cases) {
      const actual = run(c);
      if (JSON.stringify(actual.f) !== JSON.stringify(c.f) || actual.d !== c.d) {
        failures.push(
          `pattern=${JSON.stringify(c.p)} name=${JSON.stringify(c.n)} cs=${c.cs} sep=${JSON.stringify(c.sep)} start=${c.start}` +
            `\n  expected f=${JSON.stringify(c.f)} d=${c.d}\n  actual   f=${JSON.stringify(actual.f)} d=${actual.d}`,
        );
      }
    }
    expect(failures.slice(0, 20).join('\n'), `${failures.length} of ${cases.length} cases differ`).toBe('');
  });
});
