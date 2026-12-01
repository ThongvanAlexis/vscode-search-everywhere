/**
 * Java `Character` predicates used by the PyCharm matcher, on UTF-16 code units.
 *
 * The Java code works on `char`, so code units are the faithful unit here too. ASCII takes a fast
 * path; anything else goes through Unicode property regexes, which mirror the Java definitions:
 * `Character.isUpperCase` is the Unicode `Uppercase` property, `isLowerCase` is `Lowercase`,
 * `isDigit` is `Nd`, `isLetter` is `L`.
 */

const UPPER = /\p{Uppercase}/u;
const LOWER = /\p{Lowercase}/u;
const LETTER = /\p{L}/u;
const DIGIT = /\p{Nd}/u;
const IDEOGRAPHIC = /\p{Ideographic}/u;
const KATAKANA = /\p{Script=Katakana}/u;
const HIRAGANA = /\p{Script=Hiragana}/u;
const COMMON = /\p{Script=Common}/u;

function test(re: RegExp, code: number): boolean {
  return re.test(String.fromCharCode(code));
}

export function isUpperCase(code: number): boolean {
  if (code < 128) return code >= 65 && code <= 90;
  return test(UPPER, code);
}

export function isLowerCase(code: number): boolean {
  if (code < 128) return code >= 97 && code <= 122;
  return test(LOWER, code);
}

export function isDigit(code: number): boolean {
  if (code < 128) return code >= 48 && code <= 57;
  return test(DIGIT, code);
}

export function isLetter(code: number): boolean {
  if (code < 128) return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
  return test(LETTER, code);
}

export function isLetterOrDigit(code: number): boolean {
  return isLetter(code) || isDigit(code);
}

export function isIdeographic(code: number): boolean {
  return code >= 128 && test(IDEOGRAPHIC, code);
}

/** `Character.isWhitespace`: Unicode spaces except the non-breaking ones, plus the ASCII controls. */
export function isWhitespace(code: number): boolean {
  if (code === 0x20 || (code >= 0x09 && code <= 0x0d) || (code >= 0x1c && code <= 0x1f)) return true;
  if (code < 128 || code === 0xa0 || code === 0x2007 || code === 0x202f) return false;
  return /[\p{Zs}\p{Zl}\p{Zp}]/u.test(String.fromCharCode(code));
}

/** `StringUtilRt.toUpperCase(char)`: single-char mapping, never expands (ß stays ß). */
export function toUpperCase(code: number): number {
  if (code < 97) return code;
  if (code <= 122) return code - 32;
  if (code < 128) return code;
  const mapped = String.fromCharCode(code).toUpperCase();
  return mapped.length === 1 ? mapped.charCodeAt(0) : code;
}

export function toLowerCase(code: number): number {
  if (code < 65) return code;
  if (code <= 90) return code + 32;
  if (code < 128) return code;
  const mapped = String.fromCharCode(code).toLowerCase();
  return mapped.length === 1 ? mapped.charCodeAt(0) : code;
}

/** `StringUtilRt.charsEqualIgnoreCase`. */
export function charsEqualIgnoreCase(a: number, b: number): boolean {
  return a === b || toUpperCase(a) === toUpperCase(b) || toLowerCase(a) === toLowerCase(b);
}

function isKana(code: number): boolean {
  return test(KATAKANA, code) || test(HIRAGANA, code);
}

/** `NameUtilCore.isKanaBreak`: a script change involving katakana or hiragana starts a word. */
export function isKanaBreak(cur: number, prev: number): boolean {
  const maybeKana = (c: number): boolean => (c >= 12352 && c <= 13144) || (c >= 65382 && c <= 65437);
  if (!maybeKana(cur) && !maybeKana(prev)) return false;
  const curChar = String.fromCharCode(cur);
  const prevChar = String.fromCharCode(prev);
  const sameScript =
    (test(KATAKANA, cur) && test(KATAKANA, prev)) ||
    (test(HIRAGANA, cur) && test(HIRAGANA, prev)) ||
    (COMMON.test(curChar) && COMMON.test(prevChar));
  if (sameScript) return false;
  return (isKana(cur) || isKana(prev)) && !COMMON.test(prevChar) && !COMMON.test(curChar);
}
