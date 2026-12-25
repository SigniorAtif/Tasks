import type { ScheduleGroup } from '@tasks/core';
import { describe, expect, it } from 'vitest';
import { hasProblems } from '../lib/form-problems.ts';
import {
  checkSwap,
  oldLastDay,
  previewSentence,
  runsAlongside,
  swapBody,
  swapValues,
} from './swap-form.ts';

const ID = '0199d8a2-0000-7000-8000-000000000001';
const sem3: ScheduleGroup = {
  id: '0199d8a2-0000-7000-8000-000000000002',
  name: 'Classes · Sem 3',
  colorToken: 'violet',
  untilDate: '2026-11-27',
  observesHolidays: true,
  attendance: true,
  attendanceThresholdPct: 75,
  attendanceTrackingFrom: null,
};
const open = { ...sem3, untilDate: null };

describe('the swap form', () => {
  it('suggests the next name, and the Monday after the group ends', () => {
    expect(swapValues(sem3, '2026-11-02')).toEqual({
      name: 'Classes · Sem 4',
      startsOn: '2026-11-30',
      endOld: false,
    });
  });

  it('suggests next Monday when the group has ended already, or never does', () => {
    expect(swapValues(sem3, '2026-12-25').startsOn).toBe('2026-12-28');
    expect(swapValues(open, '2026-12-28').startsOn).toBe('2027-01-04');
  });

  it('knows when both groups would run at once', () => {
    expect(runsAlongside(sem3, '2027-01-04')).toBe(false);
    expect(runsAlongside(sem3, '2026-11-27')).toBe(true);
    expect(runsAlongside(open, '2027-01-04')).toBe(true);
  });

  it('ends the old group the day before, only when ticked and needed', () => {
    const values = { name: 'Sem 4', startsOn: '2027-01-04', endOld: true };
    expect(oldLastDay(values, open)).toBe('2027-01-03');
    expect(swapBody(values, open, ID)).toEqual({
      id: ID,
      name: 'Sem 4',
      startsOn: '2027-01-04',
      lastDay: '2027-01-03',
    });
    expect(swapBody(values, sem3, ID)).not.toHaveProperty('lastDay');
    expect(swapBody({ ...values, endOld: false }, open, ID)).not.toHaveProperty('lastDay');
  });

  it('puts the last day back when an earlier try may have changed it', () => {
    const values = { name: 'Sem 4', startsOn: '2027-01-04', endOld: false };
    expect(swapBody(values, open, ID, true).lastDay).toBeNull();
    expect(swapBody({ ...values, endOld: true }, open, ID, true).lastDay).toBe('2027-01-03');
  });

  it('refuses a year that is still being typed', () => {
    const values = { name: 'Sem 4', startsOn: '0202-01-04', endOld: true };
    expect(Object.keys(checkSwap(swapBody(values, open, ID)).fields)).toEqual(['startsOn']);
  });

  it('says what is wrong on the field itself', () => {
    const values = { ...swapValues(open, '2026-12-25'), name: ' ', startsOn: '' };
    const found = checkSwap(swapBody(values, open, ID));
    expect(hasProblems(found)).toBe(true);
    expect(Object.keys(found.fields).sort()).toEqual(['name', 'startsOn']);
  });

  it('says what it makes', () => {
    const say = (classes: number, oneOffs: number) =>
      previewSentence({ classes, oneOffs, clashes: [] }, '2027-01-04', sem3);
    expect(say(6, 0)).toBe('Creates 6 classes from 4 Jan 2027.');
    expect(say(1, 2)).toBe(
      'Creates 1 class from 4 Jan 2027. 2 one-offs stay with Classes · Sem 3.',
    );
    expect(say(0, 0)).toBe('There are no classes to copy: the new group starts empty.');
  });
});
