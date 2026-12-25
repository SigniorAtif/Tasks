import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { useServerMinute } from '../calendar/use-server-minute.ts';
import { AccountMenu } from '../components/AccountMenu.tsx';
import { OfflineNote } from '../components/form-controls.tsx';
import { SyncBadge } from '../components/SyncBadge.tsx';
import { isUnauthenticated } from '../lib/api.ts';
import { meQuery, tasksQuery } from '../lib/queries.ts';
import { requireSession } from '../lib/require-session.ts';
import { useSyncStatus } from '../lib/use-sync-status.ts';
import { AddTask } from '../tasks/AddTask.tsx';
import { TaskList } from '../tasks/TaskList.tsx';

// `/tasks`: the second section, beside the calendar. For now only the Misc list.
export const Route = createFileRoute('/tasks')({
  staticData: { section: 'tasks' },
  beforeLoad: ({ context }) => requireSession(context.queryClient),
  loader: ({ context }) => context.queryClient.ensureQueryData(tasksQuery),
  component: TasksScreen,
});

function TasksScreen() {
  const me = useSuspenseQuery(meQuery);
  const list = useSuspenseQuery(tasksQuery);
  const offline = useSyncStatus().state === 'offline';
  const now = useServerMinute(me.data.serverTime, me.dataUpdatedAt);
  if (isUnauthenticated(me.error)) return <Navigate to="/login" replace />;

  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      {/* As wide as the calendar's title bar: the account menu opens at its right end. */}
      <header className="flex items-center gap-3 px-3 py-2">
        <h1 className="flex-1 text-2xl font-semibold tracking-tight">Tasks</h1>
        <SyncBadge />
        <AccountMenu user={me.data.user} />
      </header>
      {/* The space at the end lets the add box scroll clear of a toast. */}
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-3 pb-24">
        {offline && <OfflineNote />}
        <section aria-labelledby="misc" className="flex flex-col gap-3">
          <h2 id="misc" className="px-1 text-sm font-semibold text-slate-600 dark:text-slate-400">
            Misc
          </h2>
          <TaskList
            tasks={list.data.tasks}
            label="Misc"
            profile={me.data.profile}
            now={now}
            offline={offline}
          />
          <AddTask offline={offline} />
        </section>
      </div>
    </main>
  );
}
