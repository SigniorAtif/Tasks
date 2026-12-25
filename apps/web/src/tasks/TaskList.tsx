import { type Profile, type Task, taskRef } from '@tasks/core';
import { type ReactNode, useRef, useState } from 'react';
import { OFFLINE_NOTE_ID } from '../components/form-controls.tsx';
import { rowsClass } from '../components/rows.tsx';
import { describeError } from '../lib/api.ts';
import { OpenedTask, useTaskActions } from './OpenedTask.tsx';
import { useReorder } from './Reorder.tsx';
import { useMove } from './task-changes.ts';
import { taskSections, taskSummary } from './task-list.ts';

/**
 * One list of tasks in the user's order. Ticking works in place, with Undo in the toast; what
 * was closed before today is behind the "Done" fold.
 */
export function TaskList({
  tasks,
  label,
  heading,
  profile,
  now,
  offline,
  fixedOrder = false,
  onOpen,
}: {
  tasks: readonly Task[];
  /** What a screen reader calls the list. */
  label: string;
  /** Shown above the list, beside Reorder. */
  heading?: ReactNode;
  profile: Profile;
  /** The server's clock, in ms: decides what was closed today. */
  now: number;
  offline: boolean;
  /** No Reorder, for a place with little room. */
  fixedOrder?: boolean;
  /** For a list that may go away while a task is open: whoever draws it shows the sheet. */
  onOpen?: (task: Task) => void;
}) {
  const { toast, save, offerUndo } = useTaskActions();
  const moveTask = useMove('tasks');
  // The task itself and not its id: after a move it's no longer in this list, and the sheet
  // still has to show what happened to the save.
  const [opened, setOpened] = useState<Task | null>(null);
  const lists = useRef<HTMLDivElement>(null);
  const { shown, folded } = taskSections(tasks, profile, now);

  const tick = (task: Task) => {
    if (task.status === 'done') return void save({ task, changes: { status: 'open' } });
    void save({ task, changes: { status: 'done' } });
    offerUndo(`Done: ${task.title}`, () =>
      save({ task: { ...task, status: 'done' }, changes: { status: task.status } }),
    );
  };

  const { toggle, announcement, buttonsFor } = useReorder({
    rows: shown,
    nameOf: (task) => task.title,
    onMove: (task, after) =>
      void moveTask
        .mutateAsync({ id: task.id, after })
        .catch((error: unknown) =>
          toast({ text: `Couldn't move “${task.title}”. ${describeError(error).message}` }),
        ),
    offline,
  });

  const rows = (list: readonly Task[], name: string, ordered: boolean) => (
    <ul aria-label={name} className={rowsClass}>
      {list.map((task, index) => (
        <TaskRow
          key={task.id}
          task={task}
          offline={offline}
          onTick={() => tick(task)}
          onOpen={() => (onOpen ?? setOpened)(task)}
          moveButtons={ordered ? buttonsFor(index) : null}
        />
      ))}
    </ul>
  );

  return (
    <div ref={lists} tabIndex={-1} className="flex flex-col gap-4 outline-none">
      {(heading || (toggle && !fixedOrder)) && (
        <div className="-mb-1 flex min-h-8 items-center justify-between">
          <div className="min-w-0">{heading}</div>
          {!fixedOrder && toggle}
        </div>
      )}
      {!fixedOrder && announcement}
      {shown.length > 0 ? (
        rows(shown, label, true)
      ) : (
        <p className="rounded-xl p-5 text-center text-slate-600 ring-1 ring-slate-200 dark:text-slate-400 dark:ring-slate-800">
          Nothing to do here.
        </p>
      )}
      {folded.length > 0 && (
        <details>
          <summary className="cursor-pointer rounded px-1 text-sm font-semibold text-slate-600 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-slate-400">
            Done ({folded.length})
          </summary>
          <div className="mt-2">{rows(folded, `${label}, done`, false)}</div>
        </details>
      )}
      {opened !== null && (
        <OpenedTask
          task={opened}
          offline={offline}
          onClose={() => {
            setOpened(null);
            // The row that opened it gets the focus back, unless it's gone from this list.
            if (document.activeElement === document.body) lists.current?.focus();
          }}
        />
      )}
    </div>
  );
}

function TaskRow({
  task,
  offline,
  onTick,
  onOpen,
  moveButtons,
}: {
  task: Task;
  offline: boolean;
  onTick: () => void;
  onOpen: () => void;
  moveButtons: ReactNode;
}) {
  const closed = task.status !== 'open';
  const summary = taskSummary(task);
  return (
    <li className="flex min-h-12 items-center">
      {/* The label makes the whole left end tappable, not just the box. */}
      <label className="flex cursor-pointer items-center self-stretch px-4">
        <input
          type="checkbox"
          // A dropped task isn't done, so it isn't ticked. Its line says "Dropped".
          checked={task.status === 'done'}
          disabled={offline}
          onChange={onTick}
          aria-label={task.title}
          aria-describedby={offline ? OFFLINE_NOTE_ID : undefined}
          className="size-5 accent-indigo-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-60"
        />
      </label>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center self-stretch py-2 text-left hover:bg-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600 dark:hover:bg-slate-800"
      >
        <span className="min-w-0 flex-1">
          <span
            className={`block break-words ${closed ? 'text-slate-500 line-through dark:text-slate-400' : ''}`}
          >
            {task.title}
          </span>
          {summary !== '' && (
            <span className="block text-sm text-slate-600 dark:text-slate-400">{summary}</span>
          )}
        </span>
        <span className="shrink-0 px-4 text-xs text-slate-500 tabular-nums dark:text-slate-400">
          {taskRef(task)}
        </span>
      </button>
      {moveButtons}
    </li>
  );
}
