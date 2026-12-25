import { type FormEvent, useRef, useState } from 'react';
import { inputClass, OFFLINE_NOTE_ID } from '../components/form-controls.tsx';
import { describeError } from '../lib/api.ts';
import { newId } from '../lib/mutations.ts';
import { useCreateTask } from './task-changes.ts';

/** A task on its way to the server, or one that didn't make it. */
interface Adding {
  /** Made once and sent again by "Try again", so a lost answer never makes a second task. */
  id: string;
  title: string;
  problem?: string;
}

/**
 * One line of text and Enter. The box empties at once and stays ready for the next task; what
 * was typed waits above it until the server has it, and stays there if saving failed.
 */
export function AddTask({ offline }: { offline: boolean }) {
  const [title, setTitle] = useState('');
  const [adding, setAdding] = useState<readonly Adding[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const createTask = useCreateTask();

  const send = ({ id, title }: Adding) => {
    setAdding((all) => [...all.filter((a) => a.id !== id), { id, title }]);
    createTask.mutateAsync({ id, title }).then(
      () => setAdding((all) => all.filter((a) => a.id !== id)),
      (error: unknown) =>
        setAdding((all) =>
          all.map((a) => (a.id === id ? { ...a, problem: describeError(error).message } : a)),
        ),
    );
  };

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (title.trim() === '' || offline) return;
    send({ id: newId(), title: title.trim() });
    setTitle('');
    input.current?.focus();
  };

  return (
    <div className="flex flex-col gap-2">
      {/* Always in the page, so a failure is read out when it appears. */}
      <ul role="status" className="flex flex-col gap-1 empty:hidden">
        {adding.map((a) => (
          <li key={a.id} className="flex items-center gap-3 px-1 text-sm">
            <span className="min-w-0 flex-1 text-slate-600 dark:text-slate-400">
              <span className="break-words">{a.title}</span>
              {a.problem !== undefined && (
                <span className="block text-red-700 dark:text-red-400">Not saved. {a.problem}</span>
              )}
            </span>
            {a.problem !== undefined && (
              <>
                <SmallButton onClick={() => send(a)}>Try again</SmallButton>
                <SmallButton onClick={() => setAdding((all) => all.filter((b) => b.id !== a.id))}>
                  Discard
                </SmallButton>
              </>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex gap-2">
        <input
          ref={input}
          aria-label="Add a task"
          placeholder="Add a task"
          aria-describedby={offline ? OFFLINE_NOTE_ID : undefined}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={300}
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
