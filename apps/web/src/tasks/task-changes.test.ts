import { QueryClient } from '@tanstack/react-query';
import type { Task, TaskList } from '@tasks/core';
import { describe, expect, it } from 'vitest';
import { tasksQuery } from '../lib/queries.ts';
import { changedTask, putTask } from './task-changes.ts';

const NOW = Date.parse('2026-10-12T10:00:00Z');
const open: Task = { id: 'a', ref: 1, title: 'Buy a notebook', status: 'open', closedAt: null };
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
