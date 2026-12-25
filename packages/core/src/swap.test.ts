import { describe, expect, it } from 'vitest';
import { copiedSeries, nextGroupName, seriesToCopy } from './swap.ts';
import { series } from './test/builders.ts';

describe('nextGroupName', () => {
  it('counts the last number up', () => {
    expect(nextGroupName('Classes · Sem 3')).toBe('Classes · Sem 4');
    expect(nextGroupName('Sem 9 (sample)')).toBe('Sem 10 (sample)');
    expect(nextGroupName('2026 · Sem 3')).toBe('2026 · Sem 4');
    expect(nextGroupName('Term 09')).toBe('Term 10');
    expect(nextGroupName('Term 01')).toBe('Term 02');
  });

  it('starts counting when there is no number', () => {
    expect(nextGroupName('Classes')).toBe('Classes 2');
  });
});

describe('what a swap copies', () => {
  it('each class once, as it is now, and no one-offs', () => {
    const before = series({ id: 'p1', untilDate: '2026-11-03' });
    const now = series({ id: 'p2', previousSeriesId: 'p1', startDate: '2026-11-04' });
    const exam = series({ id: 'exam', rule: { freq: 'once' } });
    expect(seriesToCopy([before, now, exam])).toEqual([now]);
  });

  it('starts it on the new day, with no last day and no past', () => {
    const now = series({ id: 'p2', previousSeriesId: 'p1', untilDate: '2026-11-27' });
    expect(copiedSeries(now, { id: 'n', groupId: 'sem4', startsOn: '2027-01-05' })).toEqual({
      ...now,
      id: 'n',
      groupId: 'sem4',
      startDate: '2027-01-05',
      untilDate: null,
      previousSeriesId: null,
    });
  });
});
