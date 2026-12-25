import type { Problem, Task, TaskList } from '@tasks/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checklistItem } from '../db/schema.ts';
import { withUser } from '../db/user-scope.ts';
import { alice, bob, type Client, calendarTestApp, json, newId, signIn } from '../test/calendar.ts';
import { apiDb, resetDatabase, testDb } from '../test/database.ts';

const TASKS = '/api/v1/tasks';

beforeEach(() => resetDatabase());
afterEach(() => {
  vi.unstubAllGlobals();
});

const signedIn = () => signIn(calendarTestApp(), alice);
const add = async (client: Client, title: string) =>
  json<Task>(await client.post(TASKS, { id: newId(), title }));
const addItem = (client: Client, task: Task, text: string, id = newId()) =>
  client.post(`${TASKS}/${task.id}/checklist`, { id, text });
const lines = (task: Task | undefined) =>
  task?.checklist.map(({ text, done }) => `${done ? 'x' : '-'} ${text}`);

describe('a checklist', () => {
  it('takes items in a row, and ticks, renames and removes them', async () => {
    const client = await signedIn();
    const kiln = await add(client, 'Fire the kiln');
    const other = await add(client, 'Oil the bike');
    expect(kiln.checklist).toEqual([]);
    for (const text of [' Load it ', 'Set the cone', 'Wait']) {
      expect((await addItem(client, kiln, text)).status).toBe(201);
    }
    await addItem(client, other, 'Find the oil');
    const listed = async () => (await json<TaskList>(await client.get(TASKS))).tasks;
    const task = (await listed())[0] as Task;
    expect(lines(task)).toEqual(['- Load it', '- Set the cone', '- Wait']);

    const item = (index: number) => `${TASKS}/${kiln.id}/checklist/${task.checklist[index]?.id}`;
    await client.patch(item(0), { done: true });
    const renamed = await json<Task>(await client.patch(item(1), { text: 'Set the timer' }));
    expect(lines(renamed)).toEqual(['x Load it', '- Set the timer', '- Wait']);
    const removed = await client.delete(item(2));
    expect(removed.status).toBe(200);
    expect(lines(await json<Task>(removed))).toEqual(['x Load it', '- Set the timer']);
    expect((await client.delete(item(2))).status).toBe(200);
    expect((await listed()).map(lines)).toEqual([
      ['x Load it', '- Set the timer'],
      ['- Find the oil'],
    ]);
  });

  it("doesn't finish the task when the last item is ticked", async () => {
    const client = await signedIn();
    const kiln = await add(client, 'Fire the kiln');
    const id = newId();
    await addItem(client, kiln, 'Load it', id);
    const ticked = await client.patch(`${TASKS}/${kiln.id}/checklist/${id}`, { done: true });
    expect(await json<Task>(ticked)).toMatchObject({ status: 'open', closedAt: null });
  });

  it('answers a repeated add with the same item', async () => {
    const client = await signedIn();
    const kiln = await add(client, 'Fire the kiln');
    const id = newId();
    const tries = await Promise.all([
      addItem(client, kiln, 'Load it', id),
      addItem(client, kiln, 'Load it', id),
    ]);
    expect(tries.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(await testDb.select().from(checklistItem)).toHaveLength(1);
    // The same id in another task isn't a retry.
    const other = await add(client, 'Oil the bike');
    expect((await addItem(client, other, 'Load it', id)).status).toBe(409);
  });

  it('holds 100 items, also when two come at once', async () => {
    const client = await signedIn();
    const kiln = await add(client, 'Fire the kiln');
    await testDb.insert(checklistItem).values(
      Array.from({ length: 99 }, (_, i) => ({
        userId: client.userId,
        taskId: kiln.id,
        text: `Step ${i}`,
      })),
    );
    const both = await Promise.all([addItem(client, kiln, 'One'), addItem(client, kiln, 'Two')]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 422]);
    const refused = both.find((r) => r.status === 422) as Response;
    expect((await json<Problem>(refused)).errors).toEqual([
      { path: 'text', message: 'a checklist holds up to 100 items' },
    ]);
  });

  it('refuses an empty or endless text', async () => {
    const client = await signedIn();
    const kiln = await add(client, 'Fire the kiln');
    const id = newId();
    await addItem(client, kiln, 'Load it', id);
    for (const text of [' ', 'x'.repeat(301)]) {
      expect((await addItem(client, kiln, text)).status).toBe(422);
      const path = `${TASKS}/${kiln.id}/checklist/${id}`;
      expect((await client.patch(path, { text })).status).toBe(422);
    }
  });

  it('comes back with a deleted task', async () => {
    const client = await signedIn();
    const kiln = await add(client, 'Fire the kiln');
    const id = newId();
    const full = await json<Task>(await addItem(client, kiln, 'Load it', id));
    const path = `${TASKS}/${kiln.id}`;
    await client.delete(path);
    expect((await addItem(client, kiln, 'Wait')).status).toBe(404);
    expect((await client.patch(`${path}/checklist/${id}`, { done: true })).status).toBe(404);
    expect(await json<Task>(await client.post(`${path}/restore`, {}))).toEqual(full);
  });
});

describe('two people', () => {
  it("bob can't reach alice's items, and row-level security hides them", async () => {
    const test = calendarTestApp();
    const asAlice = await signIn(test, alice);
    const asBob = await signIn(test, bob);
    const kiln = await add(asAlice, 'Fire the kiln');
    const his = await add(asBob, 'Oil the bike');
    const id = newId();
    await addItem(asAlice, kiln, 'Load it', id);

    expect((await addItem(asBob, kiln, 'Mine')).status).toBe(404);
    for (const task of [kiln, his]) {
      const path = `${TASKS}/${task.id}/checklist/${id}`;
      expect((await asBob.patch(path, { done: true })).status).toBe(404);
      await asBob.delete(path);
    }
    await withUser(apiDb, asBob.userId, async ({ tx }) => {
      expect(await tx.select().from(checklistItem)).toEqual([]);
      expect(await tx.update(checklistItem).set({ done: true }).returning()).toEqual([]);
      expect(await tx.delete(checklistItem).returning()).toEqual([]);
    });
    const forAlice = { userId: asAlice.userId, taskId: kiln.id, text: 'Mine' };
    await expect(
      withUser(apiDb, asBob.userId, ({ tx }) => tx.insert(checklistItem).values(forAlice)),
    ).rejects.toMatchObject({ cause: { code: '42501' } });
    expect(await testDb.select().from(checklistItem)).toMatchObject([
      { text: 'Load it', done: false },
    ]);
  });
});
