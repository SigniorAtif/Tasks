// The note box: what's too long to save, and the links in a note.

import { countWords, MAX_NOTE_CHARS, MAX_NOTE_WORDS } from '@tasks/core';

const count = (n: number) => n.toLocaleString('en');

/** Why this text can't be saved, or `null` when it can. */
export function tooLong(text: string): string | null {
  const words = countWords(text);
  if (words > MAX_NOTE_WORDS) {
    return `${count(words)} words. A note holds ${count(MAX_NOTE_WORDS)}, so it isn't saved until it's shorter.`;
  }
  if (text.length > MAX_NOTE_CHARS) {
    return `${count(text.length)} characters. A note holds ${count(MAX_NOTE_CHARS)}, so it isn't saved until it's shorter.`;
  }
  return null;
}

/** The `http` and `https` addresses in a note, each once, in order. Nothing else is a link. */
export function linksIn(note: string): string[] {
  const found = note.match(/\bhttps?:\/\/[^\s<>"']+/gi) ?? [];
  const links = found
    // The full stop or bracket after an address belongs to the sentence.
    .map((link) => link.replace(/[.,;:!?)\]}]+$/, ''))
    .filter((link) => URL.canParse(link));
  return [...new Set(links)];
}
