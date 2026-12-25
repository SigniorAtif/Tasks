// The note box: what's too long to save, and the links in a note.

import { countWords, MAX_NOTE_CHARS, MAX_NOTE_WORDS } from '@tasks/core';

const count = (n: number) => n.toLocaleString('en');

/** The limit this text is over, and how long it is now. `null` when it can be saved. */
export function tooLong(text: string): { limit: string; now: string } | null {
  const over = (n: number, max: number, unit: string) => ({
    limit: `Too long to save. A note holds ${count(max)} ${unit}.`,
    now: `${count(n)} ${unit} now.`,
  });
  const words = countWords(text);
  if (words > MAX_NOTE_WORDS) return over(words, MAX_NOTE_WORDS, 'words');
  if (text.length > MAX_NOTE_CHARS) return over(text.length, MAX_NOTE_CHARS, 'characters');
  return null;
}

/** A note as the box holds it: `''` for none. */
export const boxText = (note: string | null): string =>
  note === null || note.trim() === '' ? '' : note;

/**
 * What to do with the text in the box: nothing, since that's what's stored or was sent
 * last; keep it here, since it's too long; or save it (`null` removes the note).
 */
export function noteToSave(
  text: string,
  stored: string,
): { do: 'nothing' } | { do: 'keep' } | { do: 'save'; note: string | null } {
  if (boxText(text) === stored) return { do: 'nothing' };
  if (tooLong(text) !== null) return { do: 'keep' };
  return { do: 'save', note: boxText(text) || null };
}

/**
 * The box after the server's note arrives while something was typed. `known` holds the
 * texts the typing began from or that were sent from here. Any other text was written on
 * another device: both are kept, theirs first, since either could be the one that matters.
 */
export const withLateNote = (typed: string, late: string, known: ReadonlySet<string>): string =>
  late === '' || known.has(late) ? typed : [late, typed].filter((t) => t !== '').join('\n\n');

/** The `http` and `https` addresses in a note, each once, in order. Nothing else is a link. */
export function linksIn(note: string): string[] {
  const found = note.match(/\bhttps?:\/\/[^\s<>"']+/gi) ?? [];
  const links = found.map(withoutSentenceEnd).filter((link) => URL.canParse(link));
  return [...new Set(links)];
}

/** Drops the full stop or bracket after an address, but not the bracket of `/Stack_(data)`. */
function withoutSentenceEnd(link: string): string {
  const last = link.at(-1) ?? '';
  const opening = { ')': '(', ']': '[', '}': '{' }[last];
  const belongs = opening
    ? link.split(opening).length >= link.split(last).length
    : !'.,;:!?'.includes(last);
  return belongs ? link : withoutSentenceEnd(link.slice(0, -1));
}
