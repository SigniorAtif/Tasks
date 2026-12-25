// Adding and changing tasks. Like every write but an occurrence's cancel and note, these need
// a connection (D-048). A change shows at once and is taken back if it fails, so a tick
// doesn't wait for the server.

import {
  mutationOptions,
  type QueryClient,
  useMutation,
  useMutationState,
  useQueryClient,
} from '@tanstack/react-query';
import { type CreateTask, paths, type Task, type TaskList, type UpdateTask } from '@tasks/core';
import { apiSend } from '../lib/api.ts';
import { projectsQuery, tasksQuery, trashQuery } from '../lib/queries.ts';
import { type ChecklistChange, changedChecklist } from './checklist.ts';
import { inOrderOf, placeAfter } from './order.ts';

/** Every write to tasks has this key, so the last one to finish can be told apart. */
const TASK_WRITE = ['task-write'];
const TASK_CREATE = [...TASK_WRITE, 'create'];
const TASK_UPDATE = [...TASK_WRITE, 'update'];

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
  // They count their tasks.
  void queryClient.invalidateQueries({ queryKey: projectsQuery.queryKey });
  void queryClient.invalidateQueries({ queryKey: trashQuery.queryKey });
}

// The options apart from the hooks, so tests can run them without React.

export function createTaskOptions(queryClient: QueryClient) {
  return mutationOptions({
    mutationKey: TASK_CREATE,
    mutationFn: (input: CreateTask) => apiSend<Task>('POST', paths.tasks, input),
    // Kept until it's saved or discarded, so a failed one is still there after a visit to the
    // calendar (`useUnsavedTasks`).
    gcTime: Number.POSITIVE_INFINITY,
    scope: IN_ORDER,
    onSuccess: (task) => putTask(queryClient, task),
    onSettled: () => refetchAfterLast(queryClient),
  });
}

/** A task's own fields. Its place in the list is a `Move`. */
type TaskFields = Omit<UpdateTask, 'after'>;

export interface TaskChange {
  task: Task;
  changes: TaskFields;
  /** A change to its checklist, which goes to the server instead of `changes`. */
  checklist?: ChecklistChange;
}

/** The task as the server last had it, shared by the changes to it that are under way. */
interface Confirmed {
  task: Task;
}

/** The changes to one task that are running or waiting. */
const changesUnderWay = (queryClient: QueryClient, id: string) =>
  queryClient.getMutationCache().findAll({
    mutationKey: TASK_UPDATE,
    status: 'pending',
    predicate: ({ state }) => (state.variables as TaskChange).task.id === id,
  });

/** The task as the server will most likely answer, to show until it does. */
export function changedTask({ task, changes, checklist }: TaskChange, now: number): Task {
  const { status = task.status } = changes;
  const closedAt =
    status === task.status ? task.closedAt : status === 'open' ? null : new Date(now).toISOString();
  const items = task.checklist;
  return {
    ...task,
    ...changes,
    status,
    closedAt,
    checklist: checklist ? changedChecklist(items, checklist) : items,
  };
}

/** Sends one change. Whatever it was, the answer is the whole task. */
function sendChange({ task, changes, checklist }: TaskChange): Promise<Task> {
  const path = `${paths.tasks}/${task.id}`;
  if (checklist === undefined) return apiSend('PATCH', path, changes);
  if (checklist.type === 'remove') return apiSend('DELETE', `${path}/checklist/${checklist.id}`);
  const { type, id, ...fields } = checklist;
  return type === 'add'
    ? apiSend('POST', `${path}/checklist`, { id, ...fields })
    : apiSend('PATCH', `${path}/checklist/${id}`, fields);
}

export function updateTaskOptions(queryClient: QueryClient) {
  return mutationOptions({
    mutationKey: TASK_UPDATE,
    scope: IN_ORDER,
    mutationFn: sendChange,
    onMutate: async (change) => {
      // A list already on its way was read before this change.
      await queryClient.cancelQueries({ queryKey: tasksQuery.queryKey });
      const [earlier] = changesUnderWay(queryClient, change.task.id);
      const inList = queryClient
        .getQueryData(tasksQuery.queryKey)
        ?.tasks.find((task) => task.id === change.task.id);
      const confirmed: Confirmed = (earlier?.state.context as Confirmed | undefined) ?? {
        task: inList ?? change.task,
      };
      // On top of the list and not of `change.task`, which may be older: two items ticked in
      // a row are two changes.
      putTask(queryClient, changedTask({ ...change, task: inList ?? change.task }, Date.now()));
      return confirmed;
    },
    onSettled: (saved, _error, { task }, confirmed) => {
      if (saved && confirmed) confirmed.task = saved;
      // With an Undo waiting, this answer is old news. After the last change, saved or not,
      // the task is what the server last said, never a guess an earlier change made.
      if (confirmed && changesUnderWay(queryClient, task.id).length <= 1) {
        putTask(queryClient, confirmed.task);
      }
      refetchAfterLast(queryClient);
    },
  });
}

/** What can be put in order, where its list is kept, and where a move is sent. */
const ORDERED = {
  tasks: { query: tasksQuery, path: paths.tasks },
  projects: { query: projectsQuery, path: paths.projects },
};
type OrderedKind = keyof typeof ORDERED;

export interface Move {
  id: string;
  after: string | null;
}

/** Moves a row at once, and back to where the server has it if that fails. */
export function moveOptions(queryClient: QueryClient, kind: OrderedKind) {
  const { query, path } = ORDERED[kind];
  const mutationKey = [...TASK_WRITE, 'move', kind];
  const reorder = (change: (rows: readonly { id: string }[]) => { id: string }[]) =>
    queryClient.setQueryData(query.queryKey as readonly string[], (list: unknown) => {
      if (list === undefined) return undefined;
      return { [kind]: change((list as Record<OrderedKind, { id: string }[]>)[kind]) };
    });
  const cached = () =>
    queryClient.getQueryData<Record<OrderedKind, { id: string }[]>>(
      query.queryKey as readonly string[],
    )?.[kind] ?? [];
  const underWay = () => queryClient.getMutationCache().findAll({ mutationKey, status: 'pending' });

  return mutationOptions({
    mutationKey,
    scope: IN_ORDER,
    mutationFn: ({ id, after }: Move) => apiSend<unknown>('PATCH', `${path}/${id}`, { after }),
    onMutate: async (move) => {
      await queryClient.cancelQueries({ queryKey: query.queryKey });
      const [earlier] = underWay();
      // The order the server last agreed to, shared by the moves that are under way.
      const confirmed = (earlier?.state.context as { rows: { id: string }[] } | undefined) ?? {
        rows: cached(),
      };
      reorder((rows) => placeAfter(rows, move.id, move.after));
      return confirmed;
    },
    onSettled: (_saved, error, { id, after }, confirmed) => {
      if (confirmed && !error) {
        // From the list as it is now, so that a row added in the meantime is in it.
        const order = confirmed.rows.map((row) => row.id);
        confirmed.rows = placeAfter(inOrderOf(cached(), order), id, after);
      }
      if (confirmed && underWay().length <= 1) {
        const order = confirmed.rows.map((row) => row.id);
        reorder((rows) => inOrderOf(rows, order));
      }
      refetchAfterLast(queryClient);
    },
  });
}

/** Deletes a task. It leaves the list once the server agrees: a failure has nothing to undo. */
export function useDeleteTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: TASK_WRITE,
    scope: IN_ORDER,
    mutationFn: ({ id }: Task) => apiSend<void>('DELETE', `${paths.tasks}/${id}`),
    onSuccess: (_nothing, { id }) =>
      queryClient.setQueryData<TaskList>(
        tasksQuery.queryKey,
        (list) => list && { tasks: list.tasks.filter((task) => task.id !== id) },
      ),
    onSettled: () => refetchAfterLast(queryClient),
  });
}

/** Brings a deleted task back, by its id. The list says where it belongs. */
export function useRestoreTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: TASK_WRITE,
    scope: IN_ORDER,
    mutationFn: (id: string) => apiSend<Task>('POST', `${paths.tasks}/${id}/restore`),
    onSettled: () => refetchAfterLast(queryClient),
  });
}

/** A new task the server doesn't have yet: on its way, or refused or unanswered (`error`). */
export interface UnsavedTask {
  input: CreateTask;
  error: Error | null;
}

/** The unsaved ones, oldest first, whichever screen they were typed on. */
export function useUnsavedTasks(): UnsavedTask[] {
  return useMutationState({
    filters: {
      mutationKey: TASK_CREATE,
      predicate: ({ state }) => state.status === 'pending' || state.status === 'error',
    },
    select: ({ state }) => ({ input: state.variables as CreateTask, error: state.error }),
  });
}

/** Forgets a failed one: discarded, or about to be sent again. */
export function forgetUnsaved(queryClient: QueryClient, id: string): void {
  const cache = queryClient.getMutationCache();
  for (const mutation of cache.findAll({ mutationKey: TASK_CREATE, status: 'error' })) {
    if ((mutation.state.variables as CreateTask).id === id) cache.remove(mutation);
  }
}

export const useMove = (kind: OrderedKind) => useMutation(moveOptions(useQueryClient(), kind));
export const useCreateTask = () => useMutation(createTaskOptions(useQueryClient()));
export const useUpdateTask = () => useMutation(updateTaskOptions(useQueryClient()));
