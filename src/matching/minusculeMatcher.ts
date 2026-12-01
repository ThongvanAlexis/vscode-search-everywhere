/**
 * The PyCharm name matcher, ported line by line from `com.intellij.psi.codeStyle.MinusculeMatcherImpl`
 * and `PreferStartMatchMatcherWrapper` (IntelliJ Platform, Apache 2.0). See NOTICE.md.
 *
 * A pattern matches a name when its pieces can be laid on the starts of the name's words:
 * `capDi` matches `capture_dialogs.py`, `CDP` matches `CaptureDialogsPane`. `*` and space are
 * wildcards; a leading `*` lets the first piece start in the middle of a word.
 * `matchingDegree` turns a match into an integer score; higher is better.
 *
 * Kept deliberately close to the Java so that the two can be compared method by method. The unit
 * tests replay outputs recorded from the real PyCharm classes (test/unit/fixtures).
 */
import {
  charsEqualIgnoreCase,
  isDigit,
  isLetterOrDigit,
  isLowerCase,
  isUpperCase,
  isWhitespace,
  toLowerCase,
  toUpperCase,
} from './chars';
import { isWordStart, nextWord } from './nameUtil';

/** Half-open range `[start, end)` of matched characters in a name. */
export interface TextRange {
  readonly start: number;
  readonly end: number;
}

export type Fragments = readonly TextRange[];

export enum MatchingCaseSensitivity {
  NONE = 'NONE',
  FIRST_LETTER = 'FIRST_LETTER',
  ALL = 'ALL',
}

export interface Matcher {
  readonly pattern: string;
  /** Matched ranges, or `null` when the name does not match. An empty array means "matches everything". */
  matchingFragments(name: string): Fragments | null;
  /** Score of a match; `Number.MIN_SAFE_INTEGER`-like sentinel (`MIN_DEGREE`) when it does not match. */
  matchingDegree(name: string, valueStartCaseMatch?: boolean, fragments?: Fragments | null): number;
  matches(name: string): boolean;
}

export interface MatcherOptions {
  caseSensitivity?: MatchingCaseSensitivity;
  /** "Hard" separators: matching may not jump over them unless the pattern has humps or separators. */
  separators?: string;
  /** Adds `START_MATCH_WEIGHT` when the match starts at the first character of the name. */
  preferStartMatches?: boolean;
}

/** Java's `Integer.MIN_VALUE`, returned for a non-matching name. */
export const MIN_DEGREE = -2147483648;
export const START_MATCH_WEIGHT = 10000;

const STAR = 42;
const SPACE = 32;
const DOT = 46;

function range(from: number, length: number): TextRange {
  return { start: from, end: from + length };
}

function isWordSeparator(c: number): boolean {
  return isWhitespace(c) || c === 95 /* _ */ || c === 45 /* - */ || c === 58 /* : */ || c === 43 /* + */ || c === DOT;
}

function isAsciiString(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) >= 128) return false;
  }
  return true;
}

function containsAnyChar(s: string, chars: string, start: number, end: number): boolean {
  for (let i = start; i < end; i++) {
    if (chars.includes(s.charAt(i))) return true;
  }
  return false;
}

function indexOfAny(s: string, chars: string, start: number, end: number): number {
  for (let i = start; i < end && i < s.length; i++) {
    if (chars.includes(s.charAt(i))) return i;
  }
  return -1;
}

/** `MinusculeMatcherImpl.nextWord`: unlike `NameUtilCore.nextWord`, every digit is a hump of its own. */
function nextHump(name: string, start: number): number {
  return start < name.length && isDigit(name.charCodeAt(start)) ? start + 1 : nextWord(name, start);
}

function prependRange(ranges: Fragments, from: number, length: number): Fragments {
  const head = ranges[0];
  if (head !== undefined && head.start === from + length) {
    return [{ start: from, end: head.end }, ...ranges.slice(1)];
  }
  return [range(from, length), ...ranges];
}

class MinusculeMatcherImpl implements Matcher {
  private readonly p: string;
  private readonly hardSeparators: string;
  private readonly options: MatchingCaseSensitivity;
  private readonly hasHumps: boolean;
  private readonly hasSeparators: boolean;
  private readonly hasDots: boolean;
  private readonly lower: boolean[] = [];
  private readonly upper: boolean[] = [];
  private readonly wordSeparator: boolean[] = [];
  private readonly toUpper: number[] = [];
  private readonly toLower: number[] = [];
  private readonly meaningful: number[] = [];
  private readonly minNameLength: number;

  constructor(pattern: string, options: MatchingCaseSensitivity, hardSeparators: string) {
    this.options = options;
    // Strings.trimEnd(pattern, "* "): drops one trailing "* ".
    this.p = pattern.endsWith('* ') ? pattern.slice(0, -2) : pattern;
    this.hardSeparators = hardSeparators;

    for (let k = 0; k < this.p.length; k++) {
      const c = this.p.charCodeAt(k);
      this.lower[k] = isLowerCase(c);
      this.upper[k] = isUpperCase(c);
      this.wordSeparator[k] = isWordSeparator(c);
      this.toUpper[k] = toUpperCase(c);
      this.toLower[k] = toLowerCase(c);
      if (!this.isWildcard(k)) {
        this.meaningful.push(this.toLower[k]!, this.toUpper[k]!);
      }
    }

    let i = 0;
    while (this.isWildcard(i)) i++;
    this.hasHumps = this.hasFlag(i + 1, this.upper) && this.hasFlag(i, this.lower);
    this.hasSeparators = this.hasFlag(i, this.wordSeparator);
    this.hasDots = this.p.indexOf('.', i) >= 0;
    this.minNameLength = this.meaningful.length / 2;
  }

  get pattern(): string {
    return this.p;
  }

  matches(name: string): boolean {
    return this.matchingFragments(name) !== null;
  }

  private hasFlag(start: number, flags: boolean[]): boolean {
    for (let i = start; i < this.p.length; i++) {
      if (flags[i]) return true;
    }
    return false;
  }

  private pc(i: number): number {
    return this.p.charCodeAt(i);
  }

  matchingDegree(name: string, valueStartCaseMatch = false, fragments: Fragments | null = this.matchingFragments(name)): number {
    if (fragments === null) return MIN_DEGREE;
    if (fragments.length === 0) return 0;

    const first = fragments[0]!;
    const startMatch = first.start === 0;
    const valuedStartMatch = startMatch && valueStartCaseMatch;
    let matchingCase = 0;
    let p = -1;
    let skippedHumps = 0;
    let nextHumpStart = 0;
    let humpStartMatchedUpperCase = false;

    for (let r = 0; r < fragments.length; r++) {
      const fragment = fragments[r]!;
      for (let i = fragment.start; i < fragment.end; i++) {
        const afterGap = i === fragment.start && r !== 0;
        let isHumpStart = false;
        for (; nextHumpStart <= i; nextHumpStart = nextHump(name, nextHumpStart)) {
          if (nextHumpStart === i) {
            isHumpStart = true;
          } else if (afterGap) {
            skippedHumps++;
          }
        }

        const c = name.charCodeAt(i);
        p = this.indexOfInPatternIgnoreCase(c, p + 1);
        if (p < 0) break;

        if (isHumpStart) {
          humpStartMatchedUpperCase = c === this.pc(p) && this.upper[p]!;
        }
        matchingCase += this.evaluateCaseMatching(valuedStartMatch, p, humpStartMatchedUpperCase, i, afterGap, isHumpStart, c);
      }
    }

    const startIndex = first.start;
    const afterSeparator = indexOfAny(name, this.hardSeparators, 0, startIndex) >= 0;
    const wordStart = startIndex === 0 || (isWordStart(name, startIndex) && !isWordStart(name, startIndex - 1));
    const finalMatch = fragments[fragments.length - 1]!.end === name.length;
    return (
      (wordStart ? 1000 : 0) +
      matchingCase -
      fragments.length -
      skippedHumps * 10 +
      (afterSeparator ? 0 : 2) +
      (startMatch ? 1 : 0) +
      (finalMatch ? 1 : 0)
    );
  }

  /** `Strings.indexOf(myPattern, c, from, length, false)`: case-insensitive search in the pattern. */
  private indexOfInPatternIgnoreCase(c: number, from: number): number {
    for (let i = from; i < this.p.length; i++) {
      if (charsEqualIgnoreCase(this.pc(i), c)) return i;
    }
    return -1;
  }

  private evaluateCaseMatching(
    valuedStartMatch: boolean,
    patternIndex: number,
    humpStartMatchedUpperCase: boolean,
    nameIndex: number,
    afterGap: boolean,
    isHumpStart: boolean,
    nameChar: number,
  ): number {
    if (afterGap && isHumpStart && this.lower[patternIndex]) return -10;
    if (nameChar === this.pc(patternIndex)) {
      if (this.upper[patternIndex]) return 50;
      if (nameIndex === 0 && valuedStartMatch) return 150;
      if (isHumpStart) return 1;
    } else {
      if (isHumpStart) return -1;
      if (this.lower[patternIndex] && humpStartMatchedUpperCase) return -1;
    }
    return 0;
  }

  matchingFragments(name: string): Fragments | null {
    if (name.length < this.minNameLength) return null;
    if (this.p.length > 100) return this.matchBySubstring(name);

    // Quick rejection: every meaningful pattern letter must appear in order.
    let patternIndex = 0;
    for (let i = 0; i < name.length && patternIndex < this.meaningful.length; i++) {
      const c = name.charCodeAt(i);
      if (c === this.meaningful[patternIndex] || c === this.meaningful[patternIndex + 1]) {
        patternIndex += 2;
      }
    }
    if (patternIndex < this.minNameLength * 2) return null;

    return this.matchWildcards(name, 0, 0, isAsciiString(name));
  }

  private matchBySubstring(name: string): Fragments | null {
    const infix = this.isPatternChar(0, STAR);
    const filtered = this.p.replaceAll('*', '');
    if (name.length < filtered.length) return null;
    if (infix) {
      const index = name.toLowerCase().indexOf(filtered.toLowerCase());
      return index >= 0 ? [range(index, filtered.length - 1)] : null;
    }
    // CharArrayUtil.regionMatches(filtered, 0, filtered.length, name): only an exact equal name passes.
    return name === filtered ? [range(0, filtered.length)] : null;
  }

  private matchWildcards(name: string, patternIndex: number, nameIndex: number, isAsciiName: boolean): Fragments | null {
    if (nameIndex < 0) return null;
    if (!this.isWildcard(patternIndex)) {
      if (patternIndex === this.p.length) return [];
      return this.matchFragment(name, patternIndex, nameIndex, isAsciiName);
    }

    do {
      patternIndex++;
    } while (this.isWildcard(patternIndex));

    if (patternIndex !== this.p.length) {
      return this.matchSkippingWords(
        name,
        patternIndex,
        this.findNextPatternCharOccurrence(name, nameIndex, patternIndex, isAsciiName),
        true,
        isAsciiName,
      );
    }
    if (
      this.isTrailingSpacePattern() &&
      nameIndex !== name.length &&
      (patternIndex < 2 || !(isUpperCase(this.pc(patternIndex - 2)) || isDigit(this.pc(patternIndex - 2))))
    ) {
      const spaceIndex = name.indexOf(' ', nameIndex);
      return spaceIndex >= 0 ? [range(spaceIndex, 1)] : null;
    }
    return [];
  }

  private isTrailingSpacePattern(): boolean {
    return this.isPatternChar(this.p.length - 1, SPACE);
  }

  private matchSkippingWords(
    name: string,
    patternIndex: number,
    nameIndex: number,
    allowSpecialChars: boolean,
    isAsciiName: boolean,
  ): Fragments | null {
    let maxFoundLength = 0;
    while (nameIndex >= 0) {
      const fragmentLength = this.seemsLikeFragmentStart(name, patternIndex, nameIndex)
        ? this.maxMatchingFragment(name, patternIndex, nameIndex)
        : 0;
      if (fragmentLength > maxFoundLength || (nameIndex + fragmentLength === name.length && this.isTrailingSpacePattern())) {
        if (!this.isMiddleMatch(name, patternIndex, nameIndex)) {
          maxFoundLength = fragmentLength;
        }
        const ranges = this.matchInsideFragment(name, patternIndex, nameIndex, isAsciiName, fragmentLength);
        if (ranges !== null) return ranges;
      }
      const next = this.findNextPatternCharOccurrence(name, nameIndex + 1, patternIndex, isAsciiName);
      nameIndex = allowSpecialChars ? next : this.checkForSpecialChars(name, nameIndex + 1, next, patternIndex);
    }
    return null;
  }

  private findNextPatternCharOccurrence(name: string, startAt: number, patternIndex: number, isAsciiName: boolean): number {
    return !this.isPatternChar(patternIndex - 1, STAR) && !this.wordSeparator[patternIndex]
      ? this.indexOfWordStart(name, patternIndex, startAt, isAsciiName)
      : this.indexOfIgnoreCase(name, startAt, this.pc(patternIndex), patternIndex, isAsciiName);
  }

  private checkForSpecialChars(name: string, start: number, end: number, patternIndex: number): number {
    if (end < 0) return -1;
    if (!this.hasSeparators && !this.hasHumps && containsAnyChar(name, this.hardSeparators, start, end)) return -1;
    if (this.hasDots && !this.isPatternChar(patternIndex - 1, DOT) && name.slice(start, end).includes('.')) return -1;
    return end;
  }

  private seemsLikeFragmentStart(name: string, patternIndex: number, nextOccurrence: number): boolean {
    return (
      !this.upper[patternIndex] ||
      isUpperCase(name.charCodeAt(nextOccurrence)) ||
      isWordStart(name, nextOccurrence) ||
      (!this.hasHumps && this.options !== MatchingCaseSensitivity.ALL)
    );
  }

  private charEquals(patternChar: number, patternIndex: number, c: number, ignoreCase: boolean): boolean {
    return patternChar === c || (ignoreCase && (this.toLower[patternIndex] === c || this.toUpper[patternIndex] === c));
  }

  private matchFragment(name: string, patternIndex: number, nameIndex: number, isAsciiName: boolean): Fragments | null {
    const fragmentLength = this.maxMatchingFragment(name, patternIndex, nameIndex);
    return fragmentLength === 0 ? null : this.matchInsideFragment(name, patternIndex, nameIndex, isAsciiName, fragmentLength);
  }

  private maxMatchingFragment(name: string, patternIndex: number, nameIndex: number): number {
    if (!this.isFirstCharMatching(name, nameIndex, patternIndex)) return 0;
    const ignoreCase = this.options !== MatchingCaseSensitivity.ALL;
    let i = 1;
    for (; nameIndex + i < name.length && patternIndex + i < this.p.length; i++) {
      const nameChar = name.charCodeAt(nameIndex + i);
      if (!this.charEquals(this.pc(patternIndex + i), patternIndex + i, nameChar, ignoreCase)) {
        if (this.isSkippingDigitBetweenPatternDigits(patternIndex + i, nameChar)) return 0;
        break;
      }
    }
    return i;
  }

  private isSkippingDigitBetweenPatternDigits(patternIndex: number, nameChar: number): boolean {
    return isDigit(this.pc(patternIndex)) && isDigit(this.pc(patternIndex - 1)) && isDigit(nameChar);
  }

  private matchInsideFragment(
    name: string,
    patternIndex: number,
    nameIndex: number,
    isAsciiName: boolean,
    fragmentLength: number,
  ): Fragments | null {
    const minFragment = this.isMiddleMatch(name, patternIndex, nameIndex) ? 3 : 1;
    return (
      this.improveCamelHumps(name, patternIndex, nameIndex, isAsciiName, fragmentLength, minFragment) ??
      this.findLongestMatchingPrefix(name, patternIndex, nameIndex, isAsciiName, fragmentLength, minFragment)
    );
  }

  private isMiddleMatch(name: string, patternIndex: number, nameIndex: number): boolean {
    return (
      this.isPatternChar(patternIndex - 1, STAR) &&
      !this.isWildcard(patternIndex + 1) &&
      isLetterOrDigit(name.charCodeAt(nameIndex)) &&
      !isWordStart(name, nameIndex)
    );
  }

  private findLongestMatchingPrefix(
    name: string,
    patternIndex: number,
    nameIndex: number,
    isAsciiName: boolean,
    fragmentLength: number,
    minFragment: number,
  ): Fragments | null {
    if (patternIndex + fragmentLength >= this.p.length) {
      return [range(nameIndex, fragmentLength)];
    }
    for (let i = fragmentLength; i >= minFragment || (i > 0 && this.isWildcard(patternIndex + i)); i--) {
      let ranges: Fragments | null;
      if (this.isWildcard(patternIndex + i)) {
        ranges = this.matchWildcards(name, patternIndex + i, nameIndex + i, isAsciiName);
      } else {
        let nextOccurrence = this.findNextPatternCharOccurrence(name, nameIndex + i + 1, patternIndex + i, isAsciiName);
        nextOccurrence = this.checkForSpecialChars(name, nameIndex + i, nextOccurrence, patternIndex + i);
        ranges = nextOccurrence >= 0 ? this.matchSkippingWords(name, patternIndex + i, nextOccurrence, false, isAsciiName) : null;
      }
      if (ranges !== null) return prependRange(ranges, nameIndex, i);
    }
    return null;
  }

  private improveCamelHumps(
    name: string,
    patternIndex: number,
    nameIndex: number,
    isAsciiName: boolean,
    maxFragment: number,
    minFragment: number,
  ): Fragments | null {
    for (let i = minFragment; i < maxFragment; i++) {
      if (this.upper[patternIndex + i] && this.pc(patternIndex + i) !== name.charCodeAt(nameIndex + i)) {
        const ranges = this.matchWildcards(
          name,
          patternIndex + i,
          this.indexOfWordStart(name, patternIndex + i, nameIndex + i, isAsciiName),
          isAsciiName,
        );
        if (ranges !== null) return prependRange(ranges, nameIndex, i);
      }
    }
    return null;
  }

  private isFirstCharMatching(name: string, nameIndex: number, patternIndex: number): boolean {
    if (nameIndex >= name.length) return false;
    const ignoreCase = this.options !== MatchingCaseSensitivity.ALL;
    const patternChar = this.pc(patternIndex);
    if (!this.charEquals(patternChar, patternIndex, name.charCodeAt(nameIndex), ignoreCase)) return false;
    return (
      this.options !== MatchingCaseSensitivity.FIRST_LETTER ||
      (patternIndex !== 0 && (patternIndex !== 1 || !this.isWildcard(0))) ||
      !(isUpperCase(patternChar) || isLowerCase(patternChar)) ||
      isUpperCase(patternChar) === isUpperCase(name.charCodeAt(0))
    );
  }

  private isWildcard(patternIndex: number): boolean {
    if (patternIndex < 0 || patternIndex >= this.p.length) return false;
    const c = this.pc(patternIndex);
    return c === SPACE || c === STAR;
  }

  private isPatternChar(patternIndex: number, c: number): boolean {
    return patternIndex >= 0 && patternIndex < this.p.length && this.pc(patternIndex) === c;
  }

  private indexOfWordStart(name: string, patternIndex: number, startFrom: number, isAsciiName: boolean): number {
    const p = this.pc(patternIndex);
    const allowed =
      !this.hasHumps || !this.lower[patternIndex] || (patternIndex > 0 && this.wordSeparator[patternIndex - 1]);
    if (startFrom >= name.length || !allowed) return -1;

    const isSpecialSymbol = !isLetterOrDigit(p);
    let i = startFrom;
    for (;;) {
      i = this.indexOfIgnoreCase(name, i, p, patternIndex, isAsciiName);
      if (i < 0) return -1;
      if (isSpecialSymbol || isWordStart(name, i)) return i;
      i++;
    }
  }

  private indexOfIgnoreCase(name: string, fromIndex: number, p: number, patternIndex: number, isAsciiName: boolean): number {
    const from = Math.max(0, fromIndex);
    if (isAsciiName && p < 128) {
      const upper = this.toUpper[patternIndex];
      const lower = this.toLower[patternIndex];
      for (let i = from; i < name.length; i++) {
        const c = name.charCodeAt(i);
        if (c === upper || c === lower) return i;
      }
      return -1;
    }
    for (let i = from; i < name.length; i++) {
      if (charsEqualIgnoreCase(name.charCodeAt(i), p)) return i;
    }
    return -1;
  }
}

/** `PreferStartMatchMatcherWrapper`: +10000 when the match starts at the first character. */
class PreferStartMatchMatcher implements Matcher {
  constructor(private readonly delegate: Matcher) {}

  get pattern(): string {
    return this.delegate.pattern;
  }

  matches(name: string): boolean {
    return this.delegate.matches(name);
  }

  matchingFragments(name: string): Fragments | null {
    return this.delegate.matchingFragments(name);
  }

  matchingDegree(name: string, valueStartCaseMatch = false, fragments: Fragments | null = this.matchingFragments(name)): number {
    const degree = this.delegate.matchingDegree(name, valueStartCaseMatch, fragments);
    if (fragments !== null && fragments.length > 0 && fragments[0]!.start === 0) {
      return degree + START_MATCH_WEIGHT;
    }
    return degree;
  }
}

/** `NameUtil.buildMatcher(pattern).withCaseSensitivity(..).withSeparators(..)[.preferringStartMatches()].build()`. */
export function buildMatcher(pattern: string, options: MatcherOptions = {}): Matcher {
  const matcher = new MinusculeMatcherImpl(
    pattern,
    options.caseSensitivity ?? MatchingCaseSensitivity.NONE,
    options.separators ?? '',
  );
  return options.preferStartMatches ? new PreferStartMatchMatcher(matcher) : matcher;
}

/** `MinusculeMatcher.isStartMatch`: no fragment, or the first one starts at 0. */
export function isStartMatch(fragments: Fragments): boolean {
  return fragments.length === 0 || fragments[0]!.start === 0;
}
