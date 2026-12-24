import type {
  CalendarResponse,
  Occurrence,
  OccurrenceNote,
  Problem,
  ScheduleGroup,
  Series,
  UpdateOccurrence,
} from '@tasks/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { occurrenceOverride } from '../db/schema.ts';
import {
  alice,
  bob,
  type Client,
  calendarTestApp,
  groupBody,
  json,
  newId,
  seriesBody,
  signIn,
} from '../test/calendar.ts';
import { resetDatabase, testDb } from '../test/database.ts';

beforeEach(() => resetDatabase());
afterEach(() => {
  vi.unstubAllGlobals();
});

/** Alice with the sample's semester group and its Data Structures class (Mon, Wed, Fri 08:00). */
async function withTimetable(): Promise<{ client: Client; group: ScheduleGroup; ds: Series }> {
  const client = await signIn(calendarTestApp(), alice);
  const group = await json<ScheduleGroup>(await client.post('/api/v1/groups', groupBody()));
  const ds = await json<Series>(await client.post('/api/v1/series', seriesBody(group.id)));
  return { client, group, ds };
}

const occurrencePath = (seriesId: string, originalDate: string) =>
  `/api/v1/occurrences/${seriesId}/${originalDate}`;

/** The calendar's occurrence for this series' `originalDate`, found on the day it shows on. */
async function onCalendar(
  client: Client,
  seriesId: string,
  originalDate: string,
  shownOn = originalDate,
): Promise<Occurrence> {
  const response = await client.get(`/api/v1/calendar?from=${shownOn}&to=${shownOn}`);
  const { occurrences } = await json<CalendarResponse>(response);
  const found = occurrences.find((o) => o.key === `${seriesId}:${originalDate}`);
  if (!found) throw new Error(`${seriesId}:${originalDate} isn't on the calendar on ${shownOn}`);
  return found;
}

// Wednesday 14 October 2026: Data Structures is on.
const WEDNESDAY = '2026-10-14';

const PROF: UpdateOccurrence = { status: 'cancelled', cancelReason: 'not_held' };
const ME: UpdateOccurrence = { status: 'cancelled', cancelReason: 'skipped' };
const NOT_TODAY: UpdateOccurrence = { status: 'cancelled', cancelReason: null };
const RESTORE: UpdateOccurrence = { status: null, cancelReason: null };

/** Every override row, as the owner connection sees them. */
const overrideRows = () => testDb.select().from(occurrenceOverride);

describe('PATCH /api/v1/occurrences/:seriesId/:originalDate', () => {
  it('cancels one occurrence and answers with it as the calendar now shows it', async () => {
    const { client, ds } = await withTimetable();

    const response = await client.patch(occurrencePath(ds.id, WEDNESDAY), PROF);

    expect(response.status).toBe(200);
    const answer = await json<Occurrence>(response);
    expect(answer).toMatchObject({
      key: `${ds.id}:${WEDNESDAY}`,
      date: WEDNESDAY,
      status: 'cancelled',
      cancelReason: 'not_held',
      cancelOrigin: 'user',
    });
    expect(answer).toEqual(await onCalendar(client, ds.id, WEDNESDAY));
  });

  it('changes the reason of a cancelled occurrence without restoring it first', async () => {
    const { client, ds } = await withTimetable();
    await client.patch(occurrencePath(ds.id, WEDNESDAY), PROF);

    const response = await client.patch(occurrencePath(ds.id, WEDNESDAY), ME);

    expect(response.status).toBe(200);
    expect(await json<Occurrence>(response)).toMatchObject({
      status: 'cancelled',
      cancelReason: 'skipped',
    });
    expect(await onCalendar(client, ds.id, WEDNESDAY)).toMatchObject({ cancelReason: 'skipped' });
    expect(await overrideRows()).toHaveLength(1);
  });

  it('cancels with no reason, for groups without attendance', async () => {
    const { client, ds } = await withTimetable();
    const response = await client.patch(occurrencePath(ds.id, WEDNESDAY), NOT_TODAY);
    expect(await json<Occurrence>(response)).toMatchObject({
      status: 'cancelled',
      cancelReason: null,
      cancelOrigin: 'user',
    });
  });

  it('restores a cancelled occurrence and removes the row that said nothing else', async () => {
    const { client, ds } = await withTimetable();
    await client.patch(occurrencePath(ds.id, WEDNESDAY), ME);

    const response = await client.patch(occurrencePath(ds.id, WEDNESDAY), RESTORE);

    expect(response.status).toBe(200);
    const answer = await json<Occurrence>(response);
    expect(answer).toMatchObject({ status: 'scheduled', cancelReason: null, cancelOrigin: null });
    expect(answer).toEqual(await onCalendar(client, ds.id, WEDNESDAY));
    // The client never knows whether a row exists; the server keeps none that's empty.
    expect(await overrideRows()).toEqual([]);
  });

  it('keeps the note when restoring an occurrence that has one', async () => {
    const { client, ds } = await withTimetable();
    const path = occurrencePath(ds.id, WEDNESDAY);
    await client.patch(path, { status: 'cancelled', cancelReason: 'not_held' });
    await client.patch(path, { note: 'Bring the lab manual' });

    const response = await client.patch(occurrencePath(ds.id, WEDNESDAY), RESTORE);

    expect(await json<Occurrence>(response)).toMatchObject({
      status: 'scheduled',
      notePreview: 'Bring the lab manual',
    });
    expect(await overrideRows()).toHaveLength(1);
  });

  it('works on past occurrences and on an occurrence moved to another day', async () => {
    const { client, ds } = await withTimetable();
    // Friday 9 October moved to Saturday at 10:00 (v0.3b writes moves; the test writes it).
    await testDb.insert(occurrenceOverride).values({
      userId: client.userId,
      seriesId: ds.id,
      kind: 'modified',
      originalDate: '2026-10-09',
      newDate: '2026-10-10',
      newStartTime: '10:00',
    });

    const moved = await client.patch(occurrencePath(ds.id, '2026-10-09'), ME);
    const past = await client.patch(occurrencePath(ds.id, '2026-07-13'), PROF);

    const answer = await json<Occurrence>(moved);
    expect(answer).toMatchObject({ date: '2026-10-10', moved: true, status: 'cancelled' });
    expect(answer).toEqual(await onCalendar(client, ds.id, '2026-10-09', '2026-10-10'));
    expect(past.status).toBe(200);
    // A restore keeps the move: only the status and the reason change.
    await client.patch(occurrencePath(ds.id, '2026-10-09'), RESTORE);
    expect(await onCalendar(client, ds.id, '2026-10-09', '2026-10-10')).toMatchObject({
      status: 'scheduled',
      moved: true,
    });
  });

  it('leaves the same state and gives the same answer when the same body comes twice', async () => {
    const { client, ds } = await withTimetable();
    const path = occurrencePath(ds.id, WEDNESDAY);

    for (const body of [ME, RESTORE]) {
      const first = await client.patch(path, body);
      const firstRows = await overrideRows();
      const second = await client.patch(path, body);

      expect(second.status).toBe(200);
      expect(await second.json()).toEqual(await first.json());
      expect((await overrideRows()).map(({ updatedAt, ...row }) => row)).toEqual(
        firstRows.map(({ updatedAt, ...row }) => row),
      );
    }
  });

  it('copes with many requests for one occurrence at the same moment', async () => {
    const { client, ds } = await withTimetable();
    const path = occurrencePath(ds.id, WEDNESDAY);

    // Nobody has a row yet, so every one of these tries to create it.
    const cancels = await Promise.all(
      [PROF, ME, PROF, ME, PROF, ME].map((b) => client.patch(path, b)),
    );
    expect(cancels.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(await overrideRows()).toHaveLength(1);

    const restores = await Promise.all([1, 2, 3, 4].map(() => client.patch(path, RESTORE)));
    expect(restores.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(await overrideRows()).toEqual([]);

    // Cancels and restores racing: whichever lands last wins, and no empty row is left.
    const mixed = await Promise.all(
      [PROF, RESTORE, ME, RESTORE, NOT_TODAY, RESTORE].map((b) => client.patch(path, b)),
    );
    expect(mixed.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
    const left = await overrideRows();
    expect(left.length).toBeLessThanOrEqual(1);
    for (const row of left) expect(row.status).toBe('cancelled');
  });

  it("doesn't check the reason against the group's attendance, and keeps reasons when it changes", async () => {
    const { client, group, ds } = await withTimetable();
    await client.patch(`/api/v1/groups/${group.id}`, { attendance: false });

    // The sheet offers only "Not today" here, but the server takes a reason anyway.
    const response = await client.patch(occurrencePath(ds.id, WEDNESDAY), ME);
    expect(response.status).toBe(200);

    await client.patch(`/api/v1/groups/${group.id}`, { attendance: true });
    await client.patch(`/api/v1/groups/${group.id}`, { attendance: false });
    expect(await onCalendar(client, ds.id, WEDNESDAY)).toMatchObject({ cancelReason: 'skipped' });
  });

  describe('answers 404 not_found', () => {
    it('for a series that does not exist, or an id or date that cannot be one', async () => {
      const { client, ds } = await withTimetable();
      const paths = [
        occurrencePath('0198f7a2-0000-7000-8000-000000000000', WEDNESDAY),
        occurrencePath('not-a-uuid', WEDNESDAY),
        occurrencePath(ds.id, '2026-02-30'),
        occurrencePath(ds.id, 'tomorrow'),
      ];
      for (const path of paths) {
        const response = await client.patch(path, PROF);
        expect(response.status, path).toBe(404);
        expect((await json<Problem>(response)).code).toBe('not_found');
      }
    });

    it('for a date the series never generates', async () => {
      const { client, group } = await withTimetable();
      // Mon, Wed, Fri from Monday 13 July to Friday 30 October.
      const ds = await json<Series>(
        await client.post('/api/v1/series', seriesBody(group.id, { untilDate: '2026-10-30' })),
      );
      const never = [
        '2026-10-13', // a Tuesday: not on its rule
        '2026-07-10', // a Friday before its first day
        '2026-11-02', // a Monday after its last day
      ];
      for (const date of never) {
        const response = await client.patch(occurrencePath(ds.id, date), PROF);
        expect(response.status, date).toBe(404);
      }
      expect(await overrideRows()).toEqual([]);
    });

    it("for a date after the group's last day", async () => {
      const { client, ds } = await withTimetable();
      // The sample group ends on Friday 27 November; Monday 30th is after it.
      const response = await client.patch(occurrencePath(ds.id, '2026-11-30'), PROF);
      expect(response.status).toBe(404);
    });
  });

  describe('answers 422 validation_failed', () => {
    it('for a reason without a cancel', async () => {
      const { client, ds } = await withTimetable();
      const response = await client.patch(occurrencePath(ds.id, WEDNESDAY), {
        status: null,
        cancelReason: 'skipped',
      });
      expect(response.status).toBe(422);
      expect(await json<Problem>(response)).toMatchObject({
        code: 'validation_failed',
        errors: [{ path: 'cancelReason', message: 'must be null unless status is cancelled' }],
      });
      expect(await overrideRows()).toEqual([]);
    });

    it('for a status or reason it does not know, or a missing field', async () => {
      const { client, ds } = await withTimetable();
      const bodies = [
        { status: 'scheduled', cancelReason: null },
        { status: 'cancelled', cancelReason: 'holiday' },
        { status: 'cancelled' },
      ];
      for (const body of bodies) {
        const response = await client.patch(occurrencePath(ds.id, WEDNESDAY), body);
        expect(response.status, JSON.stringify(body)).toBe(422);
      }
    });
  });
});

describe('moving one occurrence', () => {
  const SATURDAY = '2026-10-17';
  const move = (date = SATURDAY, startTime = '14:00', durationMin = 90): UpdateOccurrence => ({
    move: { date, startTime, durationMin },
  });
  const BACK: UpdateOccurrence = { move: null };
  const week = async (client: Client, from: string, to: string) =>
    json<CalendarResponse>(await client.get(`/api/v1/calendar?from=${from}&to=${to}`));

  it('shows it at its new time, in another week too, and leaves a ghost', async () => {
    const { client, ds } = await withTimetable();
    const path = occurrencePath(ds.id, WEDNESDAY);
    const moved = await json<Occurrence>(await client.patch(path, move('2026-10-24')));
    expect(moved).toMatchObject({
      key: `${ds.id}:${WEDNESDAY}`,
      date: '2026-10-24',
      start: '2026-10-24T08:30:00Z',
      end: '2026-10-24T10:00:00Z',
      moved: true,
      slot: { date: WEDNESDAY, start: '2026-10-14T02:30:00Z' },
    });
    expect(await onCalendar(client, ds.id, WEDNESDAY, '2026-10-24')).toEqual(moved);
    const old = await week(client, WEDNESDAY, WEDNESDAY);
    expect(old).toMatchObject({ occurrences: [], ghosts: [moved] });
  });

  it('moves again from where it landed, and goes back leaving nothing', async () => {
    const { client, ds } = await withTimetable();
    const path = occurrencePath(ds.id, WEDNESDAY);
    const before = await onCalendar(client, ds.id, WEDNESDAY);
    await client.patch(path, move());
    await client.patch(path, move('2026-10-18', '09:00', 45));
    expect(await onCalendar(client, ds.id, WEDNESDAY, '2026-10-18')).toMatchObject({
      start: '2026-10-18T03:30:00Z',
      end: '2026-10-18T04:15:00Z',
    });
    expect(await json<Occurrence>(await client.patch(path, BACK))).toEqual(before);
    expect(await overrideRows()).toEqual([]);
    // Moved by hand to where it was is the same as put back.
    await client.patch(path, move());
    await client.patch(path, move(WEDNESDAY, '08:00', 60));
    expect(await overrideRows()).toEqual([]);
  });

  it("refuses a day after the group's last day, on the date", async () => {
    const { client, group, ds } = await withTimetable();
    await client.patch(`/api/v1/groups/${group.id}`, { untilDate: '2026-10-16' });
    const response = await client.patch(occurrencePath(ds.id, WEDNESDAY), move());
    expect(response.status).toBe(422);
    expect((await json<Problem>(response)).errors).toEqual([
      { path: 'move.date', message: "must be on or before the group's last day" },
    ]);
    const lastDay = await client.patch(occurrencePath(ds.id, WEDNESDAY), move('2026-10-16'));
    expect(lastDay.status).toBe(200);
  });

  it('is refused for a cancelled class until it is restored', async () => {
    const { client, ds } = await withTimetable();
    const path = occurrencePath(ds.id, WEDNESDAY);
    await client.patch(path, ME);
    expect((await client.patch(path, move())).status).toBe(409);
    await client.patch(path, RESTORE);
    expect((await client.patch(path, move())).status).toBe(200);
  });

  it('stays moved when it is cancelled and restored', async () => {
    const { client, ds } = await withTimetable();
    const path = occurrencePath(ds.id, WEDNESDAY);
    const moved = await json<Occurrence>(await client.patch(path, move()));
    expect(await json<Occurrence>(await client.patch(path, PROF))).toMatchObject({
      date: SATURDAY,
      status: 'cancelled',
    });
    expect(await json<Occurrence>(await client.patch(path, RESTORE))).toEqual(moved);
  });

  it('put back on a holiday, it is cancelled by the holiday, also after a cancel and restore', async () => {
    const { client, ds } = await withTimetable();
    const path = occurrencePath(ds.id, WEDNESDAY);
    await client.patch(path, move());
    await client.post('/api/v1/days-off', {
      batchId: '0199d8a2-0000-7000-8000-00000000000a',
      from: WEDNESDAY,
      to: WEDNESDAY,
      effect: 'not_held',
      label: 'Holiday',
    });
    await client.patch(path, ME);
    await client.patch(path, RESTORE);
    expect(await json<Occurrence>(await client.patch(path, BACK))).toMatchObject({
      status: 'cancelled',
      cancelOrigin: 'holiday',
    });
  });

  it("stays when the class's timing, first day or last day changes", async () => {
    const { client, ds } = await withTimetable();
    const path = occurrencePath(ds.id, WEDNESDAY);
    await client.patch(path, move());
    const tuesdays = { rule: { freq: 'weekly', interval: 1, byDay: ['TU'] } };
    const patched = await client.patch(`/api/v1/series/${ds.id}`, tuesdays);
    expect(patched.status).toBe(200);
    expect(await onCalendar(client, ds.id, WEDNESDAY, SATURDAY)).toMatchObject({ slot: null });

    // Still there to cancel, but it has no slot to go back to, and so no ghost.
    expect((await client.patch(path, ME)).status).toBe(200);
    expect((await client.patch(path, BACK)).status).toBe(409);
    expect((await week(client, WEDNESDAY, WEDNESDAY)).ghosts).toEqual([]);

    await client.patch(`/api/v1/series/${ds.id}`, { untilDate: '2026-10-06' });
    expect(await onCalendar(client, ds.id, WEDNESDAY, SATURDAY)).toBeDefined();
  });

  it('gives way when a one-off gets a new date: it happens once', async () => {
    const { client } = await withTimetable();
    const once = { rule: { freq: 'once' as const }, startDate: '2026-11-05', untilDate: null };
    const body = seriesBody(null, { ...once, id: newId(), title: 'Dentist', colorToken: 'red' });
    const dentist = await json<Series>(await client.post('/api/v1/series', body));
    await client.patch(occurrencePath(dentist.id, '2026-11-05'), move('2026-11-07'));
    const path = `/api/v1/series/${dentist.id}`;
    // A new time leaves the move alone.
    await client.patch(path, { startTime: '16:00' });
    expect((await week(client, '2026-11-07', '2026-11-07')).occurrences).toHaveLength(1);

    await client.patch(path, { startDate: '2026-11-10', untilDate: '2026-11-10' });
    const { occurrences } = await week(client, '2026-11-02', '2026-11-15');
    expect(occurrences.filter((o) => o.title === 'Dentist').map((o) => o.date)).toEqual([
      '2026-11-10',
    ]);
  });

  it('stays when a weekly class becomes a one-off: that move was another class', async () => {
    const { client, ds } = await withTimetable();
    await client.patch(occurrencePath(ds.id, '2026-10-14'), move('2026-10-17'));
    const once = { rule: { freq: 'once' }, startDate: '2026-11-10', untilDate: '2026-11-10' };
    expect((await client.patch(`/api/v1/series/${ds.id}`, once)).status).toBe(200);
    expect((await week(client, '2026-10-17', '2026-10-17')).occurrences).toMatchObject([
      { seriesId: ds.id, originalDate: '2026-10-14', moved: true },
    ]);
  });

  it('goes with the piece that takes over when the class is split', async () => {
    const { client, ds } = await withTimetable();
    await client.patch(occurrencePath(ds.id, WEDNESDAY), move());
    const split = await client.patch(`/api/v1/series/${ds.id}`, {
      rule: { freq: 'weekly', interval: 1, byDay: ['TU'] },
      split: { from: '2026-10-12', id: '0199d8a2-0000-7000-8000-00000000000b' },
    });
    expect(split.status).toBe(200);
    const { occurrences } = await week(client, SATURDAY, SATURDAY);
    expect(occurrences.map((o) => [o.originalDate, o.date])).toEqual([[WEDNESDAY, SATURDAY]]);
    // By the old piece's id, as a change queued before the split would name it.
    const answer = await client.patch(occurrencePath(ds.id, WEDNESDAY), ME);
    expect(await json<Occurrence>(answer)).toMatchObject({ date: SATURDAY, status: 'cancelled' });
  });

  it("counts as hidden by the group's last day only, by the day it was moved to", async () => {
    const { client, group, ds } = await withTimetable();
    await client.patch(occurrencePath(ds.id, WEDNESDAY), move());
    const count = async (path: string) =>
      (await json<{ changesAfter: number }>(await client.get(path))).changesAfter;
    expect(await count(`/api/v1/groups/${group.id}/impact?lastDay=2026-10-16`)).toBe(1);
    expect(await count(`/api/v1/groups/${group.id}/impact?lastDay=${SATURDAY}`)).toBe(0);
    expect(await count(`/api/v1/series/${ds.id}/impact?lastDay=2026-10-06`)).toBe(0);
  });

  it('refuses a move with a cancel, an impossible time, and an empty body', async () => {
    const { client, ds } = await withTimetable();
    const paths = async (body: unknown) => {
      const response = await client.patch(occurrencePath(ds.id, WEDNESDAY), body);
      expect(response.status).toBe(422);
      return (await json<Problem>(response)).errors?.map((e) => e.path);
    };
    expect(await paths({ ...PROF, ...move() })).toEqual(['move']);
    expect(await paths(move(SATURDAY, '25:00', 0))).toEqual(['move.startTime', 'move.durationMin']);
    expect(await paths({})).toEqual(['status', 'cancelReason']);
  });

  it("can't move someone else's class", async () => {
    const { ds } = await withTimetable();
    const client = await signIn(calendarTestApp(), bob);
    expect((await client.patch(occurrencePath(ds.id, WEDNESDAY), move())).status).toBe(404);
  });
});

describe('the note of one occurrence', () => {
  const noteOf = async (client: Client, path: string) =>
    json<OccurrenceNote>(await client.get(`${path}/note`));

  it('is saved whole, and the calendar carries only its start', async () => {
    const { client, ds } = await withTimetable();
    const path = occurrencePath(ds.id, WEDNESDAY);
    expect(await noteOf(client, path)).toEqual({ note: null });

    const note = `Bring:\n${'the lab manual '.repeat(50)}`;
    const saved = await json<Occurrence>(await client.patch(path, { note }));
    expect(saved.notePreview).toHaveLength(101);
    expect(saved.notePreview).toMatch(/^Bring: the lab manual .*…$/);
    expect(await noteOf(client, path)).toEqual({ note });
    // The same occurrence in the calendar: the start, and no more.
    expect(await onCalendar(client, ds.id, WEDNESDAY)).toEqual(saved);
  });

  it('emptied is no note, and leaves no row behind', async () => {
    const { client, ds } = await withTimetable();
    const path = occurrencePath(ds.id, WEDNESDAY);
    await client.patch(path, { note: 'Bring the lab manual' });
    const emptied = await client.patch(path, { note: '  \n' });
    expect(await json<Occurrence>(emptied)).toMatchObject({ notePreview: null });
    expect(await overrideRows()).toEqual([]);
  });

  it('stays through a cancel, a restore, a move, putting it back and a split', async () => {
    const { client, ds } = await withTimetable();
    const path = occurrencePath(ds.id, WEDNESDAY);
    await client.patch(path, { note: 'Bring the lab manual' });
    const changes = [
      { status: 'cancelled', cancelReason: 'skipped' },
      RESTORE,
      { move: { date: '2026-10-17', startTime: '14:00', durationMin: 60 } },
      { move: null },
    ];
    for (const change of changes) {
      const now = await json<Occurrence>(await client.patch(path, change));
      expect(now.notePreview).toBe('Bring the lab manual');
    }
    const split = await client.patch(`/api/v1/series/${ds.id}`, {
      startTime: '09:00',
      split: { from: WEDNESDAY, id: newId() },
    });
    expect(split.status).toBe(200);
    // Named by the old piece, as a phone that hasn't heard of the split would.
    expect(await noteOf(client, path)).toEqual({ note: 'Bring the lab manual' });
  });

  it('refuses more than 3,000 words, on the note', async () => {
    const { client, ds } = await withTimetable();
    const response = await client.patch(occurrencePath(ds.id, WEDNESDAY), {
      note: 'word '.repeat(3001),
    });
    expect(response.status).toBe(422);
    expect((await json<Problem>(response)).errors).toEqual([
      { path: 'note', message: 'must be 3,000 words or fewer' },
    ]);
  });

  it("is a 404 for a day without the class, and for someone else's", async () => {
    const { client, ds } = await withTimetable();
    await client.patch(occurrencePath(ds.id, WEDNESDAY), { note: 'Bring the lab manual' });
    expect((await client.get(`${occurrencePath(ds.id, '2026-10-15')}/note`)).status).toBe(404);
    const other = await signIn(calendarTestApp(), bob);
    expect((await other.get(`${occurrencePath(ds.id, WEDNESDAY)}/note`)).status).toBe(404);
    expect((await other.patch(occurrencePath(ds.id, WEDNESDAY), { note: 'x' })).status).toBe(404);
  });
});
