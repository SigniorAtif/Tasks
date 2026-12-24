import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SPAN, world } from '../test/arbitraries.ts';
import { cancel, group, series } from '../test/builders.ts';
import type { Occurrence, OccurrenceOverride, Series } from '../types.ts';
import { clashWindow, findClashes } from './clash.ts';
import { expand } from './expand.ts';

// Chem Lab on Thursdays 17:00–19:00, over a run at 18:00 every day.
const lab = series({
  id: 'lab',
  title: 'Chem Lab',
  rule: { freq: 'weekly', interval: 1, byDay: ['TH'] },
  startTime: '17:00',
  durationMin: 120,
});
const run = series({
  id: 'run',
  title: 'Run',
  groupId: null,
  colorToken: 'teal',
  rule: { freq: 'daily', interval: 1 },
  startTime: '18:00',
  durationMin: 30,
});
const october = { from: '2026-10-05', to: '2026-10-25' };

function clashes(all: Series[], asked: string[], overrides: OccurrenceOverride[] = []) {
  const occurrences = expand({
    groups: [group()],
    series: all,
    overrides,
    dayExceptions: [],
    window: october,
  });
  return findClashes(occurrences, new Set(asked), all);
}

describe('findClashes', () => {
  it('says which two classes overlap, how often, and when first', () => {
    const [clash, ...rest] = clashes([lab, run], ['lab']);
    expect(rest).toEqual([]);
    expect(clash).toMatchObject({
      occurrence: { title: 'Chem Lab', date: '2026-10-08' },
      other: { title: 'Run', date: '2026-10-08' },
      count: 3,
    });
  });

  it('puts the class asked about first, whichever starts earlier', () => {
    expect(clashes([lab, run], ['run'])[0]?.occurrence.title).toBe('Run');
  });

  it('leaves out clashes between classes nobody asked about', () => {
    const yoga = series({ ...run, id: 'yoga', startTime: '07:00' });
    expect(clashes([lab, run, yoga], ['yoga'])).toEqual([]);
  });

  it('counts a clash between two classes that were both asked about once', () => {
    expect(clashes([lab, run], ['lab', 'run'])).toHaveLength(1);
  });

  it('does not count back to back, or a cancelled one', () => {
    const after = series({ ...run, startTime: '19:00' });
    expect(clashes([lab, after], ['lab'])).toEqual([]);
    expect(clashes([lab, run], ['lab'], [cancel('lab', '2026-10-08')])[0]).toMatchObject({
      other: { date: '2026-10-15' },
      count: 2,
    });
  });

  it('never sets a class against its own earlier piece', () => {
    const night = series({
      ...run,
      id: 'n1',
      startTime: '23:00',
      durationMin: 240,
      untilDate: '2026-10-07',
    });
    const later = series({
      ...night,
      id: 'n2',
      startTime: '01:00',
      startDate: '2026-10-08',
      untilDate: null,
      previousSeriesId: 'n1',
    });
    expect(clashes([night, later], ['n2'])).toEqual([]);
    expect(clashes([night, { ...later, previousSeriesId: null }], ['n2'])).toHaveLength(1);
  });

  it('with `since`, finds what runs into that day, and nothing before it', () => {
    const late = series({ ...run, id: 'late', startTime: '23:00', durationMin: 120 });
    const once = { rule: { freq: 'once' as const }, durationMin: 30 };
    const day = '2026-10-08';
    const early = series({
      ...run,
      ...once,
      id: 'early',
      startDate: day,
      untilDate: day,
      startTime: '00:30',
    });
    const occurrences = expand({
      groups: [group()],
      series: [late, early],
      overrides: [],
      dayExceptions: [],
      window: { from: '2026-10-07', to: day },
    });
    const since = (from: string) =>
      findClashes(occurrences, new Set(['early']), [late, early], from).length;
    expect(since(day)).toBe(1);
    expect(since('2026-10-09')).toBe(0);
  });

  it('finds what comparing every pair finds', () => {
    fc.assert(
      fc.property(world, (w) => {
        const occurrences = expand({ ...w, window: SPAN });
        const asked = new Set(['s0', w.series[0]?.id ?? '']);
        const on = occurrences.filter((o) => o.status === 'scheduled');
        const overlap = (a: Occurrence, b: Occurrence) =>
          a.start < b.end && b.start < a.end && a.start !== a.end && b.start !== b.end;
        let slow = 0;
        for (const [i, a] of on.entries()) {
          for (const b of on.slice(i + 1)) {
            if (a.seriesId === b.seriesId) continue;
            if (!asked.has(a.seriesId) && !asked.has(b.seriesId)) continue;
            if (overlap(a, b)) slow += 1;
          }
        }
        const fast = findClashes(occurrences, asked, w.series);
        expect(fast.reduce((sum, clash) => sum + clash.count, 0)).toBe(slow);
      }),
      { numRuns: 200 },
    );
  });
});

describe('clashWindow', () => {
  it('is 16 weeks from the first day, or from today for a class already running', () => {
    expect(clashWindow('2027-01-04', '2026-12-01')).toEqual({
      from: '2027-01-04',
      to: '2027-04-25',
    });
    expect(clashWindow('2026-07-13', '2026-12-01').from).toBe('2026-12-01');
  });
});
