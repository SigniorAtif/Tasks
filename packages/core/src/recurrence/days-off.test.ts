import { describe, expect, it } from 'vitest';
import { cancel, dayOff, extra, group, modified, move, series } from '../test/builders.ts';
import type { OccurrenceOverride } from '../types.ts';
import { daysOf, daysOffEffect } from './days-off.ts';

const WEEK = { from: '2026-10-05', to: '2026-10-11' };

describe('daysOf', () => {
  it('lists every day, both ends included, across a month end', () => {
    expect(daysOf({ from: '2026-10-30', to: '2026-11-02' })).toEqual([
      '2026-10-30',
      '2026-10-31',
      '2026-11-01',
      '2026-11-02',
    ]);
    expect(daysOf({ from: '2026-10-05', to: '2026-10-05' })).toEqual(['2026-10-05']);
  });
});

describe('daysOffEffect', () => {
  // Physics every day in a group that observes holidays; a run every day in no group.
  const everyDay = { freq: 'daily' as const, interval: 1 };
  const classes = group({ id: 'g', observesHolidays: true });
  const physics = series({ id: 'physics', groupId: 'g', rule: everyDay, startDate: WEEK.from });
  const run = series({
    id: 'run',
    groupId: null,
    colorToken: 'teal',
    rule: everyDay,
    startDate: WEEK.from,
  });
  const weigh = (effect: 'not_held' | 'skipped', overrides: OccurrenceOverride[] = []) =>
    daysOffEffect(
      { groups: [classes], series: [physics, run], overrides, dayExceptions: [] },
      daysOf(WEEK).map((day) => dayOff(day, effect)),
      WEEK,
    );

  it('counts only what each kind reaches', () => {
    expect(weigh('not_held')).toEqual({ cancels: 7, stays: [] });
    expect(weigh('skipped')).toEqual({ cancels: 14, stays: [] });
  });

  it("doesn't count what was cancelled already", () => {
    expect(weigh('not_held', [cancel('physics', '2026-10-06', 'skipped')]).cancels).toBe(6);
  });

  it('names what was put there by hand, and stays', () => {
    const { cancels, stays } = weigh('not_held', [
      move('physics', '2026-10-05', null, '16:00'),
      modified('physics', '2026-10-06', { status: 'scheduled' }),
      extra('x1', 'physics', '2026-10-07', '18:00'),
      extra('x2', 'run', '2026-10-08', '18:00'),
    ]);
    // The extra run stays too, but a holiday never reached it.
    expect(stays.map((o) => [o.date, o.moved, o.extra])).toEqual([
      ['2026-10-05', true, false],
      ['2026-10-06', false, false],
      ['2026-10-07', false, true],
    ]);
    expect(cancels).toBe(5);
  });
});
