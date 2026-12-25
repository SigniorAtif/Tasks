import type { Problem, Project, ProjectList, Task, TaskList } from '@tasks/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { project, task } from '../db/schema.ts';
import { withUser } from '../db/user-scope.ts';
import { TEST_NOW } from '../test/app.ts';
import { alice, bob, type Client, calendarTestApp, json, newId, signIn } from '../test/calendar.ts';
import { apiDb, resetDatabase, testDb } from '../test/database.ts';

const PROJECTS = '/api/v1/projects';
const TASKS = '/api/v1/tasks';

beforeEach(() => resetDatabase());
afterEach(() => {
  vi.unstubAllGlobals();
});

const signedIn = () => signIn(calendarTestApp(), alice);

async function make(client: Client, name: string): Promise<Project> {
  const response = await client.post(PROJECTS, { id: newId(), name });
  expect(response.status).toBe(201);
  return json<Project>(response);
}

async function add(client: Client, title: string, projectId: string | null = null): Promise<Task> {
  const response = await client.post(TASKS, { id: newId(), title, projectId });
  expect(response.status).toBe(201);
  return json<Task>(response);
}

const list = async (client: Client) =>
  (await json<ProjectList>(await client.get(PROJECTS))).projects;
const tasks = async (client: Client) => (await json<TaskList>(await client.get(TASKS))).tasks;

async function expectNameProblem(response: Response) {
  expect(response.status).toBe(422);
  expect((await json<Problem>(response)).errors).toEqual([
    { path: 'name', message: 'is already used by another project' },
  ]);
}

describe('/api/v1/projects', () => {
  it('adds a project at the end, and lists it with its tasks counted', async () => {
    const client = await signedIn();
    const id = newId();
    const response = await client.post(PROJECTS, { id, name: ' Pottery ', colorToken: 'teal' });
    expect(response.status).toBe(201);
    const pottery: Project = {
      id,
      name: 'Pottery',
      colorToken: 'teal',
      archivedAt: null,
      taskCounts: { open: 0, done: 0 },
    };
    expect(await response.json()).toEqual(pottery);
    const bike = await make(client, 'Bike');

    const glaze = await add(client, 'Pick a glaze', id);
    const clay = await add(client, 'Buy clay', id);
    await add(client, 'Fire the kiln', id);
    await add(client, 'Buy a notebook');
    await client.patch(`${TASKS}/${glaze.id}`, { status: 'done' });
    await client.patch(`${TASKS}/${clay.id}`, { status: 'dropped' });
    expect(await list(client)).toEqual([{ ...pottery, taskCounts: { open: 1, done: 1 } }, bike]);
  });

  it('answers a repeated create with the same project', async () => {
    const client = await signedIn();
    const body = { id: newId(), name: 'Pottery' };
    const first = await json<Project>(await client.post(PROJECTS, body));
    const again = await client.post(PROJECTS, body);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(first);
  });

  it('refuses a name another active project has, whatever the capitals', async () => {
    const client = await signedIn();
    await make(client, 'Pottery');
    const bike = await make(client, 'Bike');
    await expectNameProblem(await client.post(PROJECTS, { id: newId(), name: 'POTTERY' }));
    await expectNameProblem(await client.patch(`${PROJECTS}/${bike.id}`, { name: 'pottery' }));
    // Its own name in other capitals is fine.
    const renamed = await client.patch(`${PROJECTS}/${bike.id}`, { name: 'BIKE' });
    expect((await json<Project>(renamed)).name).toBe('BIKE');
  });

  it('archives and brings back, and touches no task', async () => {
    const client = await signedIn();
    const pottery = await make(client, 'Pottery');
    await add(client, 'Pick a glaze', pottery.id);
    const before = await testDb.select().from(task);
    const path = `${PROJECTS}/${pottery.id}`;

    const archived = await json<Project>(await client.patch(path, { archived: true }));
    expect(archived.archivedAt).toBe(TEST_NOW.toISOString());
    expect(await testDb.select().from(task)).toEqual(before);

    // Its name is free now, which is why it may not come back.
    const second = await make(client, 'Pottery');
    await expectNameProblem(await client.patch(path, { archived: false }));
    await client.patch(`${PROJECTS}/${second.id}`, { name: 'Pottery again' });
    const back = await json<Project>(await client.patch(path, { archived: false }));
    expect(back).toMatchObject({ archivedAt: null, taskCounts: { open: 1, done: 0 } });
  });

  it('keeps the first archive time when asked twice', async () => {
    const client = await signedIn();
    const { id } = await make(client, 'Pottery');
    const archivedAt = new Date('2026-10-01T00:00:00Z');
    await testDb.update(project).set({ archivedAt });
    const again = await client.patch(`${PROJECTS}/${id}`, { archived: true });
    expect((await json<Project>(again)).archivedAt).toBe(archivedAt.toISOString());
  });

  it('answers 404 for a project that is not there', async () => {
    const client = await signedIn();
    expect((await client.patch(`${PROJECTS}/${newId()}`, { name: 'Bike' })).status).toBe(404);
    expect((await client.patch(`${PROJECTS}/nonsense`, {})).status).toBe(404);
  });
});

describe('at the same time', () => {
  it('two projects with one name: one is made, one is refused', async () => {
    const client = await signedIn();
    const responses = await Promise.all(
      ['Pottery', 'pottery'].map((name) => client.post(PROJECTS, { id: newId(), name })),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([201, 422]);
  });

  it('the same create twice makes one project', async () => {
    const client = await signedIn();
    const body = { id: newId(), name: 'Pottery' };
    const responses = await Promise.all([client.post(PROJECTS, body), client.post(PROJECTS, body)]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(await list(client)).toHaveLength(1);
  });

  it('two tasks moved to one project get a place each', async () => {
    const client = await signedIn();
    const pottery = await make(client, 'Pottery');
    const moved = [await add(client, 'Pick a glaze'), await add(client, 'Buy clay')];
    await Promise.all(
      moved.map((t) => client.patch(`${TASKS}/${t.id}`, { projectId: pottery.id })),
    );
    const rows = await testDb.select().from(task);
    expect(new Set(rows.map((row) => row.sortKey)).size).toBe(2);
    expect(rows.every((row) => row.projectId === pottery.id)).toBe(true);
  });
});

describe('a task and its project', () => {
  it('moves to the end of another list and back, and keeps its number', async () => {
    const client = await signedIn();
    const pottery = await make(client, 'Pottery');
    const notebook = await add(client, 'Buy a notebook');
    await add(client, 'Oil the bike');
    await add(client, 'Pick a glaze', pottery.id);
    const titlesIn = async (projectId: string | null) =>
      (await tasks(client)).filter((t) => t.projectId === projectId).map((t) => t.title);
    const move = (projectId: string | null) =>
      client.patch(`${TASKS}/${notebook.id}`, { projectId });

    expect(await json<Task>(await move(pottery.id))).toEqual({
      ...notebook,
      projectId: pottery.id,
    });
    expect(await titlesIn(pottery.id)).toEqual(['Pick a glaze', 'Buy a notebook']);
    expect(await titlesIn(null)).toEqual(['Oil the bike']);
    await move(null);
    expect(await titlesIn(null)).toEqual(['Oil the bike', 'Buy a notebook']);
  });

  it('stays where it is when "moved" to the project it is in', async () => {
    const client = await signedIn();
    const notebook = await add(client, 'Buy a notebook');
    await add(client, 'Oil the bike');
    await client.patch(`${TASKS}/${notebook.id}`, { projectId: null });
    expect((await tasks(client)).map((t) => t.ref)).toEqual([1, 2]);
  });
});

describe('two people', () => {
  it("bob can't see, change or fill alice's project", async () => {
    const test = calendarTestApp();
    const asAlice = await signIn(test, alice);
    const asBob = await signIn(test, bob);
    const hers = await make(asAlice, 'Pottery');
    const his = await add(asBob, 'Oil the bike');

    expect(await list(asBob)).toEqual([]);
    expect((await asBob.patch(`${PROJECTS}/${hers.id}`, { name: 'Mine' })).status).toBe(404);
    // His may have the same name.
    await make(asBob, 'Pottery');

    const into = { projectId: hers.id };
    for (const response of [
      await asBob.post(TASKS, { id: newId(), title: 'Mine', ...into }),
      await asBob.patch(`${TASKS}/${his.id}`, into),
    ]) {
      expect(response.status).toBe(422);
      expect((await json<Problem>(response)).errors?.[0]?.path).toBe('projectId');
    }
    expect(await list(asAlice)).toEqual([hers]);
  });

  it('row-level security hides the rows from a query that forgets the user', async () => {
    const test = calendarTestApp();
    const asAlice = await signIn(test, alice);
    const asBob = await signIn(test, bob);
    await make(asAlice, 'Pottery');
    await withUser(apiDb, asBob.userId, async ({ tx }) => {
      expect(await tx.select().from(project)).toEqual([]);
      expect(await tx.update(project).set({ name: 'Mine' }).returning()).toEqual([]);
      expect(await tx.delete(project).returning()).toEqual([]);
    });
    const forAlice = { id: newId(), userId: asAlice.userId, name: 'Mine', sortKey: 'a0' };
    await expect(
      withUser(apiDb, asBob.userId, ({ tx }) => tx.insert(project).values(forAlice)),
    ).rejects.toMatchObject({ cause: { code: '42501' } });
  });
});
