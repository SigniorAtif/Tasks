import { useQueryClient } from '@tanstack/react-query';
import { type CreateTask, MAX_TASK_TITLE } from '@tasks/core';
import { type FormEvent, useRef, useState } from 'react';
import { inputClass, OFFLINE_NOTE_ID } from '../components/form-controls.tsx';
import { describeError } from '../lib/api.ts';
import { newId } from '../lib/mutations.ts';
import { forgetUnsaved, useCreateTask, useUnsavedTasks } from './task-changes.ts';

/**
 * One line of text and Enter. The box empties at once and stays ready for the next task; what
 * was typed waits above it until the server has it, and stays there if saving failed.
 */
export function AddTask({
  projectId,
  offline,
}: {
  /** Where new tasks go. `null` = Misc. */
  projectId: string | null;
  offline: boolean;
}) {
  const [title, setTitle] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const createTask = useCreateTask();
  const unsaved = useUnsavedTasks().filter(({ input: task }) => task.projectId === projectId);

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (title.trim() === '' || offline) return;
    createTask.mutate({ id: newId(), title: title.trim(), projectId });
    setTitle('');
    input.current?.focus();
  };

  // The button pressed goes away with its row, so the focus needs somewhere to go.
  const discard = (id: string) => {
    forgetUnsaved(queryClient, id);
    input.current?.focus();
  };
  const tryAgain = (task: CreateTask) => {
    discard(task.id);
    // The same id: if the first try did arrive, this finds its task.
    createTask.mutate(task);
  };

  return (
    <div className="flex flex-col gap-2">
      {/* Always in the page, also when empty, so a failure is read out when it appears. */}
      <div role="status">
        {unsaved.length > 0 && (
          <ul className="flex flex-col gap-1">
            {unsaved.map(({ input: task, error }) => (
              <li key={task.id} className="flex items-center gap-3 px-1 text-sm">
                <span className="min-w-0 flex-1 text-slate-600 dark:text-slate-400">
                  <span className="break-words">{task.title}</span>
                  {error !== null && (
                    <span className="block text-red-700 dark:text-red-400">
                      Not saved. {describeError(error).message}
                    </span>
                  )}
                </span>
                {error !== null && (
                  <>
                    <SmallButton onClick={() => tryAgain(task)}>Try again</SmallButton>
                    <SmallButton onClick={() => discard(task.id)}>Discard</SmallButton>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <form onSubmit={add} className="flex gap-2">
        <input
          ref={input}
          aria-label="Add a task"
          placeholder="Add a task"
          aria-describedby={offline ? OFFLINE_NOTE_ID : undefined}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={MAX_TASK_TITLE}
          autoComplete="off"
          enterKeyHint="done"
          className={inputClass}
        />
        <button
          type="submit"
          disabled={offline || title.trim() === ''}
          className="shrink-0 rounded-lg bg-indigo-600 px-4 font-medium text-white hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-indigo-500 dark:hover:bg-indigo-400"
        >
          Add
        </button>
      </form>
    </div>
  );
}

function SmallButton({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 rounded-lg px-2 py-1.5 font-medium text-indigo-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-indigo-400 dark:hover:bg-slate-800"
    >
      {children}
    </button>
  );
}
