import { describe, expect, it } from 'vitest';
import { countWords, MAX_NOTE_CHARS, MAX_NOTE_WORDS, notePreview } from './note.ts';
import { updateOccurrenceSchema } from './schemas.ts';

describe('countWords', () => {
  it('counts what stands between spaces and line breaks', () => {
    expect(countWords('')).toBe(0);
    expect(countWords(' \n ')).toBe(0);
    expect(countWords("Bring the  lab\nmanual, don't forget")).toBe(6);
  });
});

describe('notePreview', () => {
  it('is the note on one line, and null for none', () => {
    expect(notePreview('Bring the\n\nlab manual ')).toBe('Bring the lab manual');
    expect(notePreview(null)).toBeNull();
    expect(notePreview(' \n')).toBeNull();
  });

  it('is cut at 100 characters, never through an emoji', () => {
    expect(notePreview('a'.repeat(100))).toBe('a'.repeat(100));
    expect(notePreview('a'.repeat(101))).toBe(`${'a'.repeat(100)}…`);
    expect(notePreview(`${'a'.repeat(99)}📚 and more`)).toBe(`${'a'.repeat(99)}📚…`);
  });
});

describe('a note in a request', () => {
  const parse = (note: unknown) => updateOccurrenceSchema.safeParse({ note });

  it('keeps its text as typed, and an emptied one is no note', () => {
    expect(parse(' Bring\n the manual').data).toEqual({ note: ' Bring\n the manual' });
    expect(parse(' \n').data).toEqual({ note: null });
    expect(parse(null).data).toEqual({ note: null });
  });

  it('has at most 3,000 words, and no endless one', () => {
    expect(parse('word '.repeat(MAX_NOTE_WORDS)).success).toBe(true);
    expect(parse('word '.repeat(MAX_NOTE_WORDS + 1)).error?.issues[0]?.message).toBe(
      'must be 3,000 words or fewer',
    );
    expect(parse('a'.repeat(MAX_NOTE_CHARS + 1)).success).toBe(false);
  });

  it('comes alone', () => {
    const both = { note: 'x', status: null, cancelReason: null };
    expect(updateOccurrenceSchema.safeParse(both).success).toBe(false);
    expect(updateOccurrenceSchema.safeParse({ note: 'x', move: null }).success).toBe(false);
  });
});
