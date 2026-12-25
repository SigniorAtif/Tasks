// The semester swap and the clash check over HTTP (ADR v0.3b).

import type {
  ClashList,
  CreateSeries,
  Problem,
  ScheduleGroup,
  Series,
  SeriesList,
  SwapGroup,
  SwapPreview,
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

const GROUPS = '/api/v1/groups';
const SERIES = '/api/v1/series';

beforeEach(() => resetDatabase());
afterEach(() => {
  vi.unstubAllGlobals();
});

async function add(client: Client, groupId: string | null, fields: Partial<CreateSeries>) {
  const response = await client.post(SERIES, seriesBody(groupId, fields));
  expect(response.status).toBe(201);
  return json<Series>(response);
}

const RUN: Partial<CreateSeries> = {
  title: 'Run',
  colorToken: 'teal',
  rule: { freq: 'daily', interval: 1 },
  startTime: '18:00',
  durationMin: 30,
};
const LAB: Partial<CreateSeries> = {
  title: 'Chem Lab',
  rule: { freq: 'weekly', interval: 1, byDay: ['TH'] },
  startTime: '17:00',
  durationMin: 120,
};

/** Sem 3 with a lecture and a lab, ending 27 Nov, and a daily run in no group. Today is Mon 12 Oct. */
async function semester() {
  const client = await signIn(calendarTestApp(), alice);
  const group = await json<ScheduleGroup>(
    await client.post(
      GROUPS,
      groupBody({ colorToken: 'amber', attendanceTrackingFrom: '2026-08-01' }),
    ),
  );
  const lecture = await add(client, group.id, {});
  const lab = await add(client, group.id, LAB);
  const run = await add(client, null, RUN);
  return { client, group, lecture, lab, run };
}

const swapTo = (fields: Partial<SwapGroup> = {}): SwapGroup => ({
  id: newId(),
  name: 'Classes · Sem 4 (sample)',
  startsOn: '2027-01-04',
  ...fields,
});

async function classesOf(client: Client, groupId: string): Promise<Series[]> {
  const { series } = await json<SeriesList>(await client.get(SERIES));
  return series.filter((s) => s.groupId === groupId).sort((a, b) => (a.title < b.title ? -1 : 1));
}

describe('starting the next semester', () => {
  it('copies the classes and the settings, and leaves the past behind', async () => {
    const { client, group, lecture } = await semester();
    await client.patch(`${SERIES}/${lecture.id}`, { untilDate: '2026-11-20' });
    await client.patch(`/api/v1/occurrences/${lecture.id}/2026-10-14`, {
      status: 'cancelled',
      cancelReason: 'skipped',
    });
    await add(client, group.id, {
      title: 'Exam',
      rule: { freq: 'once' },
      startDate: '2026-11-23',
      untilDate: '2026-11-23',
    });

    const swap = swapTo();
    const response = await client.post(`${GROUPS}/${group.id}/swap`, swap);
    expect(response.status).toBe(201);
    expect(response.headers.get('location')).toBe(`${GROUPS}/${swap.id}`);
    expect(await json<ScheduleGroup>(response)).toMatchObject({
      name: swap.name,
      colorToken: 'amber',
      attendance: true,
      observesHolidays: true,
      untilDate: null,
      attendanceTrackingFrom: null,
    });

    const copies = await classesOf(client, swap.id);
    expect(copies.map((s) => s.title)).toEqual(['Chem Lab', 'Data Structures']);
    expect(copies[1]).toMatchObject({
      location: lecture.location,
      rule: lecture.rule,
      startTime: '08:00',
      startDate: '2027-01-04',
      untilDate: null,
      previousSeriesId: null,
    });
    // The old semester is as it was.
    expect(await classesOf(client, group.id)).toHaveLength(3);
  });

  it('copies a class whose timing changed once, as it is now', async () => {
    const { client, group, lab } = await semester();
    await client.patch(`${SERIES}/${lab.id}`, {
      startTime: '15:00',
      split: { from: '2026-10-15', id: newId() },
    });
    const swap = swapTo();
    await client.post(`${GROUPS}/${group.id}/swap`, swap);
    const copies = await classesOf(client, swap.id);
    expect(copies.map((s) => [s.title, s.startTime])).toEqual([
      ['Chem Lab', '15:00'],
      ['Data Structures', '08:00'],
    ]);
  });

  it('ends the old group in the same step, when asked', async () => {
    const { client, group } = await semester();
    await client.post(`${GROUPS}/${group.id}/swap`, swapTo({ lastDay: '2027-01-03' }));
    const old = await json<ScheduleGroup>(await client.get(`${GROUPS}/${group.id}`));
    expect(old.untilDate).toBe('2027-01-03');
  });

  it('sent again makes nothing new, and takes in what was corrected in between', async () => {
    const { client, group } = await semester();
    const swap = swapTo();
    await client.post(`${GROUPS}/${group.id}/swap`, swap);
    expect((await client.post(`${GROUPS}/${group.id}/swap`, swap)).status).toBe(200);
    expect(await classesOf(client, swap.id)).toHaveLength(2);
    const later = { ...swap, name: 'Sem 4', startsOn: '2027-01-11', lastDay: '2027-01-10' };
    const again = await client.post(`${GROUPS}/${group.id}/swap`, later);
    expect(await json<ScheduleGroup>(again)).toMatchObject({ id: swap.id, name: 'Sem 4' });
    const copies = await classesOf(client, swap.id);
    expect(copies.map((s) => s.startDate)).toEqual(['2027-01-11', '2027-01-11']);
    const old = async () => json<ScheduleGroup>(await client.get(`${GROUPS}/${group.id}`));
    expect((await old()).untilDate).toBe('2027-01-10');
    await client.post(`${GROUPS}/${group.id}/swap`, { ...later, lastDay: group.untilDate });
    expect((await old()).untilDate).toBe(group.untilDate);
  });

  it('makes a group with no classes from one with none', async () => {
    const { client } = await semester();
    const empty = groupBody({ name: 'Empty' });
    await client.post(GROUPS, empty);
    expect((await client.post(`${GROUPS}/${empty.id}/swap`, swapTo())).status).toBe(201);
  });

  it("says no such group for someone else's, and names a bad date", async () => {
    const { client, group } = await semester();
    const stranger = await signIn(calendarTestApp(), bob);
    expect((await stranger.post(`${GROUPS}/${group.id}/swap`, swapTo())).status).toBe(404);
    expect((await stranger.get(`${GROUPS}/${group.id}/swap?startsOn=2027-01-04`)).status).toBe(404);
    const bad = await client.get(`${GROUPS}/${group.id}/swap?startsOn=soon`);
    expect(bad.status).toBe(422);
    expect((await json<Problem>(bad)).errors?.[0]?.path).toBe('startsOn');
  });

  it('previews what it makes and what overlaps, and writes nothing', async () => {
    const { client, group } = await semester();
    await add(client, group.id, {
      title: 'Exam',
      rule: { freq: 'once' },
      startDate: '2026-11-23',
      untilDate: '2026-11-23',
    });
    const preview = await json<SwapPreview>(
      await client.get(`${GROUPS}/${group.id}/swap?startsOn=2027-01-04`),
    );
    expect(preview).toMatchObject({ classes: 2, oneOffs: 1 });
    // The lab is over the run every Thursday for 16 weeks. The old group ends in
    // November, and even with no last day it isn't a clash.
    expect(preview.clashes).toHaveLength(1);
    expect(preview.clashes[0]).toMatchObject({
      occurrence: { title: 'Chem Lab', date: '2027-01-07' },
      other: { title: 'Run' },
      count: 16,
    });
    await client.patch(`${GROUPS}/${group.id}`, { untilDate: null });
    const alongside = await json<SwapPreview>(
      await client.get(`${GROUPS}/${group.id}/swap?startsOn=2027-01-04`),
    );
    expect(alongside.clashes).toHaveLength(1);
    expect((await json<SeriesList>(await client.get(SERIES))).series).toHaveLength(4);
  });
});

describe('GET /api/v1/series/:id/clashes', () => {
  const clashesOf = async (client: Client, id: string) =>
    (await json<ClashList>(await client.get(`${SERIES}/${id}/clashes`))).clashes;

  it('names the other class, how often, and from when', async () => {
    const { client, lab, run, lecture } = await semester();
    const [clash, ...rest] = await clashesOf(client, lab.id);
    expect(rest).toEqual([]);
    // Thursdays from this week to the group's last one, 26 Nov.
    expect(clash).toMatchObject({
      occurrence: { seriesId: lab.id, date: '2026-10-15' },
      other: { seriesId: run.id },
      count: 7,
    });
    expect(await clashesOf(client, lecture.id)).toEqual([]);
  });

  it("doesn't count a cancelled one", async () => {
    const { client, lab } = await semester();
    await client.patch(`/api/v1/occurrences/${lab.id}/2026-10-15`, {
      status: 'cancelled',
      cancelReason: 'not_held',
    });
    expect((await clashesOf(client, lab.id))[0]).toMatchObject({
      occurrence: { date: '2026-10-22' },
      count: 6,
    });
  });

  it("is a 404 for someone else's class", async () => {
    const { lab } = await semester();
    const stranger = await signIn(calendarTestApp(), bob);
    expect((await stranger.get(`${SERIES}/${lab.id}/clashes`)).status).toBe(404);
  });
});
