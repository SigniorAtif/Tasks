import type { ScheduleGroup, Series } from '@tasks/core';
import { describe, expect, it } from 'vitest';
import {
  blankExtra,
  checkExtra,
  classChoices,
  extraBody,
  extraProblems,
  withClass,
} from './extra-form.ts';

const ID = '0199d8a2-0000-7000-8000-000000000001';
const PHYSICS = '0199d8a2-0000-7000-8000-000000000002';
const TODAY = '2026-11-02';

const group = (id: string, name: string, untilDate: string | null = null): ScheduleGroup => ({
  id,
  name,
  colorToken: 'blue',
  untilDate,
  observesHolidays: true,
  attendance: true,
  attendanceThresholdPct: 75,
  attendanceTrackingFrom: null,
});
const physics: Series = {
  id: PHYSICS,
  groupId: 'now',
  colorToken: null,
  title: 'Physics',
  subject: 'Physics',
  location: 'C-301',
  rule: { freq: 'weekly', interval: 1, byDay: ['MO'] },
  startDate: '2026-10-05',
  untilDate: null,
  startTime: '10:00',
  durationMin: 60,
  tzid: 'Asia/Kolkata',
  previousSeriesId: null,
};

describe('the classes to pick from', () => {
  it('go by group, then no group, then archived groups, and a split class is one', () => {
    const later = { ...physics, id: 'p2', previousSeriesId: PHYSICS };
    const run = { ...physics, id: 'r', groupId: null, title: 'Run' };
    const old = { ...physics, id: 'o', groupId: 'then', title: 'Chem Lab' };
    const groups = [
      group('then', 'Sem 2', '2026-05-01'),
      group('now', 'Sem 3'),
      group('e', 'Empty'),
    ];
    const choices = classChoices(groups, [physics, later, run, old], TODAY);
    expect(choices.map((c) => [c.label, ...c.series.map((s) => s.id)])).toEqual([
      ['Sem 3', 'p2'],
      ['No group', 'r'],
      ['Sem 2 (archived)', 'o'],
    ]);
  });
});

describe('an extra class', () => {
  const picked = withClass({ ...blankExtra(TODAY), date: '2026-11-07' }, physics);

  it("starts from the class's own time, length and room, and keeps the date", () => {
    expect(extraBody(picked, ID, physics)).toEqual({
      id: ID,
      seriesId: PHYSICS,
      date: '2026-11-07',
      startTime: '10:00',
      durationMin: 60,
      location: null,
    });
    expect(checkExtra(extraBody(picked, ID, physics)).fields).toEqual({});
  });

  it('can have another room, or none', () => {
    const room = (location: string) => extraBody({ ...picked, location }, ID, physics).location;
    expect(room(' Lab 2 ')).toBe('Lab 2');
    expect(room('')).toBe('');
  });

  it('asks for a class first, and puts a refusal on its field', () => {
    expect(checkExtra(extraBody(blankExtra(TODAY), ID, undefined)).fields).toEqual({
      seriesId: 'Pick a class',
    });
    const message = "must be on or before the group's last day";
    expect(extraProblems([{ path: 'date', message }]).fields).toEqual({ date: `Date ${message}` });
  });
});
