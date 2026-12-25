import type { Occurrence, ScheduleGroup, Series, UpdateOccurrence } from '@tasks/core';
import { asc } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { appEvents } from '../db/schema.ts';
import { withUser } from '../db/user-scope.ts';
import { recordEvent } from '../events/events.ts';
import {
  alice,
  bob,
  calendarTestApp,
  groupBody,
  json,
  newId,
  seriesBody,
  signIn,
} from '../test/calendar.ts';
import { apiDb, resetDatabase, testDb } from '../test/database.ts';

beforeEach(() => resetDatabase());

const EVENTS = '/api/v1/events';
const SKIP: UpdateOccurrence = { status: 'cancelled', cancelReason: 'skipped' };
const PROF: UpdateOccurrence = { status: 'cancelled', cancelReason: 'not_held' };
const RESTORE: UpdateOccurrence = { status: null, cancelReason: null };

/** Alice with the sample's semester group and its Data Structures class (Mon, Wed, Fri 08:00). */
async function withClass() {
  const client = await signIn(calendarTestApp(), alice);
  const group = await json<ScheduleGroup>(await client.post('/api/v1/groups', groupBody()));
  const ds = await json<Series>(await client.post('/api/v1/series', seriesBody(group.id)));
  return { client, group, ds };
}

/** Every event, oldest first, as the owner connection sees them. */
const recorded = async () => {
  const rows = await testDb.select().from(appEvents).orderBy(asc(appEvents.at), asc(appEvents.id));
  return rows.map(({ name, props }) => [name, props]);
};

describe('what the server counts by itself', () => {
  it('is a cancel and a restore, once each, whatever is retried', async () => {
    const { client, ds } = await withClass();
    const path = `/api/v1/occurrences/${ds.id}/2026-10-14`;
    const occurrence = `${ds.id}:2026-10-14`;
    await client.patch(path, { note: 'Bring the lab manual' });
    // The third only changes the reason, and the last restores what's on already.
    for (const change of [SKIP, SKIP, PROF, RESTORE, RESTORE]) await client.patch(path, change);
    expect(await recorded()).toEqual([
      ['cancel', { occurrence, reason: 'skipped' }],
      ['restore', { occurrence }],
    ]);
  });

  it('is an extra class cancelled and restored too', async () => {
    const { client, ds } = await withClass();
    const id = newId();
    const extra = await client.post('/api/v1/extras', {
      id,
      seriesId: ds.id,
      date: '2026-10-17',
      startTime: '11:00',
      durationMin: 60,
    });
    const { key } = await json<Occurrence>(extra);
    for (const change of [SKIP, SKIP, RESTORE]) await client.patch(`/api/v1/extras/${id}`, change);
    expect(await recorded()).toEqual([
      ['cancel', { occurrence: key, reason: 'skipped' }],
      ['restore', { occurrence: key }],
    ]);
  });

  it('is a swap and a batch of days off, not their retries', async () => {
    const { client, group } = await withClass();
    const swap = { id: newId(), name: 'Sem 4', startsOn: '2027-01-04' };
    const daysOff = {
      batchId: newId(),
      from: '2026-11-07',
      to: '2026-11-09',
      effect: 'not_held',
      label: 'Diwali',
    };
    for (let i = 0; i < 2; i++) {
      await client.post(`/api/v1/groups/${group.id}/swap`, swap);
      await client.post('/api/v1/days-off', daysOff);
    }
    expect(await recorded()).toEqual([
      ['swap', { from: group.id, to: swap.id }],
      ['days_off', { effect: 'not_held', days: 3 }],
    ]);
  });

  it('is one cancel when two arrive at the same moment', async () => {
    const { client, ds } = await withClass();
    const extra = { id: newId(), seriesId: ds.id, date: '2026-10-17', startTime: '11:00' };
    await client.post('/api/v1/extras', { ...extra, durationMin: 60 });
    const paths = [`/api/v1/occurrences/${ds.id}/2026-10-14`, `/api/v1/extras/${extra.id}`];
    for (const path of paths) {
      await Promise.all([client.patch(path, SKIP), client.patch(path, SKIP)]);
    }
    expect((await recorded()).map(([name]) => name)).toEqual(['cancel', 'cancel']);
  });

  it('is a restore of what a day off cancelled', async () => {
    const { client, ds } = await withClass();
    const day = '2026-10-14';
    const holiday = { batchId: newId(), from: day, to: day, effect: 'not_held', label: 'Fest' };
    await client.post('/api/v1/days-off', holiday);
    for (const change of [RESTORE, RESTORE]) {
      await client.patch(`/api/v1/occurrences/${ds.id}/${day}`, change);
    }
    expect((await recorded()).map(([name]) => name)).toEqual(['days_off', 'restore']);
  });

  it('is undone with the change it belongs to', async () => {
    const { client } = await withClass();
    const failed = withUser(apiDb, client.userId, async (scope) => {
      await recordEvent(scope, 'cancel');
      throw new Error('the change failed');
    });
    await expect(failed).rejects.toThrow('the change failed');
    expect(await recorded()).toEqual([]);
  });

  it('is nothing when the change is refused', async () => {
    const { client, ds } = await withClass();
    await client.patch(`/api/v1/occurrences/${ds.id}/2026-10-15`, SKIP);
    expect(await recorded()).toEqual([]);
  });
});

describe('what the phone reports', () => {
  it('is an open, once however often it is sent', async () => {
    const { client } = await withClass();
    const open = { id: newId(), name: 'open' };
    expect((await client.post(EVENTS, open)).status).toBe(204);
    expect((await client.post(EVENTS, open)).status).toBe(204);
    expect(await recorded()).toEqual([['open', {}]]);
  });

  it('is a class that looks wrong: which one, which day, and what was typed', async () => {
    const { client, ds } = await withClass();
    const occurrence = `${ds.id}:2026-10-14`;
    const report = { name: 'report', occurrence, day: '2026-10-14' };
    await client.post(EVENTS, { ...report, id: newId(), text: ' It moved to 9:00 ' });
    await client.post(EVENTS, { ...report, id: newId() });
    expect(await recorded()).toEqual([
      ['report', { occurrence, day: '2026-10-14', text: 'It moved to 9:00' }],
      ['report', { occurrence, day: '2026-10-14', text: null }],
    ]);
  });

  it("can't be an event only the server records", async () => {
    const { client } = await withClass();
    expect((await client.post(EVENTS, { id: newId(), name: 'cancel' })).status).toBe(422);
  });
});

it("one person's events are out of another's reach, and nobody's can be changed", async () => {
  const test = calendarTestApp();
  const [a, b] = [await signIn(test, alice), await signIn(test, bob)];
  await a.post(EVENTS, { id: newId(), name: 'open' });

  const seen = (userId: string) =>
    withUser(apiDb, userId, (scope) => scope.tx.select().from(appEvents));
  expect(await seen(b.userId)).toEqual([]);
  expect(await seen(a.userId)).toHaveLength(1);
  await expect(
    withUser(apiDb, b.userId, (scope) =>
      scope.tx.insert(appEvents).values({ userId: a.userId, name: 'open' }),
    ),
  ).rejects.toThrow();
  await expect(withUser(apiDb, a.userId, (scope) => scope.tx.delete(appEvents))).rejects.toThrow();
  await expect(
    withUser(apiDb, a.userId, (scope) => scope.tx.update(appEvents).set({ name: 'report' })),
  ).rejects.toThrow();
});
