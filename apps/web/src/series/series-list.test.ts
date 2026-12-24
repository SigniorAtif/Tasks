import type { Series } from '@tasks/core';
import { describe, expect, it } from 'vitest';
import {
  classesIn,
  earlierTiming,
  repeatLabel,
  seriesSections,
  seriesSummary,
} from './series-list.ts';

const TODAY = '2026-10-13';

// Made up: a pottery class on Mondays and Wednesdays, already running.
const pottery: Series = {
  id: 'pottery',
  groupId: null,
  colorToken: 'pink',
  title: 'Pottery',
  subject: 'Pottery',
  location: 'Studio 4',
  rule: { freq: 'weekly', interval: 1, byDay: ['MO', 'WE'] },
  startDate: '2026-09-07',
  untilDate: null,
  startTime: '18:30',
  durationMin: 90,
  tzid: 'Asia/Kolkata',
  previousSeriesId: null,
};

describe('repeatLabel', () => {
  it('names the days, every day, the weeks between, or the one day', () => {
    const label = (rule: Series['rule']) => repeatLabel(rule, '2026-10-20');
    expect(label({ freq: 'weekly', interval: 1, byDay: ['WE', 'MO'] })).toBe('Mon, Wed');
    expect(label({ freq: 'weekly', interval: 2, byDay: ['TH'] })).toBe('Thu, every 2 weeks');
    expect(
      label({ freq: 'weekly', interval: 1, byDay: ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] }),
    ).toBe('Every day');
    expect(label({ freq: 'daily', interval: 1 })).toBe('Every day');
    expect(label({ freq: 'daily', interval: 3 })).toBe('Every 3 days');
    expect(label({ freq: 'once' })).toMatch(/20 Oct.* 2026$/);
  });
});

describe('seriesSummary', () => {
  it('says when and where, on a 12-hour clock', () => {
    expect(seriesSummary(pottery, TODAY)).toBe('Mon, Wed · 6:30 PM · Studio 4');
    expect(seriesSummary({ ...pottery, startTime: '00:05', location: null }, TODAY)).toBe(
      'Mon, Wed · 12:05 AM',
    );
  });

  it('adds a first day still to come and a last day, and says when it has passed', () => {
    expect(seriesSummary({ ...pottery, startDate: '2026-11-02' }, TODAY)).toMatch(
      / · From 2 Nov 2026$/,
    );
    expect(seriesSummary({ ...pottery, untilDate: TODAY }, TODAY)).toMatch(
      / · Last day 13 Oct 2026$/,
    );
    expect(seriesSummary({ ...pottery, untilDate: '2026-10-12' }, TODAY)).toMatch(
      / · Ended 12 Oct 2026$/,
    );
  });
});

describe('a class whose timing changed', () => {
  const before = { ...pottery, untilDate: '2026-10-11' };
  const now: Series = {
    ...pottery,
    id: 'pottery-2',
    startDate: '2026-10-13',
    rule: { freq: 'weekly', interval: 1, byDay: ['TU'] },
    previousSeriesId: 'pottery',
  };

  it('is one row, with the timing it has now', () => {
    const chess = { ...pottery, id: 'chess', groupId: 'club' };
    expect(classesIn([before, now, chess], null)).toEqual([now]);
    expect(classesIn([before, now, chess], 'club')).toEqual([chess]);
  });

  it('says what it was before', () => {
    expect(earlierTiming(before)).toBe('Mon, Wed · 6:30 PM, until 11 Oct 2026');
  });
});

describe('seriesSections', () => {
  const ended = { ...pottery, id: 'ended', untilDate: '2026-10-12' };

  it("splits on each class's own last day, keeping the order", () => {
    expect(seriesSections([ended, pottery], TODAY)).toEqual({ running: [pottery], ended: [ended] });
  });

  it('counts every class as ended once its group is', () => {
    const { running } = seriesSections([ended, pottery], TODAY, { untilDate: '2026-10-01' });
    expect(running).toEqual([]);
  });
});
