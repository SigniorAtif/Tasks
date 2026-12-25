// A note on one class: free text, up to 3,000 words.

/** The most words a note can have (ADR v0.3b). */
export const MAX_NOTE_WORDS = 3000;

/** And the most characters, so one endless "word" can't fill the database. */
export const MAX_NOTE_CHARS = 30_000;

/** How much of a note the calendar carries. */
const PREVIEW_CHARS = 100;

/** Words as a person counts them: whatever stands between spaces and line breaks. */
export const countWords = (text: string): number => text.match(/\S+/g)?.length ?? 0;

/**
 * A note's first words on one line, for the calendar: the whole text would be megabytes
 * over a semester. `null` for no note.
 */
export function notePreview(note: string | null | undefined): string | null {
  const line = (note ?? '').trim().replace(/\s+/g, ' ');
  if (line === '') return null;
  // By code point, so an emoji is never cut in half.
  const chars = [...line];
  return chars.length <= PREVIEW_CHARS ? line : `${chars.slice(0, PREVIEW_CHARS).join('')}…`;
}
