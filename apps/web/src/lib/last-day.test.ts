import { describe, expect, it } from 'vitest';
import { newLastDay } from './last-day.ts';

describe('newLastDay', () => {
  it('is the typed day, unless it is the saved one or none', () => {
    expect(newLastDay('2026-11-27', '')).toBe('2026-11-27');
    expect(newLastDay('2026-11-27', '2026-12-04')).toBe('2026-11-27');
    expect(newLastDay('2026-11-27', '2026-11-27')).toBeUndefined();
    expect(newLastDay('', '2026-11-27')).toBeUndefined();
    expect(newLastDay(null, null)).toBeUndefined();
  });
});
