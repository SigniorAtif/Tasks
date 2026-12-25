import type { Problem, Task, TaskList } from '@tasks/core';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { task, taskCounter } from '../db/schema.ts';
import { withUser } from '../db/user-scope.ts';
import { TEST_NOW } from '../test/app.ts';
import { alice, bob, type Client, calendarTestApp, json, newId, signIn } from '../test/calendar.ts';
import { apiDb, resetDatabase, testDb } from '../test/database.ts';

const TASKS = '/api/v1/tasks';

beforeEach(() => resetDatabase());
afterEach(() => {
  vi.unstubAllGlobals();
});

const signedIn = () => signIn(calendarTestApp(), alice);

async function add(client: Client, title: string): Promise<Task> {
  const response = await client.post(TASKS, { id: newId(), title });
  expect(response.status).toBe(201);
  return json<Task>(response);
}

const change = async (client: Client, id: string, body: unknown) =>
  json<Task>(await client.patch(`${TASKS}/${id}`, body));

const list = async (client: Client) => (await json<TaskList>(await client.get(TASKS))).tasks;

describe('POST /api/v1/tasks', () => {
  it('adds an open task at the end, numbered from 1', async () => {
    const client = await signedIn();
    const id = newId();
    const response = await client.post(TASKS, { id, title: '  Buy a notebook ' });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      id,
      ref: 1,
      projectId: null,
      notes: null,
      dueDate: null,
      estimateMinutes: null,
      checklist: [],
      title: 'Buy a notebook',
      status: 'open',
      closedAt: null,
    } satisfies Task);

    await add(client, 'Oil the bike');
    await add(client, 'Call the dentist');
    expect((await list(client)).map((t) => [t.ref, t.title])).toEqual([
      [1, 'Buy a notebook'],
      [2, 'Oil the bike'],
      [3, 'Call the dentist'],
    ]);
  });

  it('takes an estimate along', async () => {
    const client = await signedIn();
    const body = { id: newId(), title: 'Oil the bike', estimateMinutes: 90 };
    expect((await json<Task>(await client.post(TASKS, body))).estimateMinutes).toBe(90);
    const wrong = await client.post(TASKS, { ...body, id: newId(), estimateMinutes: 0 });
    expect(wrong.status).toBe(422);
  });

  it('answers a repeated create with the same task, and uses no second number', async () => {
    const client = await signedIn();
    const body = { id: newId(), title: 'Buy a notebook' };
    const first = await json<Task>(await client.post(TASKS, body));
    const again = await client.post(TASKS, { ...body, title: 'Something else' });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(first);
    expect((await add(client, 'Oil the bike')).ref).toBe(2);
  });

  it('gives tasks added at once different numbers and one clear order', async () => {
    const client = await signedIn();
    // The first task ever is part of the race: the counter row doesn't exist yet.
    const added = await Promise.all(
      Array.from({ length: 8 }, (_, i) => add(client, `Task ${i + 1}`)),
    );
    expect(added.map((t) => t.ref).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const rows = await testDb.select().from(task);
    expect(new Set(rows.map((r) => r.sortKey)).size).toBe(8);
  });

  it('makes one task of the same create sent twice at once', async () => {
    const client = await signedIn();
    const body = { id: newId(), title: 'Buy a notebook' };
    const [a, b] = await Promise.all([client.post(TASKS, body), client.post(TASKS, body)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(await b.json()).toEqual(await a.json());
    expect((await add(client, 'Oil the bike')).ref).toBe(2);
  });

  it('refuses an empty or endless title, naming the field', async () => {
    const client = await signedIn();
    for (const title of ['   ', 'x'.repeat(301), undefined]) {
      const response = await client.post(TASKS, { id: newId(), title });
      expect(response.status).toBe(422);
      expect((await json<Problem>(response)).errors?.[0]?.path).toBe('title');
    }
  });
});

describe('PATCH /api/v1/tasks/:id', () => {
  it('finishes a task and opens it again, in its old place', async () => {
    const client = await signedIn();
    const first = await add(client, 'Buy a notebook');
    await add(client, 'Oil the bike');

    expect(await change(client, first.id, { status: 'done' })).toEqual({
      ...first,
      status: 'done',
      closedAt: TEST_NOW.toISOString(),
    });
    expect(await change(client, first.id, { status: 'open' })).toEqual(first);
    expect((await list(client)).map((t) => t.ref)).toEqual([1, 2]);
  });

  it('keeps the first closing time when the same tick arrives twice', async () => {
    const client = await signedIn();
    const { id } = await add(client, 'Buy a notebook');
    const before = new Date('2026-10-11T09:00:00Z');
    await testDb.update(task).set({ status: 'done', closedAt: before }).where(eq(task.id, id));

    expect((await change(client, id, { status: 'done' })).closedAt).toBe(before.toISOString());
    // Deciding it was dropped after all is a new decision, with its own time.
    expect(await change(client, id, { status: 'dropped' })).toMatchObject({
      status: 'dropped',
      closedAt: TEST_NOW.toISOString(),
    });
  });

  it('renames a task, and an empty change changes nothing', async () => {
    const client = await signedIn();
    const { id } = await add(client, 'Buy a notebok');
    const renamed = await change(client, id, { title: 'Buy a notebook' });
    expect(renamed.title).toBe('Buy a notebook');
    expect(await change(client, id, {})).toEqual(renamed);
  });

  it('answers 404 for a task that is not there', async () => {
    const client = await signedIn();
    for (const id of [newId(), 'nonsense']) {
      expect((await client.patch(`${TASKS}/${id}`, { status: 'done' })).status).toBe(404);
    }
  });
});

describe('GET /api/v1/tasks', () => {
  it('leaves out what was closed more than seven days before today', async () => {
    const client = await signedIn();
    // "Now" is Monday 12 October, 10:00 in Kolkata, where the day starts at midnight:
    // Monday 5 October began at 18:30 UTC on the 4th.
    const closed = async (title: string, status: 'done' | 'dropped', at: string) => {
      const { id } = await add(client, title);
      await testDb
        .update(task)
        .set({ status, closedAt: new Date(at) })
        .where(eq(task.id, id));
    };
    await closed('Just inside', 'done', '2026-10-04T18:30:00Z');
    await closed('Just outside', 'done', '2026-10-04T18:29:59Z');
    await closed('Dropped long ago', 'dropped', '2026-09-01T09:00:00Z');
    await add(client, 'Still open');
    expect((await list(client)).map((t) => t.title)).toEqual(['Just inside', 'Still open']);
  });
});

describe('the details of a task', () => {
  it('can each be set and cleared', async () => {
    const client = await signedIn();
    const created = await add(client, 'Buy a notebook');
    const path = `${TASKS}/${created.id}`;
    const details = { notes: 'Squared paper\n\nA5', dueDate: '2026-11-06', estimateMinutes: 90 };
    expect(await json<Task>(await client.patch(path, details))).toEqual({ ...created, ...details });
    const cleared = { notes: '  ', dueDate: null, estimateMinutes: null };
    expect(await json<Task>(await client.patch(path, cleared))).toEqual(created);
  });

  it.each([
    ['notes', 'x'.repeat(5_001)],
    ['dueDate', '2026-02-30'],
    ['estimateMinutes', 0],
    ['estimateMinutes', 10_001],
    ['estimateMinutes', 1.5],
  ])('refuses a %s of %j', async (field, value) => {
    const client = await signedIn();
    const { id } = await add(client, 'Buy a notebook');
    const response = await client.patch(`${TASKS}/${id}`, { [field]: value });
    expect(response.status).toBe(422);
    expect((await json<Problem>(response)).errors?.[0]?.path).toBe(field);
  });
});

describe('two people', () => {
  it("bob can't see, change or number after alice's tasks", async () => {
    const test = calendarTestApp();
    const asAlice = await signIn(test, alice);
    const asBob = await signIn(test, bob);
    const hers = await add(asAlice, 'Buy a notebook');

    expect(await list(asBob)).toEqual([]);
    expect((await asBob.patch(`${TASKS}/${hers.id}`, { status: 'done' })).status).toBe(404);
    // Her id is taken, and he learns nothing about whose it is.
    expect((await asBob.post(TASKS, { id: hers.id, title: 'Mine' })).status).toBe(409);
    // The refused create used no number.
    expect((await add(asBob, 'Oil the bike')).ref).toBe(1);
    expect(await list(asAlice)).toEqual([hers]);
  });

  it('row-level security hides the rows from a query that forgets the user', async () => {
    const test = calendarTestApp();
    const asAlice = await signIn(test, alice);
    const asBob = await signIn(test, bob);
    await add(asAlice, 'Buy a notebook');

    await withUser(apiDb, asBob.userId, async ({ tx }) => {
      expect(await tx.select().from(task)).toEqual([]);
      expect(await tx.select().from(taskCounter)).toEqual([]);
      expect(await tx.update(task).set({ title: 'Mine' }).returning()).toEqual([]);
      expect(await tx.delete(task).returning()).toEqual([]);
    });
    // Nor can he write a row in her name.
    await expect(
      withUser(apiDb, asBob.userId, ({ tx }) =>
        tx.insert(task).values({ userId: asAlice.userId, ref: 9, title: 'Hers', sortKey: 'a9' }),
      ),
    ).rejects.toMatchObject({ cause: { code: '42501' } });
  });
});
