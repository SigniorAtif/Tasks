import type { DayException } from '@tasks/core';
import { describe, expect, it } from 'vitest';
import { occurrence } from '../calendar/model/test-builders.ts';
import {
  batchesOf,
  batchSummary,
  blankDaysOff,
  checkDaysOff,
  dayNotes,
  daysOffBody,
  effectSentence,
  staysSentence,
  withFirstDayOff,
} from './days-off.ts';

const ID = '0199d8a2-0000-7000-8000-000000000001';
const off = (
  day: string,
  batchId: string,
  label = 'Diwali',
  effect: DayException['effect'] = 'not_held',
): DayException => ({ id: `${batchId}-${day}`, day, batchId, label, effect });

describe('the days off form', () => {
  const blank = blankDaysOff('2026-11-02');

  it('moves the last day along with the first, until it is later', () => {
    const one = withFirstDayOff(blank, '2026-11-07');
    expect(one.to).toBe('2026-11-07');
    const range = { ...one, to: '2026-11-09' };
    expect(withFirstDayOff(range, '2026-11-08').to).toBe('2026-11-09');
    expect(withFirstDayOff(range, '2026-11-12').to).toBe('2026-11-12');
    expect(withFirstDayOff(range, '0202-11-08').to).toBe('2026-11-09');
  });

  it('names an unnamed one after its kind', () => {
    expect(daysOffBody(blank, ID).label).toBe('Holiday');
    expect(daysOffBody({ ...blank, effect: 'skipped', label: ' Trip ' }, ID).label).toBe('Trip');
  });

  it('puts a last day before the first on the last day', () => {
    const body = daysOffBody({ ...blank, to: '2026-11-01' }, ID);
    expect(checkDaysOff(body).fields).toEqual({
      to: 'Last day must be on or after the first day',
    });
  });

  it('says what it does', () => {
    expect(effectSentence({ cancels: 1 })).toBe('Cancels 1 class.');
    expect(effectSentence({ cancels: 0 })).toMatch(/no classes/);
    const lab = occurrence({ title: 'Chem Lab', date: '2026-11-07' });
    expect(staysSentence({ ...lab, extra: true })).toBe('Chem Lab, Sat 7 Nov: an extra class');
    expect(staysSentence({ ...lab, moved: true })).toMatch(/moved here$/);
    expect(staysSentence(lab)).toMatch(/restored by you$/);
  });
});

describe('the list', () => {
  it('splits what is over from what is not, by batch', () => {
    const { coming, past } = batchesOf(
      [
        off('2026-09-01', 'a'),
        off('2026-10-02', 'b'),
        off('2026-11-07', 'c'),
        off('2026-11-09', 'c'),
      ],
      '2026-11-08',
    );
    expect(coming.map((b) => b.batchId)).toEqual(['c']);
    expect(past.map((b) => b.batchId)).toEqual(['b', 'a']);
    expect(coming.map(batchSummary)).toEqual(['Holiday · 7 Nov 2026 – 9 Nov 2026 · 2 days']);
    expect(past.map(batchSummary)[0]).toBe('Holiday · 2 Oct 2026');
  });
});

describe('dayNotes', () => {
  it('joins the labels of a day, each once, the holiday first', () => {
    const notes = dayNotes([
      off('2026-11-07', 'a', 'Trip home', 'skipped'),
      off('2026-11-07', 'b'),
      off('2026-11-07', 'c'),
      off('2026-11-08', 'a', 'Trip home', 'skipped'),
    ]);
    expect(notes).toEqual({ '2026-11-07': 'Diwali, Trip home', '2026-11-08': 'Trip home' });
  });
});
