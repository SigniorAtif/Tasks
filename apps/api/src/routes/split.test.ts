// Changing a class's timing from a chosen day (ADR v0.3b): the series ends the day
// before and a linked one carries on, and every request about either acts on both.

import type {
  CalendarResponse,
  Occurrence,
  Problem,
  ScheduleGroup,
  Series,
  SeriesImpact,
  SeriesList,
  UpdateSeries,
} from '@tasks/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
import { resetDatabase } from '../test/database.ts';

const SERIES = '/api/v1/series';

beforeEach(() => resetDatabase());
afterEach(() => {
  vi.unstubAllGlobals();
});

/** Physics, Mon and Wed at 10:00 since 5 Oct, in a group that ends 27 Nov. Today is Mon 12 Oct. */
async function withPhysics() {
  const client = await signIn(calendarTestApp(), alice);
  const group = await json<ScheduleGroup>(
    await client.post('/api/v1/groups', groupBody({ untilDate: '2026-11-27' })),
  );
  const physics = await json<Series>(
    await client.post(
      SERIES,
      seriesBody(group.id, {
        title: 'Physics',
        rule: { freq: 'weekly', interval: 1, byDay: ['MO', 'WE'] },
        startDate: '2026-10-05',
        startTime: '10:00',
      }),
    ),
  );
  return { client, group, physics };
}

const TUE_THU = { freq: 'weekly' as const, interval: 1, byDay: ['TU' as const, 'TH' as const] };

async function change(client: Client, id: string, body: UpdateSeries): Promise<Series> {
  const response = await client.patch(`${SERIES}/${id}`, body);
  expect(response.status).toBe(200);
  return json<Series>(response);
}

const cancel = (client: Client, id: string, day: string) =>
  client.patch(`/api/v1/occurrences/${id}/${day}`, {
    status: 'cancelled',
    cancelReason: 'skipped',
  });

/** What shows from 5 to 25 Oct: `10-05 10:00`, with ` x` when cancelled. */
async function october(client: Client): Promise<string[]> {
  const { occurrences } = await json<CalendarResponse>(
    await client.get('/api/v1/calendar?from=2026-10-05&to=2026-10-25'),
  );
  return occurrences.map((o) => {
    const start = new Date(Date.parse(o.start) + 5.5 * 60 * 60 * 1000).toISOString();
    return `${o.date.slice(5)} ${start.slice(11, 16)}${o.status === 'cancelled' ? ' x' : ''}`;
  });
}

async function all(client: Client): Promise<Series[]> {
  return (await json<SeriesList>(await client.get(SERIES))).series;
}

describe('a new timing from a day on', () => {
  it('leaves the classes before it alone and continues in a linked series', async () => {
    const { client, physics } = await withPhysics();
    const id = newId();
    const next = await change(client, physics.id, {
      rule: TUE_THU,
      startTime: '11:00',
      split: { from: '2026-10-14', id },
    });

    expect(next).toMatchObject({
      id,
      previousSeriesId: physics.id,
      startDate: '2026-10-15',
      startTime: '11:00',
    });
    expect(await october(client)).toEqual([
      '10-05 10:00',
      '10-07 10:00',
      '10-12 10:00',
      '10-15 11:00',
      '10-20 11:00',
      '10-22 11:00',
    ]);
  });

  it('can start on a day that has passed', async () => {
    const { client, physics } = await withPhysics();
    await change(client, physics.id, {
      startTime: '09:00',
      split: { from: '2026-10-07', id: newId() },
    });
    expect((await october(client)).slice(0, 3)).toEqual([
      '10-05 10:00',
      '10-07 09:00',
      '10-12 09:00',
    ]);
  });

  it("corrects every class when it's the first day, or no day is given", async () => {
    const { client, physics } = await withPhysics();
    const id = newId();
    const same = await change(client, physics.id, {
      startTime: '11:00',
      split: { from: '2026-10-05', id },
    });
    expect(same).toMatchObject({ id: physics.id, startTime: '11:00' });
    await change(client, physics.id, { durationMin: 90 });
    expect(await all(client)).toHaveLength(1);
  });

  it('does not split for a change that is not the timing', async () => {
    const { client, physics } = await withPhysics();
    await change(client, physics.id, {
      title: 'Physics II',
      split: { from: '2026-10-14', id: newId() },
    });
    expect((await all(client)).map((s) => s.title)).toEqual(['Physics II']);
  });

  it('sent twice, splits once', async () => {
    const { client, physics } = await withPhysics();
    const body = { rule: TUE_THU, split: { from: '2026-10-14', id: newId() } };
    const first = await change(client, physics.id, body);
    expect(await change(client, physics.id, body)).toEqual(first);
    expect(await all(client)).toHaveLength(2);
  });

  it('sent again with something else changed, saves that too', async () => {
    const { client, physics } = await withPhysics();
    const split = { from: '2026-10-14', id: newId() };
    await change(client, physics.id, { startTime: '11:00', split });
    // The answer was lost, and the user fixed the time and the room before trying again.
    const again = await change(client, physics.id, {
      startTime: '11:30',
      location: 'Lab 2',
      split,
    });
    expect(again).toMatchObject({ id: split.id, startTime: '11:30', location: 'Lab 2' });
    expect(await all(client)).toHaveLength(2);
    expect((await october(client))[2]).toBe('10-12 10:00');
  });

  it('takes a new first day, last day and timing in one go', async () => {
    const { client, physics } = await withPhysics();
    const next = await change(client, physics.id, {
      startDate: '2026-10-07',
      untilDate: '2026-10-21',
      startTime: '11:00',
      split: { from: '2026-10-14', id: newId() },
    });
    expect(next).toMatchObject({ startDate: '2026-10-14', untilDate: '2026-10-21' });
    expect(await october(client)).toEqual([
      '10-07 10:00',
      '10-12 10:00',
      '10-14 11:00',
      '10-19 11:00',
      '10-21 11:00',
    ]);
  });

  it('brings an ended class back without filling the gap', async () => {
    const { client, physics } = await withPhysics();
    await change(client, physics.id, { untilDate: '2026-10-07' });
    await change(client, physics.id, {
      untilDate: null,
      startTime: '11:00',
      split: { from: '2026-10-19', id: newId() },
    });
    expect(await october(client)).toEqual([
      '10-05 10:00',
      '10-07 10:00',
      '10-19 11:00',
      '10-21 11:00',
    ]);
  });

  it('sent twice at once, with two ids, never forks the class', async () => {
    const { client, physics } = await withPhysics();
    const [a, b] = [newId(), newId()];
    await Promise.all(
      [a, b].map((id) =>
        change(client, physics.id, { startTime: '11:00', split: { from: '2026-10-14', id } }),
      ),
    );
    // The one that waited changed the piece the first one made, on that piece's own first day.
    expect(await all(client)).toHaveLength(2);
    expect(await october(client)).toHaveLength(6);
  });

  it('refuses a day after which nothing is left, and keeps the class as it was', async () => {
    const { client, physics } = await withPhysics();
    const response = await client.patch(`${SERIES}/${physics.id}`, {
      title: 'Not saved',
      startTime: '11:00',
      split: { from: '2026-11-28', id: newId() },
    });
    expect(response.status).toBe(422);
    expect((await json<Problem>(response)).errors?.[0]?.path).toBe('split.from');
    expect(await all(client)).toEqual([physics]);
  });

  it("refuses an id that is someone else's", async () => {
    const { client, physics } = await withPhysics();
    const other = await signIn(calendarTestApp(), bob);
    const theirs = await json<Series>(await other.post(SERIES, seriesBody(null)));
    const response = await client.patch(`${SERIES}/${physics.id}`, {
      startTime: '11:00',
      split: { from: '2026-10-14', id: theirs.id },
    });
    expect(response.status).toBe(409);
    expect(await all(client)).toEqual([physics]);
  });
});

describe('what was said about single classes', () => {
  it('moves along, and shows again if the old days come back', async () => {
    const { client, physics } = await withPhysics();
    await cancel(client, physics.id, '2026-10-07');
    await cancel(client, physics.id, '2026-10-19');
    await cancel(client, physics.id, '2026-10-21');

    const id = newId();
    await change(client, physics.id, {
      rule: { freq: 'weekly', interval: 1, byDay: ['WE', 'FR'] },
      split: { from: '2026-10-14', id },
    });
    // Mon 19 Oct is hidden, Wed 21 Oct moved along, Wed 7 Oct never left.
    expect(await october(client)).toEqual([
      '10-05 10:00',
      '10-07 10:00 x',
      '10-12 10:00',
      '10-14 10:00',
      '10-16 10:00',
      '10-21 10:00 x',
      '10-23 10:00',
    ]);

    await change(client, id, { rule: { freq: 'weekly', interval: 1, byDay: ['MO', 'WE'] } });
    expect(await october(client)).toContain('10-19 10:00 x');
  });

  it('counts beforehand only what the new days hide from that day on', async () => {
    const { client, physics } = await withPhysics();
    for (const day of ['2026-10-07', '2026-10-19', '2026-10-21']) {
      await cancel(client, physics.id, day);
    }
    const ask = (query: Record<string, string>) =>
      client
        .get(`${SERIES}/${physics.id}/impact?${new URLSearchParams(query)}`)
        .then((response) => json<SeriesImpact>(response));

    const timing = { byDay: 'MO,FR', interval: '1' };
    expect(await ask({ ...timing, from: '2026-10-14' })).toMatchObject({ changesOffTiming: 1 });
    expect(await ask(timing)).toMatchObject({ changesOffTiming: 2 });
    // With a new last day too, each is still counted once.
    expect(await ask({ ...timing, from: '2026-10-14', lastDay: '2026-10-20' })).toMatchObject({
      changesAfter: 1,
      changesOffTiming: 0,
    });
  });

  it('is never lost when a split happens at the same moment', async () => {
    const { client, physics } = await withPhysics();
    await Promise.all([
      cancel(client, physics.id, '2026-10-21'),
      change(client, physics.id, {
        startTime: '11:00',
        split: { from: '2026-10-14', id: newId() },
      }),
    ]);
    expect(await october(client)).toContain('10-21 11:00 x');
  });

  it('a cancel sent to the piece that used to have the day lands on the one that has it', async () => {
    const { client, physics } = await withPhysics();
    const id = newId();
    await change(client, physics.id, {
      startTime: '11:00',
      split: { from: '2026-10-14', id },
    });
    const late = await cancel(client, physics.id, '2026-10-21');
    expect(await json<Occurrence>(late)).toMatchObject({ seriesId: id, status: 'cancelled' });
    // A day no piece has is still nobody's.
    expect((await cancel(client, physics.id, '2026-10-22')).status).toBe(404);
  });
});

describe('a split class is changed as one', () => {
  async function withSplit() {
    const made = await withPhysics();
    const id = newId();
    const next = await change(made.client, made.physics.id, {
      rule: TUE_THU,
      split: { from: '2026-10-14', id },
    });
    return { ...made, next };
  }

  it('its name, room and group change in every piece, its last day in the last', async () => {
    const { client, physics, next } = await withSplit();
    // Named by its old piece, the way an old occurrence names it.
    const answer = await change(client, physics.id, {
      title: 'Physics II',
      location: 'Lab 2',
      groupId: null,
      colorToken: 'teal',
      untilDate: '2026-11-20',
    });
    expect(answer).toMatchObject({ id: next.id, untilDate: '2026-11-20' });
    const pieces = await all(client);
    expect(pieces).toHaveLength(2);
    for (const piece of pieces) {
      expect(piece).toMatchObject({ title: 'Physics II', location: 'Lab 2', groupId: null });
    }
    expect(pieces.find((s) => s.id === physics.id)?.untilDate).toBe('2026-10-13');
  });

  it('can be split again, from its old piece or its new one', async () => {
    const { client, physics, next } = await withSplit();
    const third = await change(client, physics.id, {
      startTime: '12:00',
      split: { from: '2026-10-21', id: newId() },
    });
    expect(third.previousSeriesId).toBe(next.id);
    expect((await october(client)).slice(-3)).toEqual([
      '10-15 10:00',
      '10-20 10:00',
      '10-22 12:00',
    ]);
  });

  it('can correct the new timing back to the day it was meant to start', async () => {
    const { client, next } = await withSplit();
    // Tue and Thu from Wed 14 Oct began on Thu 15. It was Wed and Fri all along.
    const fixed = await change(client, next.id, {
      rule: { freq: 'weekly', interval: 1, byDay: ['WE', 'FR'] },
      split: { from: '2026-10-14', id: newId() },
    });
    expect(fixed).toMatchObject({ id: next.id, startDate: '2026-10-14' });
    expect(await all(client)).toHaveLength(2);
  });

  it('archived before its new timing begins, drops that timing and keeps the past', async () => {
    const { client, physics } = await withPhysics();
    await cancel(client, physics.id, '2026-10-21');
    await change(client, physics.id, {
      startTime: '11:00',
      split: { from: '2026-10-14', id: newId() },
    });
    // Yesterday, as Archive sets it. Today is 12 Oct.
    const ended = await change(client, physics.id, { untilDate: '2026-10-11' });
    expect(ended).toMatchObject({ id: physics.id, untilDate: '2026-10-11', startTime: '10:00' });
    expect(await all(client)).toHaveLength(1);
    // What was said about later days waits, as after any last day.
    await change(client, physics.id, { untilDate: null });
    expect(await october(client)).toContain('10-21 10:00 x');
  });

  it('refuses a last day before a timing that has begun', async () => {
    const { client, physics } = await withPhysics();
    await change(client, physics.id, {
      startTime: '11:00',
      split: { from: '2026-10-07', id: newId() },
    });
    const response = await client.patch(`${SERIES}/${physics.id}`, { untilDate: '2026-10-06' });
    expect(response.status).toBe(422);
    expect((await json<Problem>(response)).errors?.[0]?.path).toBe('untilDate');
  });

  it('refuses to start a third timing before the second one began', async () => {
    const { client, next } = await withSplit();
    const response = await client.patch(`${SERIES}/${next.id}`, {
      startTime: '12:00',
      split: { from: '2026-10-08', id: newId() },
    });
    expect(response.status).toBe(422);
    expect((await json<Problem>(response)).errors?.[0]).toEqual({
      path: 'split.from',
      message: 'must be after 2026-10-13: the timing changed then',
    });
  });

  it('refuses a new first day: the pieces would no longer meet', async () => {
    const { client, next } = await withSplit();
    const response = await client.patch(`${SERIES}/${next.id}`, { startDate: '2026-10-20' });
    expect(response.status).toBe(422);
    expect((await json<Problem>(response)).errors?.[0]?.path).toBe('startDate');
  });

  it('has history when any piece does, and goes as one', async () => {
    const { client, physics, next } = await withSplit();
    const impact = await json<SeriesImpact>(await client.get(`${SERIES}/${next.id}/impact`));
    expect(impact.hasHistory).toBe(true);

    expect((await client.delete(`${SERIES}/${physics.id}`)).status).toBe(204);
    expect(await all(client)).toEqual([]);
    expect((await client.delete(`${SERIES}/${next.id}`)).status).toBe(404);
  });
});
