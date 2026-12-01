/**
 * Workarounds that keep VS Code's QuickPick from re-filtering and re-sorting our results (docs/02).
 *
 * The QuickPick matches the typed text against each label and sorts the matching items with its own
 * algorithm. Extensions cannot turn that off. A WORD JOINER (U+2060, invisible) between every character
 * of a label makes VS Code's matcher (regex, prefix, camel case, contiguous substring) find nothing.
 * Every item is `alwaysShow`, so nothing is hidden, and nothing is reordered.
 * A typed `*` would become `.*` in VS Code's regex and match again, so it is replaced in the input by
 * the look-alike `∗` (U+2217) and mapped back before searching.
 */

export const WORD_JOINER = '⁠';
export const STAR_LOOKALIKE = '∗';

/** The label as shown, unmatchable by VS Code's QuickPick filter. */
export function opaqueLabel(text: string): string {
  return [...escapeIcons(text)].join(WORD_JOINER);
}

/** `$(name)` would render as an icon; a joiner after `$` keeps it literal. */
export function escapeIcons(text: string): string {
  return text.replaceAll('$(', `$${WORD_JOINER}(`);
}

/** What the input box should contain: `*` swapped for its look-alike. */
export function toInputValue(value: string): string {
  return value.replaceAll('*', STAR_LOOKALIKE);
}

/** The query to search for: the look-alike turned back into `*`. */
export function fromInputValue(value: string): string {
  return value.replaceAll(STAR_LOOKALIKE, '*');
}
