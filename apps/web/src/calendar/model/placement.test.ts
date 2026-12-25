import { describe, expect, it } from 'vitest';
import {
  checkMove,
  moveProblems,
  placementBody,
  placementOf,
  placementValues,
} from './placement.ts';
import { occurrence } from './test-builders.ts';

describe('placing one occurrence', () => {
  it('starts from where it is, on the clock of its own zone', () => {
    const occ = occurrence({ date: '2026-10-06' });
    expect(placementOf(occ)).toEqual({ date: '2026-10-06', startTime: '10:00', durationMin: 60 });
    expect(placementBody(placementValues(placementOf(occ)))).toEqual(placementOf(occ));
  });

  it('names the field that is wrong', () => {
    const bad = placementBody({ date: '', startTime: '10:00', durationMin: '' });
    expect(Object.keys(checkMove(bad).fields)).toEqual(['date', 'durationMin']);
    expect(checkMove(bad).fields.durationMin).toBe('Duration in minutes must be a number');
  });

  it("puts the server's no about the group's last day on the date", () => {
    const message = "must be on or before the group's last day";
    expect(moveProblems([{ path: 'move.date', message }]).fields).toEqual({
      date: `Date ${message}`,
    });
  });
});
