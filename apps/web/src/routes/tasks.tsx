import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link, Navigate } from '@tanstack/react-router';
import { useServerMinute } from '../calendar/use-server-minute.ts';
import { OfflineNote } from '../components/form-controls.tsx';
import { SectionHeader } from '../components/SectionHeader.tsx';
import { isUnauthenticated } from '../lib/api.ts';
import { meQuery, projectsQuery, tasksQuery } from '../lib/queries.ts';
import { requireSession } from '../lib/require-session.ts';
import { useSyncStatus } from '../lib/use-sync-status.ts';
import { ProjectRows } from '../projects/ProjectRows.tsx';
import { AddTask } from '../tasks/AddTask.tsx';
import { TaskList } from '../tasks/TaskList.tsx';
import { tasksIn } from '../tasks/task-list.ts';

// `/tasks`: the second section, beside the calendar: the Misc list, then the projects.
export const Route = createFileRoute('/tasks')({
  staticData: { section: 'tasks' },
  beforeLoad: ({ context }) => requireSession(context.queryClient),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(tasksQuery),
      queryClient.ensureQueryData(projectsQuery),
    ]),
  component: TasksScreen,
});

const headingClass = 'px-1 text-sm font-semibold text-slate-600 dark:text-slate-400';

function TasksScreen() {
  const me = useSuspenseQuery(meQuery);
  const list = useSuspenseQuery(tasksQuery);
  const projects = useSuspenseQuery(projectsQuery);
  const offline = useSyncStatus().state === 'offline';
  const now = useServerMinute(me.data.serverTime, me.dataUpdatedAt);
  if (isUnauthenticated(me.error)) return <Navigate to="/login" replace />;

  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <SectionHeader>
        <h1 className="text-2xl font-semibold tracking-tight">Tasks</h1>
      </SectionHeader>
      {/* The space at the end lets the add box scroll clear of a toast. */}
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-3 pb-24">
        {offline && <OfflineNote />}
        <section aria-labelledby="misc" className="flex flex-col gap-3">
          <TaskList
            heading={
              <h2 id="misc" className={headingClass}>
                Misc
              </h2>
            }
            tasks={tasksIn(list.data.tasks, null)}
            label="Misc"
            profile={me.data.profile}
            now={now}
            offline={offline}
          />
          <AddTask projectId={null} offline={offline} />
        </section>
        <section aria-labelledby="projects" className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 id="projects" className={headingClass}>
              Projects
            </h2>
            <Link
              to="/projects/new"
              className="rounded-lg px-2 py-1 text-sm font-medium text-indigo-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-indigo-400 dark:hover:bg-slate-800"
            >
              <span aria-hidden="true">+</span> New project
            </Link>
          </div>
          <ProjectRows projects={projects.data.projects} offline={offline} />
        </section>
        <Link
          to="/tasks/deleted"
          className="self-start rounded px-1 text-sm text-slate-600 underline focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-slate-400"
        >
          Recently deleted
        </Link>
      </div>
    </main>
  );
}
