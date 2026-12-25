import { describe, expect, it } from 'vitest';
import { weekDays } from './dates.ts';
import { emptyNotice } from './empty.ts';
import { occurrence } from './test-builders.ts';

const zone = 'Asia/Kolkata';
const today = '2026-10-07';
const dayView = (day: string) => ({ days: [day], view: 'day' as const, today, zone });

describe('emptyNotice', () => {
  it('says which day, or that the week, has nothing', () => {
    expect(emptyNotice([], dayView(today))).toBe('No classes today');
    expect(emptyNotice([], dayView('2026-10-08'))).toBe('No classes this day');
    expect(emptyNotice([], { days: weekDays('2026-10-05'), view: 'week', today, zone })).toBe(
      'No classes this week',
    );
  });

  it('ignores classes on days that are not on screen', () => {
    // The day view holds the whole week's classes; this one is on Tuesday 6 October.
    expect(emptyNotice([occurrence()], dayView(today))).toBe('No classes today');
    expect(emptyNotice([occurrence()], dayView('2026-10-06'))).toBeNull();
  });

  it('counts a class that began last night and runs past midnight', () => {
    const overnight = occurrence({
      date: '2026-10-06',
      start: '2026-10-06T17:30:00Z', // 23:00 in Kolkata
      end: '2026-10-06T19:30:00Z', // 01:00 the next day
    });
    expect(emptyNotice([overnight], dayView(today))).toBeNull();
  });

  it('counts a cancelled class: its stripes are on screen', () => {
    expect(emptyNotice([occurrence({ status: 'cancelled' })], dayView('2026-10-06'))).toBeNull();
  });
});
