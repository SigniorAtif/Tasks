import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { Task } from '@tasks/core';
import { groupColor } from '../calendar/model/palette.ts';
import { useServerMinute } from '../calendar/use-server-minute.ts';
import { neutralTone, OfflineNote, quietButton } from '../components/form-controls.tsx';
import { describeError } from '../lib/api.ts';
import { meQuery, projectsQuery, tasksQuery } from '../lib/queries.ts';
import { useSyncStatus } from '../lib/use-sync-status.ts';
import { panelLists } from './panel.ts';
import { TaskList } from './TaskList.tsx';

export const TASK_PANEL_ID = 'task-panel';

const headingClass = 'px-1 text-sm font-semibold text-slate-600 dark:text-slate-400';

/** The open tasks beside the week, on a wide screen. The same rows as on the Tasks screen. */
export function TaskPanel({ onOpen }: { onOpen: (task: Task) => void }) {
  const me = useSuspenseQuery(meQuery);
  const tasks = useQuery(tasksQuery);
  const projects = useQuery(projectsQuery);
  const offline = useSyncStatus().state === 'offline';
  const now = useServerMinute(me.data.serverTime, me.dataUpdatedAt);
  const error = tasks.data && projects.data ? null : (tasks.error ?? projects.error);

  return (
    <aside
      id={TASK_PANEL_ID}
      aria-label="Tasks"
      // Takes the focus when the row that opened a sheet is gone.
      tabIndex={-1}
      // The space at the end lets the last row scroll clear of a toast.
      className="flex w-72 shrink-0 flex-col gap-5 overflow-y-auto border-l outline-none border-slate-200 px-3 pt-3 pb-24 dark:border-slate-800"
    >
      {offline && <OfflineNote />}
      {error !== null && (
        <div role="alert" className="flex flex-col items-start gap-2 text-sm">
          {describeError(error).message}
          <button
            type="button"
            onClick={() => {
              void tasks.refetch();
              void projects.refetch();
            }}
            className={`${quietButton} ${neutralTone}`}
          >
            Try again
          </button>
        </div>
      )}
      {error === null && !(tasks.data && projects.data) && (
        <p role="status" className="px-1 text-sm text-slate-600 dark:text-slate-400">
          Loading your tasks…
        </p>
      )}
      {tasks.data &&
        projects.data &&
        panelLists(tasks.data.tasks, projects.data.projects, me.data.profile, now).map(
          ({ project, tasks: shown }) => (
            <TaskList
              key={project?.id ?? 'misc'}
              tasks={shown}
              label={project?.name ?? 'Misc'}
              heading={
                project === null ? (
                  <h2 className={headingClass}>Misc</h2>
                ) : (
                  <h2 className={headingClass}>
                    <Link
                      to="/projects/$projectId"
                      params={{ projectId: project.id }}
                      className="flex items-center gap-2 rounded hover:underline focus-visible:outline-2 focus-visible:outline-indigo-600"
                    >
                      <span
                        aria-hidden="true"
                        style={{ backgroundColor: groupColor(project.colorToken) }}
                        className="size-3 shrink-0 rounded-full"
                      />
                      <span className="min-w-0 break-words">{project.name}</span>
                    </Link>
                  </h2>
                )
              }
              profile={me.data.profile}
              now={now}
              offline={offline}
              fixedOrder
              onOpen={onOpen}
            />
          ),
        )}
    </aside>
  );
}
