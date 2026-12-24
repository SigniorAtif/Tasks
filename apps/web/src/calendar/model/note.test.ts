import { describe, expect, it } from 'vitest';
import { linksIn, noteToSave, tooLong, withLateNote } from './note.ts';

describe('linksIn', () => {
  it('finds web addresses, without the punctuation after them', () => {
    const note =
      'Slides: https://example.com/week-3. (Also http://example.org/a?b=1), and\nhttps://example.com/week-3';
    expect(linksIn(note)).toEqual(['https://example.com/week-3', 'http://example.org/a?b=1']);
  });

  it('keeps a bracket that is part of the address', () => {
    expect(linksIn('(see https://example.org/Stack_(data)).')).toEqual([
      'https://example.org/Stack_(data)',
    ]);
  });

  it('links nothing else: no script, no bare domain, no broken address', () => {
    expect(linksIn('javascript:alert(1) data:text/html,x example.com https:// ftp://a.b')).toEqual(
      [],
    );
  });
});

describe('noteToSave', () => {
  const save = (note: string | null) => ({ do: 'save', note });

  it('saves what changed, and nothing else', () => {
    expect(noteToSave('Bring the manual', '')).toEqual(save('Bring the manual'));
    expect(noteToSave('Bring', 'Bring')).toEqual({ do: 'nothing' });
    expect(noteToSave('', 'Bring')).toEqual(save(null));
    expect(noteToSave(' \n', 'Bring')).toEqual(save(null));
    expect(noteToSave(' ', '')).toEqual({ do: 'nothing' });
  });

  it('keeps what is too long, and says how long it is', () => {
    expect(noteToSave('word '.repeat(3000), '').do).toBe('save');
    expect(noteToSave('word '.repeat(3001), '')).toEqual({ do: 'keep' });
    expect(tooLong('word '.repeat(3001))).toEqual({
      limit: 'Too long to save. A note holds 3,000 words.',
      now: '3,001 words now.',
    });
    expect(tooLong('a'.repeat(30_001))?.now).toBe('30,001 characters now.');
  });
});

describe('withLateNote', () => {
  it("keeps another device's note and what was typed", () => {
    expect(withLateNote('Quiz today', 'Bring the manual', new Set(['']))).toBe(
      'Bring the manual\n\nQuiz today',
    );
  });

  it('changes nothing for a note this box already knew', () => {
    const known = new Set(['Bring', 'Bring the']);
    expect(withLateNote('Bring the manual', 'Bring the', known)).toBe('Bring the manual');
    expect(withLateNote('Bring the manual', '', known)).toBe('Bring the manual');
    // Emptied on purpose, then the old text arrives once more.
    expect(withLateNote('', 'Bring', known)).toBe('');
  });
});
