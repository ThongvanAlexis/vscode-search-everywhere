/**
 * Word boundaries, ported from `com.intellij.util.text.NameUtilCore` (IntelliJ Platform, Apache 2.0).
 * Works on UTF-16 code units; the Java original uses code points, which only differs for
 * characters outside the Basic Multilingual Plane.
 */
import {
  isDigit,
  isIdeographic,
  isKanaBreak,
  isLetter,
  isLetterOrDigit,
  isLowerCase,
  isUpperCase,
} from './chars';

/** True when a new "word" (camel hump) starts at `i`: `fooBar` → `B`, `foo_bar` → `b`, `x2` → `2`. */
export function isWordStart(text: string, i: number): boolean {
  const cur = text.charCodeAt(i);
  const prev = i > 0 ? text.charCodeAt(i - 1) : -1;
  if (isUpperCase(cur)) {
    if (!isUpperCase(prev)) return true;
    // Inside an upper-case run, the last capital before a lower-case letter starts a word: HTTPServer → S.
    return i + 1 < text.length && isLowerCase(text.charCodeAt(i + 1));
  }
  if (isDigit(cur)) return true;
  if (!isLetter(cur)) return false;
  if (isIdeographic(cur)) return true;
  return i === 0 || !isLetterOrDigit(text.charCodeAt(i - 1)) || isHardCodedWordStart(text, i) || isKanaBreak(cur, prev);
}

function isHardCodedWordStart(text: string, i: number): boolean {
  return (
    text.charCodeAt(i) === 108 /* l */ &&
    i < text.length - 1 &&
    text.charCodeAt(i + 1) === 110 /* n */ &&
    (text.length === i + 2 || isWordStart(text, i + 2))
  );
}

/** Index just after the word that starts at `start`. */
export function nextWord(text: string, start: number): number {
  if (!isLetterOrDigit(text.charCodeAt(start))) return start + 1;

  let i = start;
  while (i < text.length && isDigit(text.charCodeAt(i))) i++;
  if (i > start) return i;

  while (i < text.length && isUpperCase(text.charCodeAt(i))) i++;
  if (i > start + 1) {
    // An upper-case run: the last capital belongs to the next word when a letter follows (HTTPServer).
    return i !== text.length && isLetter(text.charCodeAt(i)) ? i - 1 : i;
  }

  if (i === start) i += 1;
  while (i < text.length) {
    if (!isLetter(text.charCodeAt(i)) || isWordStart(text, i)) break;
    i++;
  }
  return i;
}
