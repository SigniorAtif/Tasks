import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link, Navigate } from '@tanstack/react-router';
import { groupColor } from '../calendar/model/palette.ts';
import { useServerMinute } from '../calendar/use-server-minute.ts';
import { OfflineNote } from '../components/form-controls.tsx';
import { GoneScreen } from '../components/ScreenFrame.tsx';
import { SectionHeader } from '../components/SectionHeader.tsx';
import { isUnauthenticated } from '../lib/api.ts';
import { meQuery, projectsQuery, tasksQuery } from '../lib/queries.ts';
import { requireSession } from '../lib/require-session.ts';
import { useSyncStatus } from '../lib/use-sync-status.ts';
import { progressLabel } from '../projects/project-list.ts';
import { AddTask } from '../tasks/AddTask.tsx';
import { TaskList } from '../tasks/TaskList.tsx';
import { tasksIn } from '../tasks/task-list.ts';

// `/projects/<id>`: one project's tasks. Opened from the Tasks screen.
export const Route = createFileRoute('/projects/$projectId')({
  staticData: { section: 'tasks' },
  beforeLoad: ({ context }) => requireSession(context.queryClient),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(tasksQuery),
      queryClient.ensureQueryData(projectsQuery),
    ]),
  component: ProjectScreen,
});

const linkClass =
  'rounded-lg px-2 py-1 text-sm font-medium text-indigo-700 hover:underline focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-indigo-400';

function ProjectScreen() {
  const { projectId } = Route.useParams();
  const me = useSuspenseQuery(meQuery);
  const list = useSuspenseQuery(tasksQuery);
  const projects = useSuspenseQuery(projectsQuery);
  const offline = useSyncStatus().state === 'offline';
  const now = useServerMinute(me.data.serverTime, me.dataUpdatedAt);
  if (isUnauthenticated(me.error)) return <Navigate to="/login" replace />;

  const project = projects.data.projects.find((p) => p.id === projectId);
  if (project === undefined) {
    return <GoneScreen title="This project doesn't exist any more" back="tasks" />;
  }
  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <SectionHeader>
        <Link to="/tasks" className={linkClass}>
          <span aria-hidden="true">←</span> Tasks
        </Link>
      </SectionHeader>
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-3 pb-24">
        <div className="flex items-center gap-3 px-1">
          <span
            aria-hidden="true"
            style={{ backgroundColor: groupColor(project.colorToken) }}
            className="size-4 shrink-0 rounded-full"
          />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-semibold tracking-tight break-words">{project.name}</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {project.archivedAt !== null && 'Archived · '}
              {progressLabel(project)}
            </p>
          </div>
          <Link
            to="/projects/$projectId/edit"
            params={{ projectId }}
            aria-label="Edit project"
            className={linkClass}
          >
            Edit
          </Link>
        </div>
        {offline && <OfflineNote />}
        <TaskList
          tasks={tasksIn(list.data.tasks, projectId)}
          label={project.name}
          profile={me.data.profile}
          now={now}
          offline={offline}
        />
        {/* An archived project is there to look at: a new task in it would be out of sight. */}
        {project.archivedAt === null && (
          <AddTask key={projectId} projectId={projectId} offline={offline} />
        )}
      </div>
    </main>
  );
}
