// Adding and changing tasks. Like every write but an occurrence's cancel and note, these need
// a connection (D-048). A change shows at once and is taken back if it fails, so a tick
// doesn't wait for the server.

import {
  mutationOptions,
  type QueryClient,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { type CreateTask, paths, type Task, type TaskList, type UpdateTask } from '@tasks/core';
import { apiSend } from '../lib/api.ts';
import { tasksQuery } from '../lib/queries.ts';

/** Every write to tasks has this key, so the last one to finish can be told apart. */
const TASK_WRITE = ['task-write'];

/**
 * Writes with one scope are sent one at a time, in the order they were made. Side by side, a
 * tick and its Undo could reach the server swapped, and the task would end up done.
 */
const IN_ORDER = { id: 'task-write' };

const editList = (queryClient: QueryClient, edit: (tasks: Task[]) => Task[]) =>
  queryClient.setQueryData<TaskList>(
    tasksQuery.queryKey,
    (list) => list && { ...list, tasks: edit(list.tasks) },
  );

/** Puts `task` in the cached list, in place of the old copy, or at the end. */
export function putTask(queryClient: QueryClient, task: Task): void {
  editList(queryClient, (tasks) =>
    tasks.some((t) => t.id === task.id)
      ? tasks.map((t) => (t.id === task.id ? task : t))
      : [...tasks, task],
  );
}

/** Whether no other write is running or waiting. The one that asks is still counted. */
const isLastWrite = (queryClient: QueryClient) =>
  queryClient.isMutating({ mutationKey: TASK_WRITE }) <= 1;

/**
 * Asks the server for the list again once the last write is done. Asking after each one would
 * bring back a list from before the others, and undo their ticks for a moment.
 */
function refetchAfterLast(queryClient: QueryClient) {
  if (!isLastWrite(queryClient)) return;
  void queryClient.invalidateQueries({ queryKey: tasksQuery.queryKey });
}

// The options apart from the hooks, so tests can run them without React.

export function createTaskOptions(queryClient: QueryClient) {
  return mutationOptions({
    mutationKey: TASK_WRITE,
    mutationFn: (input: CreateTask) => apiSend<Task>('POST', paths.tasks, input),
    scope: IN_ORDER,
    onSuccess: (task) => putTask(queryClient, task),
    onSettled: () => refetchAfterLast(queryClient),
  });
}

export interface TaskChange {
  task: Task;
  changes: UpdateTask;
}

/** The task as the server will most likely answer, to show until it does. */
export function changedTask({ task, changes }: TaskChange, now: number): Task {
  const { status = task.status } = changes;
  const closedAt =
    status === task.status ? task.closedAt : status === 'open' ? null : new Date(now).toISOString();
  return { ...task, title: changes.title ?? task.title, status, closedAt };
}

export function updateTaskOptions(queryClient: QueryClient) {
  return mutationOptions({
    mutationKey: TASK_WRITE,
    scope: IN_ORDER,
    mutationFn: ({ task, changes }: TaskChange) =>
      apiSend<Task>('PATCH', `${paths.tasks}/${task.id}`, changes),
    onMutate: async (change) => {
      // A list already on its way was read before this change.
      await queryClient.cancelQueries({ queryKey: tasksQuery.queryKey });
      putTask(queryClient, changedTask(change, Date.now()));
    },
    onSuccess: (task) => {
      // With an Undo waiting, this answer is already old news.
      if (isLastWrite(queryClient)) putTask(queryClient, task);
    },
    onError: (_error, { task }) => putTask(queryClient, task),
    onSettled: () => refetchAfterLast(queryClient),
  });
}

export const useCreateTask = () => useMutation(createTaskOptions(useQueryClient()));
export const useUpdateTask = () => useMutation(updateTaskOptions(useQueryClient()));
