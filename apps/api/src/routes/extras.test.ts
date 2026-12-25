import type {
  CalendarResponse,
  CreateExtra,
  DaysOffEffect,
  Occurrence,
  Problem,
  ScheduleGroup,
  Series,
} from '@tasks/core';
import { beforeEach, describe, expect, it } from 'vitest';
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

const EXTRAS = '/api/v1/extras';
const SATURDAY = '2026-10-17';

/** Alice with the sample's semester group and its Data Structures class (Mon, Wed, Fri 08:00). */
async function withClass() {
  const client = await signIn(calendarTestApp(), alice);
  const group = await json<ScheduleGroup>(await client.post('/api/v1/groups', groupBody()));
  const ds = await json<Series>(await client.post('/api/v1/series', seriesBody(group.id)));
  return { client, group, ds };
}

const makeUp = (seriesId: string, fields: Partial<CreateExtra> = {}): CreateExtra => ({
  id: newId(),
  seriesId,
  date: SATURDAY,
  startTime: '11:00',
  durationMin: 90,
  ...fields,
});

const on = async (client: Client, day = SATURDAY) =>
  (await json<CalendarResponse>(await client.get(`/api/v1/calendar?from=${day}&to=${day}`)))
    .occurrences;

describe('extra classes', () => {
  it('add one class, which looks like the class it belongs to', async () => {
    const { client, ds } = await withClass();
    const body = makeUp(ds.id);
    const response = await client.post(EXTRAS, body);
    expect(response.status).toBe(201);
    const extra = await json<Occurrence>(response);
    expect(extra).toMatchObject({
      key: `x:${body.id}`,
      title: ds.title,
      subject: ds.subject,
      location: ds.location,
      originalDate: null,
      date: SATURDAY,
      start: '2026-10-17T05:30:00Z',
      end: '2026-10-17T07:00:00Z',
      status: 'scheduled',
      extra: true,
    });
    expect(await on(client)).toEqual([extra]);
  });

  it('can have a room of their own, or none', async () => {
    const { client, ds } = await withClass();
    const own = await client.post(EXTRAS, makeUp(ds.id, { location: ' Lab 2 ' }));
    expect(await json<Occurrence>(own)).toMatchObject({ location: 'Lab 2' });
    const none = await client.post(EXTRAS, makeUp(ds.id, { location: '' }));
    expect(await json<Occurrence>(none)).toMatchObject({ location: '' });
  });

  it('a retry adds one, and a corrected retry corrects it', async () => {
    const { client, ds } = await withClass();
    const body = makeUp(ds.id);
    await Promise.all([client.post(EXTRAS, body), client.post(EXTRAS, body)]);
    expect((await client.post(EXTRAS, { ...body, startTime: '12:00' })).status).toBe(201);
    expect(await on(client)).toMatchObject([{ start: '2026-10-17T06:30:00Z' }]);
    expect(await testDb.select().from(occurrenceOverride)).toHaveLength(1);
  });

  it("refuse a day after the group's last day, on the date", async () => {
    const { client, group, ds } = await withClass();
    await client.patch(`/api/v1/groups/${group.id}`, { untilDate: '2026-10-16' });
    const response = await client.post(EXTRAS, makeUp(ds.id));
    expect(response.status).toBe(422);
    expect((await json<Problem>(response)).errors).toEqual([
      { path: 'date', message: "must be on or before the group's last day" },
    ]);
    expect((await client.post(EXTRAS, makeUp(ds.id, { date: '2026-10-16' }))).status).toBe(201);
  });

  it('are cancelled and restored like any class, then removed', async () => {
    const { client, ds } = await withClass();
    const body = makeUp(ds.id);
    const added = await json<Occurrence>(await client.post(EXTRAS, body));
    const path = `${EXTRAS}/${body.id}`;
    const cancelled = await client.patch(path, { status: 'cancelled', cancelReason: 'skipped' });
    expect(await json<Occurrence>(cancelled)).toMatchObject({
      status: 'cancelled',
      cancelReason: 'skipped',
      cancelOrigin: 'user',
    });
    const restored = await client.patch(path, { status: null, cancelReason: null });
    expect(await json<Occurrence>(restored)).toEqual(added);

    expect((await client.delete(path)).status).toBe(204);
    expect(await on(client)).toEqual([]);
    expect((await client.delete(path)).status).toBe(404);
    expect((await client.patch(path, { status: null, cancelReason: null })).status).toBe(404);
  });

  it('have a note of their own', async () => {
    const { client, ds } = await withClass();
    const body = makeUp(ds.id);
    await client.post(EXTRAS, body);
    const path = `${EXTRAS}/${body.id}`;
    const saved = await client.patch(path, { note: 'Bring the lab manual' });
    expect(await json<Occurrence>(saved)).toMatchObject({ notePreview: 'Bring the lab manual' });
    // Saving the extra again keeps it: that request says nothing about notes.
    await client.post(EXTRAS, { ...body, startTime: '12:00' });
    expect(await json(await client.get(`${path}/note`))).toEqual({ note: 'Bring the lab manual' });
    const other = await signIn(calendarTestApp(), bob);
    expect((await other.get(`${path}/note`)).status).toBe(404);
  });

  it('stay through a new timing, first day or last day, and a day off', async () => {
    const { client, ds } = await withClass();
    await client.post(EXTRAS, makeUp(ds.id));
    const path = `/api/v1/series/${ds.id}`;
    const split = await client.patch(path, {
      rule: { freq: 'weekly', interval: 1, byDay: ['TU'] },
      split: { from: '2026-10-12', id: newId() },
    });
    expect(split.status).toBe(200);
    await client.patch(path, { untilDate: '2026-10-13' });
    const preview = await client.get(
      `/api/v1/days-off/preview?from=${SATURDAY}&to=${SATURDAY}&effect=not_held`,
    );
    const { cancels, stays } = await json<DaysOffEffect>(preview);
    expect([cancels, stays.map((o) => o.extra)]).toEqual([0, [true]]);
    expect(await on(client)).toHaveLength(1);
  });

  it('go with their class, and count as its history', async () => {
    const { client, group } = await withClass();
    const future = seriesBody(group.id, { id: newId(), startDate: '2027-01-04', untilDate: null });
    const chem = await json<Series>(await client.post('/api/v1/series', future));
    const path = `/api/v1/series/${chem.id}`;
    const history = async () =>
      (await json<{ hasHistory: boolean }>(await client.get(`${path}/impact`))).hasHistory;
    expect(await history()).toBe(false);
    await client.post(EXTRAS, makeUp(chem.id));
    expect(await history()).toBe(true);
    await client.delete(path);
    expect(await testDb.select().from(occurrenceOverride)).toEqual([]);
  });

  it("can't be hung on, seen in, or taken from someone else's calendar", async () => {
    const { client, ds } = await withClass();
    const body = makeUp(ds.id);
    await client.post(EXTRAS, body);
    const other = await signIn(calendarTestApp(), bob);
    const refused = await other.post(EXTRAS, makeUp(ds.id));
    expect((await json<Problem>(refused)).errors?.map((e) => e.path)).toEqual(['seriesId']);
    expect((await other.delete(`${EXTRAS}/${body.id}`)).status).toBe(404);

    const hisGroup = await json<ScheduleGroup>(await other.post('/api/v1/groups', groupBody()));
    const his = await json<Series>(
      await other.post('/api/v1/series', seriesBody(hisGroup.id, { id: newId() })),
    );
    expect((await other.post(EXTRAS, { ...body, seriesId: his.id })).status).toBe(409);
    expect(await on(client)).toHaveLength(1);
  });

  it("can't take over the id of something else said about a class", async () => {
    const { client, ds } = await withClass();
    await client.patch(`/api/v1/occurrences/${ds.id}/2026-10-14`, {
      status: 'cancelled',
      cancelReason: null,
    });
    const [row] = await testDb.select().from(occurrenceOverride);
    const response = await client.post(EXTRAS, makeUp(ds.id, { id: row?.id ?? '' }));
    expect(response.status).toBe(409);
  });
});
