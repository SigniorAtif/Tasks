import { QueryClient, skipToken } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  hasWaitingChange,
  hiddenChangesWarning,
  impactQuery,
  newLastDay,
  seriesChangeWarnings,
} from './impact.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('newLastDay', () => {
  it('is the typed day, unless it is the saved one or none', () => {
    expect(newLastDay('2026-11-27', '')).toBe('2026-11-27');
    expect(newLastDay('2026-11-27', '2026-12-04')).toBe('2026-11-27');
    expect(newLastDay('2026-11-27', '2026-11-27')).toBeUndefined();
    expect(newLastDay('', '2026-11-27')).toBeUndefined();
    expect(newLastDay(null, null)).toBeUndefined();
  });
});

describe('hasWaitingChange', () => {
  const queued = [{ seriesId: 'physics' }];

  it('finds a change to one of the classes, whichever piece it names', () => {
    expect(hasWaitingChange(queued, ['old-physics', 'physics'])).toBe(true);
    expect(hasWaitingChange(queued, ['run'])).toBe(false);
    expect(hasWaitingChange([], undefined)).toBe(false);
  });

  it('is careful while the classes are unknown', () => {
    expect(hasWaitingChange(queued, undefined)).toBe(true);
  });
});

describe('hiddenChangesWarning', () => {
  it('says how many changes a last day hides, and that a later date brings them back', () => {
    expect(hiddenChangesWarning(3, '2026-11-27')).toBe(
      '3 changes after 27 Nov 2026 will stop showing. A later date brings them back.',
    );
    expect(hiddenChangesWarning(1, '2026-11-27')).toBe(
      '1 change after 27 Nov 2026 will stop showing. A later date brings it back.',
    );
  });

  it('says nothing when the last day hides nothing', () => {
    expect(hiddenChangesWarning(0, '2026-11-27')).toBeUndefined();
  });
});

describe('seriesChangeWarnings', () => {
  it('words each warning for what was asked, by what it hides', () => {
    const impact = {
      changesAfter: 2,
      changesBefore: 1,
      changesOffTiming: 3,
      changesAfterGroup: 0,
      hasHistory: true,
    };
    expect(
      seriesChangeWarnings(impact, {
        firstDay: '2026-10-01',
        lastDay: '2026-11-20',
        byDay: ['TU', 'TH'],
        interval: 1,
      }),
    ).toEqual({
      firstDay: '1 change before 1 Oct 2026 will stop showing. An earlier date brings it back.',
      lastDay: '2 changes after 20 Nov 2026 will stop showing. A later date brings them back.',
      timing:
        "3 changes on days the new timing doesn't produce will stop showing. The old timing brings them back.",
    });
  });

  it('says nothing about what hides nothing, or what was not asked', () => {
    const impact = {
      changesAfter: 3,
      changesBefore: 0,
      changesOffTiming: 0,
      changesAfterGroup: 0,
      hasHistory: true,
    };
    expect(seriesChangeWarnings(impact, { firstDay: '2026-10-01' })).toEqual({});
  });

  it('warns under First day when a new first day alone moves the class off a change', () => {
    // Every 2 weeks counts from the first day's week: a week later, the class meets the other weeks.
    const impact = {
      changesAfter: 0,
      changesBefore: 1,
      changesOffTiming: 2,
      changesAfterGroup: 0,
      hasHistory: true,
    };
    expect(seriesChangeWarnings(impact, { firstDay: '2026-07-20' })).toEqual({
      firstDay:
        '1 change before 20 Jul 2026 will stop showing. An earlier date brings it back. ' +
        '2 changes in weeks the class no longer meets will stop showing. The old first day brings them back.',
    });
  });
});

describe('seriesChangeWarnings, for a new group and a one-off', () => {
  const impact = {
    changesAfter: 2,
    changesBefore: 1,
    changesOffTiming: 0,
    changesAfterGroup: 1,
    hasHistory: true,
  };

  it('warns under Group about what comes after its last day', () => {
    expect(seriesChangeWarnings(impact, { groupId: 'g' })).toEqual({
      group:
        "1 change after this group's last day will stop showing. The old group brings it back.",
    });
  });

  it('puts everything a one-off hides in one sentence: no later date brings it back', () => {
    const ask = { firstDay: '2026-10-20', lastDay: '2026-10-20' };
    expect(seriesChangeWarnings(impact, ask, true)).toEqual({
      firstDay: '3 changes on other days will stop showing. Undoing this edit brings them back.',
    });
  });
});

describe('impactQuery', () => {
  it("asks the server what a last day would hide in that group's or series' classes", async () => {
    const fetchMock = vi.fn(async () => Response.json({ changesAfter: 2 }));
    vi.stubGlobal('fetch', fetchMock);

    const impact = await new QueryClient().fetchQuery(
      impactQuery('/api/v1/groups/g', { lastDay: '2026-11-27' }),
    );

    expect(impact).toEqual({ changesAfter: 2 });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/groups/g/impact?lastDay=2026-11-27',
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );
  });

  it("asks about a series' new first day and timing in the same request", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ changesAfter: 0, changesBefore: 1, changesOffTiming: 0 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await new QueryClient().fetchQuery(
      impactQuery('/api/v1/series/s', { firstDay: '2026-10-01', byDay: ['TU', 'TH'], interval: 1 }),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/series/s/impact?firstDay=2026-10-01&byDay=TU%2CTH&interval=1',
      expect.anything(),
    );
  });

  it('asks nothing while a year is still being typed', () => {
    // Typing 2026 into a date box sets 0002-11-20, then 0020-…, then 0202-… first.
    for (const lastDay of ['0002-11-20', '0020-11-20', '0202-11-20']) {
      expect(impactQuery('/api/v1/groups/g', { lastDay }).queryFn, lastDay).toBe(skipToken);
    }
    expect(impactQuery('/api/v1/series/s', { firstDay: '0202-10-01' }).queryFn).toBe(skipToken);
    expect(impactQuery('/api/v1/groups/g', { lastDay: '2026-11-20' }).queryFn).not.toBe(skipToken);
  });
});
