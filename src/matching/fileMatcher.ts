/**
 * File search, ported from `com.intellij.ide.actions.GotoFileItemProvider` (IntelliJ Platform,
 * Apache 2.0, see NOTICE.md) and the parts of `DirectoryPathMatcher` and
 * `DefaultChooseByNameItemProvider` it relies on. Described in docs/01-pycharm-search-everywhere.md §5.
 *
 * Output order is PyCharm's: by name-match group, then by proximity. The weight of each result is
 * what PyCharm hands to Search Everywhere, which then sorts the whole list by weight (stable).
 */
import { isLetterOrDigit, toLowerCase, toUpperCase } from './chars';
import type { FileIndexSnapshot, IndexedFile } from './fileIndex';
import { buildMatcher, type Matcher, MatchingCaseSensitivity, MIN_DEGREE } from './minusculeMatcher';
import { compareProximity, type ProximityContext } from '../ranking/proximity';

/** Score of a result whose full path ends with the typed pattern, or of a pasted absolute path. */
export const EXACT_MATCH_DEGREE = 5000;

export interface FileMatch {
  readonly file: IndexedFile;
  readonly weight: number;
}

export interface FilePattern {
  /** The pattern without its line/column suffix. */
  readonly pattern: string;
  /** 1-based line typed after the name (`foo.py:12`), if any. */
  readonly line?: number;
  readonly column?: number;
}

const LINE_SUFFIX = /^(.+?)(?::(\d+)(?::(\d+))?|\s+line\s+(\d+)|\((\d+)(?:,\s*(\d+))?\))\s*$/;

/** Splits `foo.py:12:5`, `foo.py line 12` or `foo.py(12, 5)` like PyCharm's `getTransformedPattern`. */
export function parseFilePattern(raw: string): FilePattern {
  const m = LINE_SUFFIX.exec(raw);
  if (!m) return { pattern: raw };
  const line = m[2] ?? m[4] ?? m[5];
  const column = m[3] ?? m[6];
  return {
    pattern: m[1]!,
    ...(line !== undefined ? { line: Number(line) } : {}),
    ...(column !== undefined ? { column: Number(column) } : {}),
  };
}

/** `getSanitizedPattern`: backslashes become slashes, leading and trailing slashes are dropped. */
export function sanitizePattern(pattern: string): string {
  let s = pattern.replaceAll('\\', '/');
  if (s.startsWith('./')) s = s.slice(1);
  return s.replace(/^\/+/, '').replace(/\/+$/, '');
}

/** `getQualifiedNameMatcher`: the directory part, with `*` around every slash. */
export function qualifiedNameMatcher(pattern: string): Matcher {
  const p = '*' + pattern.replaceAll('\\', '*\\*').replaceAll('/', '*/*');
  return buildMatcher(p, { caseSensitivity: MatchingCaseSensitivity.NONE, preferStartMatches: true });
}

interface NameMatch {
  readonly name: string;
  readonly degree: number;
}

function nameWithoutExtensionLower(name: string): string {
  const dot = name.lastIndexOf('.');
  return (dot > 0 ? name.slice(0, dot) : name).toLowerCase();
}

/**
 * `findMatchStartingPosition`: walks the pattern backwards, looking for its letters and digits in
 * the name from the end. Returns how many leading pattern characters could not be placed (0 means
 * the whole pattern fits).
 */
function matchStartingPosition(candidate: string, lower: number[], upper: number[], letterOrDigit: boolean[]): number {
  let candidatePos = candidate.length;
  let pos = lower.length;
  for (; pos > 0; pos--) {
    if (!letterOrDigit[pos - 1]) continue;
    const c = lower[pos - 1];
    const C = upper[pos - 1];
    candidatePos--;
    while (candidatePos >= 0) {
      const cc = candidate.charCodeAt(candidatePos);
      if (cc === c || cc === C) break;
      candidatePos--;
    }
    if (candidatePos < 0) break;
  }
  return pos;
}

/** Sorts names into the groups of `NameGrouper`, one per pattern suffix. */
class NameGrouper {
  private readonly candidates: string[][];
  index = 0;

  constructor(
    readonly namePattern: string,
    names: Iterable<string>,
  ) {
    this.candidates = Array.from({ length: namePattern.length }, () => []);
    const codes = Array.from({ length: namePattern.length }, (_, i) => namePattern.charCodeAt(i));
    const lower = codes.map(toLowerCase);
    const upper = codes.map(toUpperCase);
    const letterOrDigit = lower.map(isLetterOrDigit);
    for (const name of names) {
      const position = matchStartingPosition(name, lower, upper, letterOrDigit);
      if (position < namePattern.length) this.candidates[position]!.push(name);
    }
  }

  /** Names matching the pattern suffix that starts at `index`; the others drop to the next group. */
  nextGroup(): { suffix: string; matches: NameMatch[] } | null {
    if (this.index >= this.namePattern.length) return null;
    const suffix = this.namePattern.slice(this.index);
    const preferStart = this.index === 0 && !suffix.startsWith('*');
    const matcher = buildMatcher((this.index > 0 ? ' ' : '*') + suffix, {
      caseSensitivity: MatchingCaseSensitivity.NONE,
      preferStartMatches: preferStart,
    });
    const matches: NameMatch[] = [];
    for (const name of this.candidates[this.index]!) {
      const fragments = matcher.matchingFragments(name);
      if (fragments !== null) {
        matches.push({ name, degree: matcher.matchingDegree(name, false, fragments) });
      } else if (this.index + 1 < this.namePattern.length) {
        this.candidates[this.index + 1]!.push(name);
      }
    }
    this.candidates[this.index] = [];
    this.index++;
    return { suffix, matches };
  }
}

/** Groups consecutive elements that the comparator calls equal (`StreamEx.groupRuns`). */
function groupRuns<T>(items: readonly T[], compare: (a: T, b: T) => number): T[][] {
  const runs: T[][] = [];
  for (const item of items) {
    const last = runs[runs.length - 1];
    if (last && compare(last[last.length - 1]!, item) === 0) last.push(item);
    else runs.push([item]);
  }
  return runs;
}

function stableSort<T>(items: readonly T[], compare: (a: T, b: T) => number): T[] {
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => compare(a.item, b.item) || a.i - b.i)
    .map((x) => x.item);
}

export interface FileSearchOptions {
  readonly proximity: ProximityContext;
  /** Stop after this many results, like PyCharm's per-contributor limit. */
  readonly limit: number;
}

/** Search the index for `rawPattern` (line suffix already removed). Results are in emission order. */
export function searchFiles(index: FileIndexSnapshot, rawPattern: string, options: FileSearchOptions): FileMatch[] {
  const results: FileMatch[] = [];
  const seen = new Set<string>();
  const emit = (file: IndexedFile, weight: number): boolean => {
    if (seen.has(file.key)) return true;
    seen.add(file.key);
    results.push({ file, weight });
    return results.length < options.limit;
  };

  // A pasted path to a file of the workspace comes first.
  if (rawPattern.includes('/') || rawPattern.includes('\\')) {
    const absolute = index.byAbsolutePath.get(rawPattern.trim().replaceAll('\\', '/').toLowerCase());
    if (absolute && !emit(absolute, EXACT_MATCH_DEGREE)) return results;
  }

  const sanitized = sanitizePattern(rawPattern);
  const qualifierEnd = sanitized.lastIndexOf('/') + 1;
  const grouper = new NameGrouper(sanitized.slice(qualifierEnd), index.byName.keys());
  let dirPattern: string | null = sanitized.slice(0, qualifierEnd);
  if (!directoryPatternHasMatch(index, dirPattern)) dirPattern = null;

  while (dirPattern !== null) {
    const charIndex = grouper.index;
    const group = grouper.nextGroup();
    if (group === null) break;
    if (!processGroup(index, group.suffix, group.matches, dirPattern, rawPattern, options.proximity, emit)) {
      return results;
    }
    // "Slashless" matching: the next group's leading characters must match a directory instead.
    const next: string = dirPattern + grouper.namePattern.charAt(charIndex);
    dirPattern = directoryPatternHasMatch(index, next) ? next : null;
  }
  return results;
}

/** `DirectoryPathMatcher.appendChar`/`root`: is there at least one directory this pattern fits? */
function directoryPatternHasMatch(index: FileIndexSnapshot, dirPattern: string): boolean {
  // appendChar does not filter on '*', '/' or ' ', so trailing ones are not checked against directories
  // (a directory full name has no trailing slash for "tools/" to match).
  const checked = dirPattern.replace(/[*/ ]+$/, '');
  if (checked.replace(/[*/ ]/g, '') === '') return true;
  const matcher = qualifiedNameMatcher(checked);
  return index.directories.some((dir) => matcher.matches(dir));
}

function processGroup(
  index: FileIndexSnapshot,
  suffix: string,
  matches: readonly NameMatch[],
  dirPattern: string,
  completePattern: string,
  proximity: ProximityContext,
  emit: (file: IndexedFile, weight: number) => boolean,
): boolean {
  // matchingDegreeComparator: names that start with the suffix exactly (case included) first, then by degree.
  const byDegree = (a: NameMatch, b: NameMatch): number => {
    const exactA = a.name.startsWith(suffix);
    const exactB = b.name.startsWith(suffix);
    if (exactA && exactB) return 0;
    if (exactA !== exactB) return exactA ? -1 : 1;
    return b.degree - a.degree;
  };
  const byNameWithoutExtension = (a: NameMatch, b: NameMatch): number => {
    const x = nameWithoutExtensionLower(a.name);
    const y = nameWithoutExtensionLower(b.name);
    return x < y ? -1 : x > y ? 1 : 0;
  };
  const qualifierMatcher = qualifiedNameMatcher(dirPattern);

  for (const degreeGroup of groupRuns(stableSort(matches, byDegree), byDegree)) {
    const ordered: FileMatch[] = [];
    for (const nameGroup of groupRuns(stableSort(degreeGroup, byNameWithoutExtension), byNameWithoutExtension)) {
      ordered.push(...filesForNames(index, nameGroup, proximity));
    }
    const weighted = dirPattern === '' ? ordered : matchQualifiers(qualifierMatcher, ordered, completePattern);
    for (const match of weighted) {
      if (!emit(match.file, match.weight)) return false;
    }
  }
  return true;
}

/** `getItemsForNames`: files of these names, closest first, then shallowest, then by path. */
function filesForNames(index: FileIndexSnapshot, names: readonly NameMatch[], proximity: ProximityContext): FileMatch[] {
  const group: FileMatch[] = [];
  for (const match of names) {
    for (const file of index.byName.get(match.name) ?? []) {
      group.push({ file, weight: match.degree });
    }
  }
  return stableSort(group, (a, b) => {
    const p = compareProximity(a.file, b.file, proximity);
    if (p !== 0) return p;
    if (a.file.depth !== b.file.depth) return a.file.depth - b.file.depth;
    return a.file.fullName < b.file.fullName ? -1 : a.file.fullName > b.file.fullName ? 1 : 0;
  });
}

/** `matchQualifiers`: keep files whose directory fits the directory pattern, re-weighted by that fit. */
function matchQualifiers(qualifierMatcher: Matcher, files: readonly FileMatch[], completePattern: string): FileMatch[] {
  const exactSuffix = sanitizeForExactMatch(completePattern);
  const matching: FileMatch[] = [];
  for (const { file } of files) {
    const qualifier = file.parentPath;
    const fragments = qualifierMatcher.matchingFragments(qualifier);
    const exact = file.fullName.endsWith(exactSuffix);
    if (fragments !== null) {
      const last = fragments[fragments.length - 1];
      const gapPenalty = last === undefined ? 0 : qualifier.length - last.end;
      const degree = qualifierMatcher.matchingDegree(qualifier, false, fragments);
      if (degree !== MIN_DEGREE) {
        matching.push({ file, weight: degree - gapPenalty + (exact ? EXACT_MATCH_DEGREE : 0) });
      }
    } else if (exact) {
      matching.push({ file, weight: EXACT_MATCH_DEGREE });
    }
  }
  return stableSort(matching, (a, b) => b.weight - a.weight);
}

function sanitizeForExactMatch(pattern: string): string {
  return pattern.trimEnd().replaceAll('\\', '/');
}
