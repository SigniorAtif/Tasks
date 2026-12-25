import type { Problem, Project, ProjectList, Task, TaskList, Trash } from '@tasks/core';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { project, task } from '../db/schema.ts';
import { TEST_NOW } from '../test/app.ts';
import { alice, bob, type Client, calendarTestApp, json, newId, signIn } from '../test/calendar.ts';
import { resetDatabase, testDb } from '../test/database.ts';

const PROJECTS = '/api/v1/projects';
const TASKS = '/api/v1/tasks';
const TRASH = '/api/v1/trash';

beforeEach(() => resetDatabase());
afterEach(() => {
  vi.unstubAllGlobals();
});

const signedIn = () => signIn(calendarTestApp(), alice);

const make = async (client: Client, name: string) =>
  json<Project>(await client.post(PROJECTS, { id: newId(), name }));
const add = async (client: Client, title: string, projectId: string | null = null) =>
  json<Task>(await client.post(TASKS, { id: newId(), title, projectId }));
const titles = async (client: Client) =>
  (await json<TaskList>(await client.get(TASKS))).tasks.map((t) => t.title);
const names = async (client: Client) =>
  (await json<ProjectList>(await client.get(PROJECTS))).projects.map((p) => p.name);
const trash = async (client: Client) => json<Trash>(await client.get(TRASH));

/** As if it had been deleted this many days ago. */
async function age(table: typeof task | typeof project, id: string, days: number) {
  const deletedAt = new Date(TEST_NOW.getTime() - days * 86_400_000);
  await testDb.update(table).set({ deletedAt }).where(eq(table.id, id));
}

describe('a deleted task', () => {
  it('leaves the list and its project, and comes back where it was', async () => {
    const client = await signedIn();
    const pottery = await make(client, 'Pottery');
    const glaze = await add(client, 'Pick a glaze', pottery.id);
    await add(client, 'Fire the kiln', pottery.id);
    const path = `${TASKS}/${glaze.id}`;

    expect((await client.delete(path)).status).toBe(204);
    expect(await titles(client)).toEqual(['Fire the kiln']);
    const { projects } = await json<ProjectList>(await client.get(PROJECTS));
    expect(projects[0]?.taskCounts).toEqual({ open: 1, done: 0 });
    expect((await client.patch(path, { title: 'Mine' })).status).toBe(404);
    expect(await trash(client)).toEqual({
      projects: [],
      tasks: [
        {
          id: glaze.id,
          ref: 1,
          title: 'Pick a glaze',
          projectDeleted: false,
          deletedAt: TEST_NOW.toISOString(),
        },
      ],
    });

    const restored = await client.post(`${path}/restore`, {});
    expect(restored.status).toBe(200);
    expect(await restored.json()).toEqual(glaze);
    expect(await titles(client)).toEqual(['Pick a glaze', 'Fire the kiln']);
    expect(await trash(client)).toEqual({ projects: [], tasks: [] });
  });

  it('can be deleted and restored twice without harm', async () => {
    const client = await signedIn();
    const { id } = await add(client, 'Oil the bike');
    await client.delete(`${TASKS}/${id}`);
    await age(task, id, 3);
    expect((await client.delete(`${TASKS}/${id}`)).status).toBe(204);
    const [row] = await testDb.select().from(task);
    expect(row?.deletedAt).toEqual(new Date(TEST_NOW.getTime() - 3 * 86_400_000));
    for (const _ of [1, 2]) {
      expect((await client.post(`${TASKS}/${id}/restore`, {})).status).toBe(200);
    }
    expect((await client.delete(`${TASKS}/${newId()}`)).status).toBe(404);
    expect((await client.post(`${TASKS}/${newId()}/restore`, {})).status).toBe(404);
  });

  it('goes to the end of Misc if its project is deleted', async () => {
    const client = await signedIn();
    const pottery = await make(client, 'Pottery');
    const glaze = await add(client, 'Pick a glaze', pottery.id);
    await add(client, 'Oil the bike');
    await client.delete(`${TASKS}/${glaze.id}`);
    await age(task, glaze.id, 1);
    await client.delete(`${PROJECTS}/${pottery.id}`);

    expect((await trash(client)).tasks).toMatchObject([
      { title: 'Pick a glaze', projectDeleted: true },
    ]);
    const restored = await json<Task>(await client.post(`${TASKS}/${glaze.id}/restore`, {}));
    expect(restored).toEqual({ ...glaze, projectId: null });
    expect(await titles(client)).toEqual(['Oil the bike', 'Pick a glaze']);
  });
});

describe('a deleted project', () => {
  it('takes its tasks and brings exactly those back', async () => {
    const client = await signedIn();
    const pottery = await make(client, 'Pottery');
    await add(client, 'Pick a glaze', pottery.id);
    await add(client, 'Fire the kiln', pottery.id);
    const clay = await add(client, 'Buy clay', pottery.id);
    await add(client, 'Oil the bike');
    await client.delete(`${TASKS}/${clay.id}`);
    await age(task, clay.id, 1);

    expect((await client.delete(`${PROJECTS}/${pottery.id}`)).status).toBe(204);
    expect(await names(client)).toEqual([]);
    expect(await titles(client)).toEqual(['Oil the bike']);
    const deleted = await trash(client);
    expect(deleted.projects).toEqual([
      {
        id: pottery.id,
        name: 'Pottery',
        colorToken: pottery.colorToken,
        taskCount: 2,
        deletedAt: TEST_NOW.toISOString(),
      },
    ]);
    expect(deleted.tasks.map((t) => t.title)).toEqual(['Buy clay']);

    const restored = await client.post(`${PROJECTS}/${pottery.id}/restore`, {});
    expect(await json<Project>(restored)).toEqual({ ...pottery, taskCounts: { open: 2, done: 0 } });
    expect(await titles(client)).toEqual(['Pick a glaze', 'Fire the kiln', 'Oil the bike']);
    expect((await trash(client)).tasks.map((t) => t.title)).toEqual(['Buy clay']);
  });

  it("frees its name, and can't come back while that name is taken", async () => {
    const client = await signedIn();
    const first = await make(client, 'Pottery');
    await client.delete(`${PROJECTS}/${first.id}`);
    const second = await make(client, 'pottery');
    const refused = await client.post(`${PROJECTS}/${first.id}/restore`, {});
    expect(refused.status).toBe(422);
    expect((await json<Problem>(refused)).errors).toEqual([
      { path: 'name', message: 'is already used by another project' },
    ]);
    await client.patch(`${PROJECTS}/${second.id}`, { name: 'Clay' });
    expect((await client.post(`${PROJECTS}/${first.id}/restore`, {})).status).toBe(200);
  });

  it('takes no new tasks', async () => {
    const client = await signedIn();
    const { id } = await make(client, 'Pottery');
    const bike = await add(client, 'Oil the bike');
    await client.delete(`${PROJECTS}/${id}`);
    for (const response of [
      await client.post(TASKS, { id: newId(), title: 'Pick a glaze', projectId: id }),
      await client.patch(`${TASKS}/${bike.id}`, { projectId: id }),
    ]) {
      expect(response.status).toBe(422);
      expect((await json<Problem>(response)).errors?.[0]?.path).toBe('projectId');
    }
    expect((await client.patch(`${PROJECTS}/${id}`, { name: 'Clay' })).status).toBe(404);
  });
});

describe('after 30 days', () => {
  it("the next delete clears the user's own old rows, and nobody else's", async () => {
    const test = calendarTestApp();
    const asAlice = await signIn(test, alice);
    const asBob = await signIn(test, bob);
    const [old, recent, next] = [
      await add(asAlice, 'Old'),
      await add(asAlice, 'Recent'),
      await add(asAlice, 'Next'),
    ];
    const pottery = await make(asAlice, 'Pottery');
    const glaze = await add(asAlice, 'Pick a glaze', pottery.id);
    const his = await add(asBob, 'His');
    for (const id of [old.id, glaze.id, his.id]) await age(task, id, 31);
    await age(project, pottery.id, 31);
    await age(task, recent.id, 29);

    // Out of the list already, though the rows are still there.
    const listed = await trash(asAlice);
    expect(listed.tasks.map((t) => t.title)).toEqual(['Recent']);
    expect(listed.projects).toEqual([]);

    await asAlice.delete(`${TASKS}/${next.id}`);
    const left = await testDb.select({ title: task.title }).from(task);
    expect(left.map((t) => t.title).sort()).toEqual(['His', 'Next', 'Recent']);
    expect(await testDb.select().from(project)).toEqual([]);
  });
});

describe('two people', () => {
  it("bob can't delete, restore or see alice's rows", async () => {
    const test = calendarTestApp();
    const asAlice = await signIn(test, alice);
    const asBob = await signIn(test, bob);
    const hers = `${TASKS}/${(await add(asAlice, 'Pick a glaze')).id}`;
    const herProject = `${PROJECTS}/${(await make(asAlice, 'Pottery')).id}`;
    for (const path of [hers, herProject]) {
      expect((await asBob.delete(path)).status).toBe(404);
      await asAlice.delete(path);
      expect((await asBob.post(`${path}/restore`, {})).status).toBe(404);
    }
    expect(await trash(asBob)).toEqual({ projects: [], tasks: [] });
    expect((await trash(asAlice)).tasks).toHaveLength(1);
  });
});
