import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type CreateTask, formatEstimate, MAX_TASK_TITLE } from '@tasks/core';
import { type FormEvent, useRef, useState } from 'react';
import { inputClass, OFFLINE_NOTE_ID } from '../components/form-controls.tsx';
import { useToast } from '../components/toast-context.ts';
import { describeError } from '../lib/api.ts';
import { newId } from '../lib/mutations.ts';
import { projectsQuery } from '../lib/queries.ts';
import { useShortcut } from '../lib/shortcuts.ts';
import { projectSections } from '../projects/project-list.ts';
import { readQuickAdd } from './quick-add.ts';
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
  const [line, setLine] = useState('');
  /** The parts of the line whose chip was removed. */
  const [kept, setKept] = useState<string[]>([]);
  const projects = useQuery(projectsQuery);
  const all = projects.data?.projects ?? [];
  const { active } = projectSections(all);
  const { title, project, estimate } = readQuickAdd(line, active, kept);
  const input = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const createTask = useCreateTask();
  const toast = useToast();
  // A task for another project shows there. If it isn't saved, it has to be said here too. Misc
  // also has those of a project that's archived or gone: its screen has no add box.
  const [addedHere, setAddedHere] = useState<string[]>([]);
  const unsaved = useUnsavedTasks().filter(
    ({ input: task }) =>
      task.projectId === projectId ||
      addedHere.includes(task.id) ||
      (projectId === null && !active.some(({ id }) => id === task.projectId)),
  );
  useShortcut('n', () => input.current?.focus());

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (title === '' || offline) return;
    const task = {
      id: newId(),
      title,
      projectId: project?.id ?? projectId,
      estimateMinutes: estimate?.minutes ?? null,
    };
    void send(task);
    setAddedHere((ids) => [...ids, task.id]);
    setLine('');
    setKept([]);
    input.current?.focus();
  };

  const send = (task: CreateTask) =>
    createTask.mutateAsync(task).then(
      (saved) => {
        if (saved.projectId === projectId) return;
        const to = all.find(({ id }) => id === saved.projectId)?.name;
        const where = saved.projectId === null ? ' to Misc' : to === undefined ? '' : ` to ${to}`;
        toast({ text: `Added${where}: ${saved.title}` });
      },
      // It stays above the box, with the reason.
      () => undefined,
    );

  const keep = (part: string) => {
    setKept((parts) => [...parts, part]);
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
    void send(task);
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
          aria-keyshortcuts="n"
          placeholder="Add a task, @project ~30m"
          aria-describedby={offline ? OFFLINE_NOTE_ID : undefined}
          value={line}
          onChange={(e) => {
            const typed = e.target.value;
            setLine(typed);
            // Deleted and typed again, it's read again.
            setKept((parts) => parts.filter((part) => typed.includes(part)));
          }}
          maxLength={MAX_TASK_TITLE}
          autoComplete="off"
          enterKeyHint="done"
          className={inputClass}
        />
        <button
          type="submit"
          disabled={offline || title === ''}
          className="shrink-0 rounded-lg bg-indigo-600 px-4 font-medium text-white hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-indigo-500 dark:hover:bg-indigo-400"
        >
          Add
        </button>
      </form>
      {(project !== null || estimate !== null) && (
        <div className="flex flex-wrap items-center gap-2 px-1 text-sm">
          <span className="min-w-0 break-words text-slate-600 dark:text-slate-400">
            {title === '' ? 'Needs a title' : title}
          </span>
          {project !== null && (
            <Chip part={project.text} onRemove={keep}>
              {project.name}
            </Chip>
          )}
          {estimate !== null && (
            <Chip part={estimate.text} onRemove={keep}>
              {formatEstimate(estimate.minutes)}
            </Chip>
          )}
        </div>
      )}
      {/* Only the chips, so that it isn't read out again with every letter of the title. */}
      <p role="status" className="sr-only">
        {[
          project !== null && `Project: ${project.name}`,
          estimate !== null && `Estimate: ${formatEstimate(estimate.minutes)}`,
        ]
          .filter(Boolean)
          .join(', ')}
      </p>
    </div>
  );
}

/** Something read from the line. Removing it puts its text back in the title. */
function Chip({
  part,
  onRemove,
  children,
}: {
  part: string;
  onRemove: (part: string) => void;
  children: string;
}) {
  return (
    <span className="flex max-w-full items-center rounded-full bg-indigo-50 pl-3 font-medium text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
      <span className="min-w-0 truncate">{children}</span>
      <button
        type="button"
        aria-label={`Remove ${children}, keep “${part}” in the title`}
        onClick={() => onRemove(part)}
        className="grid size-8 shrink-0 place-items-center rounded-full hover:bg-indigo-100 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:hover:bg-indigo-900"
      >
        <svg
          viewBox="0 0 24 24"
          className="size-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </span>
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
