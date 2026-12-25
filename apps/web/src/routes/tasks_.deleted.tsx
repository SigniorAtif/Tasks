import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { type Instant, taskRef } from '@tasks/core';
import { useRef } from 'react';
import { dayLabel } from '../calendar/model/format.ts';
import {
  neutralTone,
  OFFLINE_NOTE_ID,
  OfflineNote,
  quietButton,
} from '../components/form-controls.tsx';
import { rowsClass } from '../components/rows.tsx';
import { ScreenFrame } from '../components/ScreenFrame.tsx';
import { useToast } from '../components/toast-context.ts';
import { isUnauthenticated } from '../lib/api.ts';
import { meQuery, trashQuery } from '../lib/queries.ts';
import { requireSession } from '../lib/require-session.ts';
import { todayFor } from '../lib/time.ts';
import { useSyncStatus } from '../lib/use-sync-status.ts';
import { useRestoreProject } from '../projects/project-changes.ts';
import { useRestoreTask } from '../tasks/task-changes.ts';
import { projectContents, restoreProblem, TRASH_NOTE } from '../tasks/trash.ts';

// `/tasks/deleted`: "Recently deleted". Opened from the end of the Tasks screen.
export const Route = createFileRoute('/tasks_/deleted')({
  beforeLoad: ({ context }) => requireSession(context.queryClient),
  loader: ({ context }) => context.queryClient.ensureQueryData(trashQuery),
  component: DeletedScreen,
});

function DeletedScreen() {
  const me = useSuspenseQuery(meQuery);
  const trash = useSuspenseQuery(trashQuery);
  const offline = useSyncStatus().state === 'offline';
  const toast = useToast();
  const restoreTask = useRestoreTask();
  const restoreProject = useRestoreProject();
  const list = useRef<HTMLDivElement>(null);
  if (isUnauthenticated(me.error)) return <Navigate to="/login" replace />;

  const { projects, tasks } = trash.data;
  const busy = restoreTask.isPending || restoreProject.isPending;
  const deletedOn = (at: Instant) =>
    `deleted ${dayLabel(todayFor(me.data.profile, Date.parse(at)))}`;

  const restore = async (name: string, request: Promise<unknown>, where = '') => {
    try {
      await request;
      toast({ text: `Restored${where}: ${name}` });
      // The button that had the focus goes away with its row.
      list.current?.focus();
    } catch (error) {
      toast({ text: restoreProblem(name, error) });
    }
  };

  const row = (id: string, name: string, about: string, onRestore: () => void) => (
    <li key={id} className="flex items-center gap-3 px-4 py-3">
      <span className="min-w-0 flex-1">
        <span className="block break-words">{name}</span>
        <span className="block text-sm text-slate-600 dark:text-slate-400">{about}</span>
      </span>
      <button
        type="button"
        onClick={onRestore}
        disabled={offline || busy}
        aria-label={`Restore ${name}`}
        aria-describedby={offline ? OFFLINE_NOTE_ID : undefined}
        className={`${quietButton} ${neutralTone} shrink-0`}
      >
        Restore
      </button>
    </li>
  );

  return (
    <ScreenFrame title="Recently deleted" back="tasks">
      <div ref={list} tabIndex={-1} className="flex flex-col gap-4 outline-none">
        <p className="text-slate-600 dark:text-slate-400">{TRASH_NOTE}</p>
        {offline && <OfflineNote />}
        {projects.length + tasks.length === 0 ? (
          <p>Nothing was deleted.</p>
        ) : (
          <ul aria-label="Recently deleted" className={rowsClass}>
            {projects.map((project) =>
              row(
                project.id,
                project.name,
                `${projectContents(project)} · ${deletedOn(project.deletedAt)}`,
                () => void restore(project.name, restoreProject.mutateAsync(project.id)),
              ),
            )}
            {tasks.map((task) =>
              row(
                task.id,
                task.title,
                `${taskRef(task)} · ${deletedOn(task.deletedAt)}`,
                () =>
                  void restore(
                    task.title,
                    restoreTask.mutateAsync(task.id),
                    task.projectDeleted ? ' to Misc' : '',
                  ),
              ),
            )}
          </ul>
        )}
      </div>
    </ScreenFrame>
  );
}
