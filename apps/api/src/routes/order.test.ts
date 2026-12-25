import type { Problem, Project, ProjectList, Task, TaskList } from '@tasks/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { task } from '../db/schema.ts';
import { alice, bob, type Client, calendarTestApp, json, newId, signIn } from '../test/calendar.ts';
import { resetDatabase, testDb } from '../test/database.ts';

const PROJECTS = '/api/v1/projects';
const TASKS = '/api/v1/tasks';

beforeEach(() => resetDatabase());
afterEach(() => {
  vi.unstubAllGlobals();
});

const signedIn = () => signIn(calendarTestApp(), alice);

/** Adds tasks titled a, b, c, … and returns them in that order. */
async function addAll(client: Client, titles: string, projectId: string | null = null) {
  const added: Task[] = [];
  for (const title of titles) {
    added.push(await json<Task>(await client.post(TASKS, { id: newId(), title, projectId })));
  }
  return added as [Task, Task, Task, ...Task[]];
}
const make = async (client: Client, name: string) =>
  json<Project>(await client.post(PROJECTS, { id: newId(), name }));

const order = async (client: Client, projectId: string | null = null) =>
  (await json<TaskList>(await client.get(TASKS))).tasks
    .filter((t) => t.projectId === projectId)
    .map((t) => t.title)
    .join('');
const place = (client: Client, moved: Task, after: Task | null) =>
  client.patch(`${TASKS}/${moved.id}`, { after: after?.id ?? null });

describe('ordering tasks', () => {
  it('puts a task after another or first, and changes one row', async () => {
    const client = await signedIn();
    const [a, b, c] = await addAll(client, 'abcd');
    const keys = async () =>
      new Map((await testDb.select().from(task)).map((row) => [row.title, row.sortKey]));
    const before = await keys();

    expect(await json<Task>(await place(client, c, a))).toEqual(c);
    expect(await order(client)).toBe('acbd');
    const after = await keys();
    expect([...after].filter(([title, key]) => before.get(title) !== key)).toHaveLength(1);

    await place(client, b, null);
    expect(await order(client)).toBe('bacd');
    await place(client, b, null);
    expect(await order(client)).toBe('bacd');
    // Right behind the one it's already behind.
    await place(client, a, b);
    expect(await order(client)).toBe('bacd');
  });

  it('is first in its own list, wherever other lists are', async () => {
    const client = await signedIn();
    const pottery = await make(client, 'Pottery');
    await addAll(client, 'ab');
    const [, , z] = await addAll(client, 'xyz', pottery.id);
    await place(client, z, null);
    expect(await order(client, pottery.id)).toBe('zxy');
    expect(await order(client)).toBe('ab');
  });

  it('stays sorted after many moves into the same gap', async () => {
    const client = await signedIn();
    const [a, b, c] = await addAll(client, 'abc');
    for (let i = 0; i < 15; i++) {
      await place(client, i % 2 === 0 ? c : b, a);
    }
    expect(await order(client)).toBe('acb');
  });

  it('gives two moves at once one clear order', async () => {
    const client = await signedIn();
    const [a, b, c, d] = await addAll(client, 'abcd');
    await Promise.all([place(client, c, a), place(client, d as Task, a), place(client, b, null)]);
    const rows = await testDb.select().from(task);
    expect(new Set(rows.map((row) => row.sortKey)).size).toBe(4);
    expect(['bacd', 'badc']).toContain(await order(client));
  });

  it('brings a closed or deleted task back to its place', async () => {
    const client = await signedIn();
    const [a, b, c] = await addAll(client, 'abc');
    await client.patch(`${TASKS}/${b.id}`, { status: 'done' });
    await client.patch(`${TASKS}/${b.id}`, { status: 'open' });
    expect(await order(client)).toBe('abc');
    await client.delete(`${TASKS}/${b.id}`);
    await place(client, c, a);
    await client.post(`${TASKS}/${b.id}/restore`, {});
    expect(await order(client)).toBe('acb');
  });

  it('takes a place in the project it moves to', async () => {
    const client = await signedIn();
    const pottery = await make(client, 'Pottery');
    const [a, b] = await addAll(client, 'abc');
    const [x] = await addAll(client, 'xyz', pottery.id);
    await client.patch(`${TASKS}/${a.id}`, { projectId: pottery.id, after: x.id });
    expect(await order(client, pottery.id)).toBe('xayz');
    await client.patch(`${TASKS}/${b.id}`, { projectId: pottery.id, after: null });
    expect(await order(client, pottery.id)).toBe('bxayz');
  });

  it("refuses itself, a task of another list, a deleted one and someone else's", async () => {
    const test = calendarTestApp();
    const client = await signIn(test, alice);
    const other = await signIn(test, bob);
    const pottery = await make(client, 'Pottery');
    const [a, b] = await addAll(client, 'ab');
    const [x] = await addAll(client, 'x', pottery.id);
    const [his] = await addAll(other, 'h');
    await client.delete(`${TASKS}/${b.id}`);
    for (const anchor of [a, b, x, his]) {
      const response = await place(client, a, anchor);
      expect(response.status).toBe(422);
      expect((await json<Problem>(response)).errors?.[0]?.path).toBe('after');
    }
  });
});

it('orders projects the same way', async () => {
  const client = await signedIn();
  const [a, b, c] = [await make(client, 'a'), await make(client, 'b'), await make(client, 'c')];
  const names = async () =>
    (await json<ProjectList>(await client.get(PROJECTS))).projects.map((p) => p.name).join('');
  const patch = (id: string, after: string | null) => client.patch(`${PROJECTS}/${id}`, { after });

  expect((await patch(c.id, a.id)).status).toBe(200);
  expect(await names()).toBe('acb');
  await patch(b.id, null);
  expect(await names()).toBe('bac');
  expect((await patch(a.id, a.id)).status).toBe(422);
  expect((await patch(a.id, newId())).status).toBe(422);
  expect((await patch(newId(), null)).status).toBe(404);
});
