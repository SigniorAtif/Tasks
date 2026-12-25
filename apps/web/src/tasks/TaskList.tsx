import { type Profile, type Task, taskRef } from '@tasks/core';
import { OFFLINE_NOTE_ID } from '../components/form-controls.tsx';
import { rowsClass } from '../components/rows.tsx';
import { useToast } from '../components/toast-context.ts';
import { describeError } from '../lib/api.ts';
import { type TaskChange, useUpdateTask } from './task-changes.ts';
import { taskSections } from './task-list.ts';

/**
 * One list of tasks in the user's order. Ticking works in place, with Undo in the toast; what
 * was closed before today is behind the "Done" fold.
 */
export function TaskList({
  tasks,
  label,
  profile,
  now,
  offline,
}: {
  tasks: readonly Task[];
  /** What a screen reader calls the list. */
  label: string;
  profile: Profile;
  /** The server's clock, in ms: decides what was closed today. */
  now: number;
  offline: boolean;
}) {
  const toast = useToast();
  const updateTask = useUpdateTask();
  const { shown, folded } = taskSections(tasks, profile, now);

  const save = (change: TaskChange) =>
    // `mutateAsync`: the row may be gone from the screen by the time the answer comes, and
    // `mutate`'s own callbacks go with it.
    updateTask
      .mutateAsync(change)
      .catch((error: unknown) =>
        toast({ text: `Couldn't save “${change.task.title}”. ${describeError(error).message}` }),
      );

  const tick = (task: Task) => {
    if (task.status !== 'open') return void save({ task, changes: { status: 'open' } });
    void save({ task, changes: { status: 'done' } });
    toast({
      text: `Done: ${task.title}`,
      action: {
        label: 'Undo',
        onClick: () =>
          void save({ task: { ...task, status: 'done' }, changes: { status: 'open' } }),
      },
    });
  };

  const rows = (list: readonly Task[], name: string) => (
    <ul aria-label={name} className={rowsClass}>
      {list.map((task) => (
        <TaskRow key={task.id} task={task} offline={offline} onTick={() => tick(task)} />
      ))}
    </ul>
  );

  return (
    <div className="flex flex-col gap-4">
      {shown.length > 0 ? (
        rows(shown, label)
      ) : (
        <p className="rounded-xl p-5 text-center text-slate-600 ring-1 ring-slate-200 dark:text-slate-400 dark:ring-slate-800">
          Nothing to do here. Add a task below.
        </p>
      )}
      {folded.length > 0 && (
        <details>
          <summary className="cursor-pointer rounded px-1 text-sm font-semibold text-slate-600 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-slate-400">
            Done ({folded.length})
          </summary>
          <div className="mt-2">{rows(folded, `${label}, done`)}</div>
        </details>
      )}
    </div>
  );
}

function TaskRow({ task, offline, onTick }: { task: Task; offline: boolean; onTick: () => void }) {
  const closed = task.status !== 'open';
  return (
    <li className="flex min-h-12 items-center">
      {/* The label makes the whole left end tappable, not just the box. */}
      <label className="flex cursor-pointer items-center self-stretch px-4">
        <input
          type="checkbox"
          checked={closed}
          disabled={offline}
          onChange={onTick}
          aria-label={task.title}
          aria-describedby={offline ? OFFLINE_NOTE_ID : undefined}
          className="size-5 accent-indigo-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-60"
        />
      </label>
      <span
        className={`min-w-0 flex-1 py-3 break-words ${closed ? 'text-slate-500 line-through dark:text-slate-400' : ''}`}
      >
        {task.title}
      </span>
      <span className="shrink-0 px-4 text-xs text-slate-500 tabular-nums dark:text-slate-400">
        {taskRef(task)}
      </span>
    </li>
  );
}
