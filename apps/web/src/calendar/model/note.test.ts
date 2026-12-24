import { describe, expect, it } from 'vitest';
import { linksIn, tooLong } from './note.ts';

describe('linksIn', () => {
  it('finds web addresses, without the punctuation after them', () => {
    const note =
      'Slides: https://example.com/week-3. (Also http://example.org/a?b=1), and\nhttps://example.com/week-3';
    expect(linksIn(note)).toEqual(['https://example.com/week-3', 'http://example.org/a?b=1']);
  });

  it('links nothing else: no script, no bare domain, no broken address', () => {
    expect(linksIn('javascript:alert(1) data:text/html,x example.com https:// ftp://a.b')).toEqual(
      [],
    );
  });
});

describe('tooLong', () => {
  it('says how long it is and what fits', () => {
    expect(tooLong('word '.repeat(3000))).toBeNull();
    expect(tooLong('word '.repeat(3001))).toBe(
      "3,001 words. A note holds 3,000, so it isn't saved until it's shorter.",
    );
    expect(tooLong('a'.repeat(30_001))).toMatch(/^30,001 characters\./);
  });
});
