// Holidays and "I'm away" days over HTTP (D-026, ADR v0.3b).

import type {
  CalendarResponse,
  CreateDaysOff,
  DaysOffEffect,
  DaysOffList,
  Occurrence,
  Problem,
  ScheduleGroup,
  Series,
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

const DAYS_OFF = '/api/v1/days-off';

beforeEach(() => resetDatabase());
afterEach(() => {
  vi.unstubAllGlobals();
});

/** A lecture every day in a group that observes holidays, and a run every day in one that doesn't. */
async function withClasses() {
  const client = await signIn(calendarTestApp(), alice);
  const addGroup = async (fields: Parameters<typeof groupBody>[0]) =>
    json<ScheduleGroup>(await client.post('/api/v1/groups', groupBody(fields)));
  const classes = await addGroup({});
  const health = await addGroup({ name: 'Health', attendance: false, untilDate: null });
  const add = async (groupId: string, title: string) =>
    json<Series>(
      await client.post(
        '/api/v1/series',
        seriesBody(groupId, {
          title,
          rule: { freq: 'daily', interval: 1 },
          startDate: '2026-10-01',
        }),
      ),
    );
  return {
    client,
    health,
    lecture: await add(classes.id, 'Lecture'),
    run: await add(health.id, 'Run'),
  };
}

const diwali = (fields: Partial<CreateDaysOff> = {}): CreateDaysOff => ({
  batchId: newId(),
  from: '2026-11-07',
  to: '2026-11-09',
  effect: 'not_held',
  label: 'Diwali',
  ...fields,
});

/** What's cancelled from 6 to 10 Nov: `11-07 Lecture not_held Diwali`. */
async function cancelled(client: Client): Promise<string[]> {
  const { occurrences } = await json<CalendarResponse>(
    await client.get('/api/v1/calendar?from=2026-11-06&to=2026-11-10'),
  );
  return occurrences
    .filter((o) => o.status === 'cancelled')
    .map((o) => [o.date.slice(5), o.title, o.cancelReason, o.holidayLabel].join(' '))
    .sort();
}

const listed = async (client: Client) =>
  (await json<DaysOffList>(await client.get(DAYS_OFF))).daysOff;

describe('days off', () => {
  it('a holiday cancels only groups that observe holidays, as not held', async () => {
    const { client, health } = await withClasses();
    // Left out when a group is made, it follows attendance.
    expect(health.observesHolidays).toBe(false);
    expect((await client.post(DAYS_OFF, diwali())).status).toBe(201);
    expect(await cancelled(client)).toEqual([
      '11-07 Lecture not_held Diwali',
      '11-08 Lecture not_held Diwali',
      '11-09 Lecture not_held Diwali',
    ]);
  });

  it('"I\'m away" cancels everything, as skipped', async () => {
    const { client } = await withClasses();
    await client.post(
      DAYS_OFF,
      diwali({ to: '2026-11-07', effect: 'skipped', label: 'Trip home' }),
    );
    expect(await cancelled(client)).toEqual([
      '11-07 Lecture skipped Trip home',
      '11-07 Run skipped Trip home',
    ]);
  });

  it('come with the calendar, for the day headers', async () => {
    const { client } = await withClasses();
    await client.post(DAYS_OFF, diwali());
    const { daysOff } = await json<CalendarResponse>(
      await client.get('/api/v1/calendar?from=2026-11-09&to=2026-11-15'),
    );
    expect(daysOff).toMatchObject([{ day: '2026-11-09', effect: 'not_held', label: 'Diwali' }]);
  });

  it('previews what they would cancel, and what stays, and writes nothing', async () => {
    const { client, lecture } = await withClasses();
    await client.patch(`/api/v1/occurrences/${lecture.id}/2026-11-08`, {
      status: 'cancelled',
      cancelReason: 'skipped',
    });
    const preview = await json<DaysOffEffect>(
      await client.get(`${DAYS_OFF}/preview?from=2026-11-07&to=2026-11-09&effect=not_held`),
    );
    expect(preview).toEqual({ cancels: 2, stays: [] });
    expect(await listed(client)).toEqual([]);
  });

  it('the same batch again replaces it', async () => {
    const { client } = await withClasses();
    const batch = diwali();
    await client.post(DAYS_OFF, batch);
    await client.post(DAYS_OFF, { ...batch, to: '2026-11-08' });
    expect((await listed(client)).map((d) => d.day)).toEqual(['2026-11-07', '2026-11-08']);
  });

  it('a preview leaves out what the batch itself already saved', async () => {
    const { client } = await withClasses();
    const batch = diwali();
    await client.post(DAYS_OFF, batch);
    const ask = `${DAYS_OFF}/preview?from=2026-11-07&to=2026-11-09&effect=not_held`;
    expect(await json<DaysOffEffect>(await client.get(ask))).toMatchObject({ cancels: 0 });
    const own = `${ask}&batchId=${batch.batchId}`;
    expect(await json<DaysOffEffect>(await client.get(own))).toMatchObject({ cancels: 3 });
  });

  it('two saves of one batch at once leave one batch', async () => {
    const { client } = await withClasses();
    const batch = diwali();
    const saves = await Promise.all([1, 2, 3].map(() => client.post(DAYS_OFF, batch)));
    expect(saves.map((response) => response.status)).toEqual([201, 201, 201]);
    expect(await listed(client)).toHaveLength(3);
  });

  it('removes one day, then the rest', async () => {
    const { client } = await withClasses();
    const batch = diwali();
    await client.post(DAYS_OFF, batch);
    expect((await client.delete(`${DAYS_OFF}/${batch.batchId}/2026-11-08`)).status).toBe(204);
    expect((await listed(client)).map((d) => d.day)).toEqual(['2026-11-07', '2026-11-09']);
    expect((await client.delete(`${DAYS_OFF}/${batch.batchId}`)).status).toBe(204);
    expect(await cancelled(client)).toEqual([]);
    expect((await client.delete(`${DAYS_OFF}/${batch.batchId}`)).status).toBe(404);
  });

  it('refuses days in the wrong order, and too many', async () => {
    const { client } = await withClasses();
    for (const to of ['2026-11-06', '2027-11-07']) {
      const response = await client.post(DAYS_OFF, diwali({ to }));
      expect(response.status).toBe(422);
      expect((await json<Problem>(response)).errors?.map((e) => e.path)).toEqual(['to']);
    }
  });

  it("never shows or removes someone else's, even with the same batch id", async () => {
    const { client } = await withClasses();
    const batch = diwali();
    await client.post(DAYS_OFF, batch);
    const stranger = await signIn(calendarTestApp(), bob);
    expect(await listed(stranger)).toEqual([]);
    expect((await stranger.delete(`${DAYS_OFF}/${batch.batchId}`)).status).toBe(404);
    expect((await stranger.post(DAYS_OFF, batch)).status).toBe(201);
    expect(await listed(client)).toHaveLength(3);
  });
});

describe('what was said by hand beats a day off', () => {
  const RESTORE = { status: null, cancelReason: null };

  it('Restore sticks, also once the day off is gone', async () => {
    const { client, lecture } = await withClasses();
    const batch = diwali();
    await client.post(DAYS_OFF, batch);
    const restored = await json<Occurrence>(
      await client.patch(`/api/v1/occurrences/${lecture.id}/2026-11-08`, RESTORE),
    );
    expect(restored).toMatchObject({ status: 'scheduled', holidayLabel: null });
    expect(await cancelled(client)).toEqual([
      '11-07 Lecture not_held Diwali',
      '11-09 Lecture not_held Diwali',
    ]);
    const { stays } = await json<DaysOffEffect>(
      await client.get(`${DAYS_OFF}/preview?from=2026-11-07&to=2026-11-09&effect=skipped`),
    );
    expect(stays.map((o) => `${o.date} ${o.title}`)).toEqual(['2026-11-08 Lecture']);
    await client.delete(`${DAYS_OFF}/${batch.batchId}`);
    expect(await cancelled(client)).toEqual([]);
  });

  it('a cancel keeps its reason under a day off, and after it', async () => {
    const { client, lecture } = await withClasses();
    await client.patch(`/api/v1/occurrences/${lecture.id}/2026-11-08`, {
      status: 'cancelled',
      cancelReason: 'skipped',
    });
    const batch = diwali({ from: '2026-11-08', to: '2026-11-08' });
    await client.post(DAYS_OFF, batch);
    expect(await cancelled(client)).toEqual(['11-08 Lecture skipped ']);
    await client.delete(`${DAYS_OFF}/${batch.batchId}`);
    expect(await cancelled(client)).toEqual(['11-08 Lecture skipped ']);
  });

  it('Restore off a day off still leaves nothing behind', async () => {
    const { client, lecture } = await withClasses();
    const at = `/api/v1/occurrences/${lecture.id}/2026-11-08`;
    await client.patch(at, { status: 'cancelled', cancelReason: 'skipped' });
    await client.patch(at, RESTORE);
    // A day off added later cancels it: there's no "it's on" from before.
    await client.post(DAYS_OFF, diwali({ from: '2026-11-08', to: '2026-11-08' }));
    expect(await cancelled(client)).toEqual(['11-08 Lecture not_held Diwali']);
  });
});
