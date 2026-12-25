import { MutationObserver, QueryClient } from '@tanstack/react-query';
import type { Task, TaskList } from '@tasks/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tasksQuery } from '../lib/queries.ts';
import type { ChecklistChange } from './checklist.ts';
import { changedTask, moveOptions, putTask, updateTaskOptions } from './task-changes.ts';

const NOW = Date.parse('2026-10-12T10:00:00Z');
const open: Task = {
  id: 'a',
  ref: 1,
  projectId: null,
  notes: null,
  dueDate: null,
  estimateMinutes: null,
  checklist: [],
  title: 'Buy a notebook',
  status: 'open',
  closedAt: null,
};
const done: Task = { ...open, status: 'done', closedAt: '2026-10-11T09:00:00.000Z' };

describe('changedTask', () => {
  it('closes a task now, and opens it again', () => {
    expect(changedTask({ task: open, changes: { status: 'done' } }, NOW)).toEqual({
      ...open,
      status: 'done',
      closedAt: '2026-10-12T10:00:00.000Z',
    });
    expect(changedTask({ task: done, changes: { status: 'open' } }, NOW)).toEqual(open);
  });

  it('keeps the closing time when the status stays the same', () => {
    expect(changedTask({ task: done, changes: { status: 'done', title: 'New' } }, NOW)).toEqual({
      ...done,
      title: 'New',
    });
  });
});

describe('putTask', () => {
  const cached = (tasks: Task[]) => {
    const queryClient = new QueryClient();
    queryClient.setQueryData<TaskList>(tasksQuery.queryKey, { tasks });
    return queryClient;
  };
  const list = (queryClient: QueryClient) => queryClient.getQueryData(tasksQuery.queryKey);

  it('replaces the old copy in its place, and adds a new task at the end', () => {
    const other = { ...open, id: 'b', ref: 2 };
    const queryClient = cached([open, other]);
    putTask(queryClient, done);
    expect(list(queryClient)).toEqual({ tasks: [done, other] });
    const third = { ...open, id: 'c', ref: 3 };
    putTask(queryClient, third);
    expect(list(queryClient)).toEqual({ tasks: [done, other, third] });
  });

  it('makes no list out of nothing: a list of one would look like all there is', () => {
    const queryClient = new QueryClient();
    putTask(queryClient, open);
    expect(list(queryClient)).toBeUndefined();
  });
});

describe('a tick and its Undo', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows each at once, and sends the Undo only after the tick was answered', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData<TaskList>(tasksQuery.queryKey, { tasks: [open] });
    const shown = () => queryClient.getQueryData(tasksQuery.queryKey)?.tasks[0]?.status;

    const sent: string[] = [];
    const answers: Array<() => void> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_path: string, init: RequestInit) => {
        const { status } = JSON.parse(String(init.body)) as { status: Task['status'] };
        sent.push(status);
        const body = JSON.stringify(status === 'done' ? done : open);
        const headers = { 'Content-Type': 'application/json' };
        return new Promise<Response>((resolve) => {
          answers.push(() => resolve(new Response(body, { headers })));
        });
      }),
    );
    const change = (task: Task, status: Task['status']) =>
      new MutationObserver(queryClient, updateTaskOptions(queryClient)).mutate({
        task,
        changes: { status },
      });

    const tick = change(open, 'done');
    await vi.waitFor(() => expect(sent).toEqual(['done']));
    expect(shown()).toBe('done');
    const undo = change(done, 'open');
    await vi.waitFor(() => expect(shown()).toBe('open'));
    expect(sent).toEqual(['done']);

    answers[0]?.();
    await tick;
    // The tick's answer doesn't bring the tick back.
    expect(shown()).toBe('open');
    await vi.waitFor(() => expect(sent).toEqual(['done', 'open']));
    answers[1]?.();
    await undo;
    expect(shown()).toBe('open');
  });

  it('goes back to what the server last said when both fail', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData<TaskList>(tasksQuery.queryKey, { tasks: [open] });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const change = (task: Task, status: Task['status']) =>
      new MutationObserver(queryClient, {
        ...updateTaskOptions(queryClient),
        networkMode: 'always',
      }).mutate({ task, changes: { status } });

    // The Undo is made from a guess: done, with no closing time yet.
    const results = await Promise.allSettled([
      change(open, 'done'),
      Promise.resolve().then(() => change({ ...open, status: 'done' }, 'open')),
    ]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(queryClient.getQueryData(tasksQuery.queryKey)).toEqual({ tasks: [open] });
  });
});

const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const offline = () => {
  throw new TypeError('Failed to fetch');
};

describe('moveOptions', () => {
  it('moves at once, and goes back to the order the server has when it fails', async () => {
    const queryClient = new QueryClient();
    const rows = ['a', 'b', 'c'].map((id) => ({ ...open, id }));
    const order = () =>
      queryClient
        .getQueryData<TaskList>(tasksQuery.queryKey)
        ?.tasks.map(({ id }) => id)
        .join('');
    queryClient.setQueryData<TaskList>(tasksQuery.queryKey, { tasks: rows });
    const answers = [() => Response.json({}), offline, offline];
    vi.stubGlobal('fetch', async () => {
      await tick(20);
      return answers.shift()?.();
    });
    const move = (id: string, after: string | null) =>
      new MutationObserver(queryClient, {
        ...moveOptions(queryClient, 'tasks'),
        networkMode: 'always',
      }).mutate({ id, after });

    // The first is saved, the other two get no answer. As taps: one after the other, all
    // before the first answer.
    const saved = move('c', 'a');
    await tick(1);
    const second = move('c', null);
    await tick(1);
    const third = move('b', null);
    const moves = Promise.allSettled([saved, second, third]);
    await tick(1);
    expect(order()).toBe('bca');
    expect((await moves).map(({ status }) => status)).toEqual([
      'fulfilled',
      'rejected',
      'rejected',
    ]);
    expect(order()).toBe('acb');
  });
  it('knows a task that was added while an earlier move was under way', async () => {
    const queryClient = new QueryClient();
    const row = (id: string) => ({ ...open, id });
    queryClient.setQueryData<TaskList>(tasksQuery.queryKey, { tasks: ['a', 'b', 'c'].map(row) });
    vi.stubGlobal('fetch', async () => {
      await tick(20);
      return Response.json({});
    });
    const move = (id: string, after: string | null) =>
      new MutationObserver(queryClient, {
        ...moveOptions(queryClient, 'tasks'),
        networkMode: 'always',
      }).mutate({ id, after });

    const first = move('c', null);
    await tick(1);
    putTask(queryClient, row('x'));
    const second = move('x', 'c');
    await Promise.all([first, second]);
    const list = queryClient.getQueryData<TaskList>(tasksQuery.queryKey);
    expect(list?.tasks.map(({ id }) => id).join('')).toBe('cxab');
  });
});

it('shows two items ticked in a row, though both came from the same old task', async () => {
  const queryClient = new QueryClient();
  const checklist = ['a', 'b'].map((id) => ({ id, text: id, done: false }));
  const task = { ...open, checklist };
  queryClient.setQueryData<TaskList>(tasksQuery.queryKey, { tasks: [task] });
  const done = () =>
    queryClient
      .getQueryData<TaskList>(tasksQuery.queryKey)
      ?.tasks[0]?.checklist.map((item) => item.done);
  vi.stubGlobal('fetch', async () => {
    await tick(20);
    return offline();
  });
  const tickItem = (id: string) =>
    new MutationObserver(queryClient, {
      ...updateTaskOptions(queryClient),
      networkMode: 'always',
    }).mutate({ task, changes: {}, checklist: { type: 'edit', id, done: true } });

  const first = tickItem('a');
  await tick(1);
  const both = Promise.allSettled([first, tickItem('b')]);
  await tick(1);
  expect(done()).toEqual([true, true]);
  await both;
  expect(done()).toEqual([false, false]);
});

it('goes back to what the server said when two changes made at the same moment both fail', async () => {
  const queryClient = new QueryClient();
  const item = { id: 'i', text: 'Load it', done: false };
  const task: Task = { ...open, checklist: [item] };
  queryClient.setQueryData<TaskList>(tasksQuery.queryKey, { tasks: [task] });
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('no connection')));

  // One Enter sends both, so the second starts before the first has drawn anything.
  const send = (checklist: ChecklistChange) =>
    new MutationObserver(queryClient, updateTaskOptions(queryClient))
      .mutate({ task, changes: {}, checklist })
      .catch(() => undefined);
  await Promise.all([
    send({ type: 'edit', id: 'i', text: 'Load the kiln' }),
    send({ type: 'add', id: 'j', text: 'Open it' }),
  ]);
  vi.unstubAllGlobals();

  expect(queryClient.getQueryData(tasksQuery.queryKey)?.tasks[0]?.checklist).toEqual([item]);
});
