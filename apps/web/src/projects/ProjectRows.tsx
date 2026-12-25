import { Link } from '@tanstack/react-router';
import type { Project } from '@tasks/core';
import { groupColor } from '../calendar/model/palette.ts';
import { RowBody, rowLinkClass, rowsClass } from '../components/rows.tsx';
import { useUnsavedTasks } from '../tasks/task-changes.ts';
import { progressLabel, projectSections } from './project-list.ts';

/** The projects under the Misc list: each opens its own tasks. Archived ones are folded away. */
export function ProjectRows({ projects }: { projects: readonly Project[] }) {
  const { active, archived } = projectSections(projects);
  return (
    <div className="flex flex-col gap-4">
      {active.length > 0 ? (
        <Rows projects={active} label="Projects" />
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
}: {
  projects: readonly Project[];
  label: string;
  muted?: boolean;
}) {
  // A failed add waits on the project's own screen. Said here too, for whoever left it early.
  const unsaved = useUnsavedTasks();
  const notSaved = ({ id }: Project) =>
    unsaved.filter(({ input, error }) => error !== null && input.projectId === id).length;

  return (
    <ul aria-label={label} className={rowsClass}>
      {projects.map((project) => (
        <li key={project.id}>
          <Link
            to="/projects/$projectId"
            params={{ projectId: project.id }}
            className={rowLinkClass}
          >
            <RowBody
              color={groupColor(project.colorToken)}
              title={project.name}
              summary={progressLabel(project, notSaved(project))}
              muted={muted}
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
