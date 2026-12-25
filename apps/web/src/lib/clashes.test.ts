import type { Occurrence } from '@tasks/core';
import { describe, expect, it } from 'vitest';
import { occurrence } from '../calendar/model/test-builders.ts';
import { clashSentence } from './clashes.ts';

const at = (title: string, start: string, end: string): Occurrence =>
  occurrence({
    title,
    date: '2027-01-07',
    start: `2027-01-07T${start}:00Z`,
    end: `2027-01-07T${end}:00Z`,
    tzid: 'Asia/Kolkata',
  });
const lab = at('Chem Lab', '11:30', '13:30');
const run = at('Run', '12:30', '13:00');

describe('clashSentence', () => {
  it('names both classes, their times, how often and from when', () => {
    expect(clashSentence({ occurrence: lab, other: run, count: 12 }, '2026-12-25')).toBe(
      'Chem Lab (5:00–7:00 PM) overlaps Run (6:00–6:30 PM), 12 times from Thu 7 Jan 2027',
    );
  });
  it('says "on" for a single time, and leaves out this year', () => {
    expect(clashSentence({ occurrence: lab, other: run, count: 1 }, '2027-01-02')).toMatch(
      /, on Thu 7 Jan$/,
    );
  });
});
