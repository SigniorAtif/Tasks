import { Link } from '@tanstack/react-router';
import type { Project } from '@tasks/core';
import type { ReactNode } from 'react';
import { groupColor } from '../calendar/model/palette.ts';
import { RowBody, rowLinkClass, rowsClass } from '../components/rows.tsx';
import { useToast } from '../components/toast-context.ts';
import { describeError } from '../lib/api.ts';
import { useReorder } from '../tasks/Reorder.tsx';
import { useMove, useUnsavedTasks } from '../tasks/task-changes.ts';
import { progressLabel, projectSections } from './project-list.ts';

/** The projects under the Misc list: each opens its own tasks. Archived ones are folded away. */
export function ProjectRows({
  projects,
  offline,
}: {
  projects: readonly Project[];
  offline: boolean;
}) {
  const { active, archived } = projectSections(projects);
  const toast = useToast();
  const moveProject = useMove('projects');
  const { toggle, announcement, buttonsFor } = useReorder({
    rows: active,
    nameOf: (project) => project.name,
    onMove: ({ id, name }, after) =>
      void moveProject
        .mutateAsync({ id, after })
        .catch((error: unknown) =>
          toast({ text: `Couldn't move “${name}”. ${describeError(error).message}` }),
        ),
    offline,
  });
  return (
    <div className="flex flex-col gap-4">
      {toggle && <div className="-mb-2 self-end">{toggle}</div>}
      {announcement}
      {active.length > 0 ? (
        <Rows projects={active} label="Projects" buttonsFor={buttonsFor} />
      ) : (
        <p className="rounded-xl p-5 text-center text-slate-600 ring-1 ring-slate-200 dark:text-slate-400 dark:ring-slate-800">
          No projects yet. A project keeps tasks that belong together.
        </p>
      )}
      {archived.length > 0 && (
        <details>
          <summary className="cursor-pointer rounded px-1 text-sm font-semibold text-slate-600 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-slate-400">
            Archived ({archived.length})
          </summary>
          <div className="mt-2">
            <Rows projects={archived} label="Archived projects" muted />
          </div>
        </details>
      )}
    </div>
  );
}

function Rows({
  projects,
  label,
  muted = false,
  buttonsFor,
}: {
  projects: readonly Project[];
  label: string;
  muted?: boolean;
  /** The buttons that move the row at this index. */
  buttonsFor?: (index: number) => ReactNode;
}) {
  // A failed add waits on the project's own screen. Said here too, for whoever left it early.
  const unsaved = useUnsavedTasks();
  const notSaved = ({ id }: Project) =>
    unsaved.filter(({ input, error }) => error !== null && input.projectId === id).length;

  return (
    <ul aria-label={label} className={rowsClass}>
      {projects.map((project, index) => (
        <li key={project.id} className="flex items-center">
          <Link
            to="/projects/$projectId"
            params={{ projectId: project.id }}
            className={`${rowLinkClass} min-w-0 flex-1`}
          >
            <RowBody
              color={groupColor(project.colorToken)}
              title={project.name}
              summary={progressLabel(project, notSaved(project))}
              muted={muted}
            />
          </Link>
          {buttonsFor?.(index)}
        </li>
      ))}
    </ul>
  );
}
