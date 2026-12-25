import type { Profile, Task } from '@tasks/core';
import { describe, expect, it } from 'vitest';
import { taskSections, taskSummary } from './task-list.ts';

const profile: Profile = { tzid: 'Asia/Kolkata', dayBoundary: '00:00' };
const NOW = Date.parse('2026-10-12T10:00:00+05:30');

let ref = 0;
const task = (title: string, closedAt: string | null = null): Task => {
  ref += 1;
  return {
    id: `id-${ref}`,
    ref,
    projectId: null,
    notes: null,
    dueDate: null,
    estimateMinutes: null,
    checklist: [],
    title,
    status: closedAt ? 'done' : 'open',
    closedAt,
  };
};
const titles = (tasks: readonly Task[]) => tasks.map((t) => t.title);

describe('taskSections', () => {
  it('keeps what was closed today in its place, and folds away the days before', () => {
    const { shown, folded } = taskSections(
      [
        task('Oil the bike', '2026-10-11T18:29:00Z'), // 23:59 yesterday in Kolkata
        task('Buy a notebook', '2026-10-11T18:30:00Z'), // midnight: today
        task('Call the dentist'),
        task('Return the book', '2026-10-09T06:00:00Z'),
      ],
      profile,
      NOW,
    );
    expect(titles(shown)).toEqual(['Buy a notebook', 'Call the dentist']);
    expect(titles(folded)).toEqual(['Oil the bike', 'Return the book']);
  });

  it('goes by the day boundary: at 1 am, last evening is still today', () => {
    const late = { ...profile, dayBoundary: '04:00' };
    const { shown } = taskSections(
      [task('Buy a notebook', '2026-10-11T21:00:00+05:30')],
      late,
      Date.parse('2026-10-12T01:00:00+05:30'),
    );
    expect(titles(shown)).toEqual(['Buy a notebook']);
  });

  it('still works in a browser that does not know the zone', () => {
    const { shown } = taskSections(
      [task('Buy a notebook')],
      { ...profile, tzid: 'Moon/Base' },
      NOW,
    );
    expect(titles(shown)).toEqual(['Buy a notebook']);
  });
});

describe('taskSummary', () => {
  const base = task('Buy a notebook');
  it('says when it is due and how long it takes, and nothing when there is nothing', () => {
    expect(taskSummary(base)).toBe('');
    expect(taskSummary({ ...base, dueDate: '2027-01-08', estimateMinutes: 90 })).toBe(
      'Due Fri 8 Jan · 1h30m',
    );
    const checklist = [{ id: 'a', text: 'Squared or lined', done: true }];
    expect(taskSummary({ ...base, status: 'dropped', checklist })).toBe('Dropped · 1 of 1 ticked');
  });
});
