import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import type { Task } from '@tasks/core';
import { type Ref, useRef, useState } from 'react';
import { CalendarScreen } from '../calendar/CalendarScreen.tsx';
import { useMediaQuery } from '../calendar/use-media-query.ts';
import { AccountMenu } from '../components/AccountMenu.tsx';
import { AddMenu } from '../components/AddMenu.tsx';
import { Logo } from '../components/Logo.tsx';
import { SyncBadge } from '../components/SyncBadge.tsx';
import { isUnauthenticated } from '../lib/api.ts';
import { meQuery, projectsQuery, tasksQuery } from '../lib/queries.ts';
import { requireSession } from '../lib/require-session.ts';
import { useShortcut } from '../lib/shortcuts.ts';
import { useSyncStatus } from '../lib/use-sync-status.ts';
import { OpenedTask } from '../tasks/OpenedTask.tsx';
import { usePanelShown } from '../tasks/panel.ts';
import { TASK_PANEL_ID, TaskPanel } from '../tasks/TaskPanel.tsx';

// `/`, the home screen: this week's calendar, a menu to add things, the
// "offline · last synced" badge, and the account menu (sign out, deployed
// commit) behind the avatar. On a wide screen the open tasks stand beside the week. Tapping a class opens its sheet (CalendarScreen).
export const Route = createFileRoute('/')({
  staticData: { section: 'calendar' },
  // No session → /login before anything draws; offline, the user saved on the
  // device counts (src/lib/require-session.ts).
  beforeLoad: ({ context }) => requireSession(context.queryClient),
  // So the Tasks tab and the panel open at once, and also with no signal.
  loader: ({ context: { queryClient } }) => {
    void queryClient.prefetchQuery(tasksQuery);
    void queryClient.prefetchQuery(projectsQuery);
  },
  component: HomeScreen,
});

/** From this width there's room for the tasks beside the week. */
const PANEL_QUERY = '(min-width: 1024px)';

function HomeScreen() {
  // Already in the cache (beforeLoad put it there), so this never waits.
  const me = useSuspenseQuery(meQuery);

  const wide = useMediaQuery(PANEL_QUERY);
  const [panelShown, togglePanel] = usePanelShown();
  const panelButton = useRef<HTMLButtonElement>(null);
  const switchPanel = () => {
    // Hiding the panel would take the focus along.
    if (document.getElementById(TASK_PANEL_ID)?.contains(document.activeElement)) {
      panelButton.current?.focus();
    }
    togglePanel();
  };
  useShortcut(']', wide ? switchPanel : null);
  // Here and not in the panel: the sheet has to stay when its row, its list or the whole panel
  // goes away, as when the window gets narrower.
  const [openedTask, setOpenedTask] = useState<Task | null>(null);
  const offline = useSyncStatus().state === 'offline';

  // The session ended while the screen was open (a refetch got a 401).
  if (isUnauthenticated(me.error)) return <Navigate to="/login" replace />;

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <CalendarScreen
        beside={wide && panelShown && <TaskPanel onOpen={setOpenedTask} />}
        leading={
          <span className="flex shrink-0 items-center gap-2">
            <Logo className="size-8" />
            <span className="hidden text-lg font-semibold md:inline">Tasks</span>
          </span>
        }
        trailing={
          <>
            {/* On a phone the title bar has no room for it, so it gets a line of its
                own under the buttons; from 1024 px it stays here, before them. Empty
                (zero height) while online and up to date. */}
            <div className="order-last basis-full lg:order-none lg:basis-auto">
              <SyncBadge />
            </div>
            <span className="flex shrink-0 items-center gap-2">
              {wide && <PanelButton ref={panelButton} shown={panelShown} onClick={switchPanel} />}
              <AddMenu />
              <AccountMenu user={me.data.user} />
            </span>
          </>
        }
      />
      {openedTask !== null && (
        <OpenedTask
          task={openedTask}
          offline={offline}
          onClose={() => {
            setOpenedTask(null);
            // The row gets the focus back by itself, unless it's gone.
            if (document.activeElement === document.body) {
              document.getElementById(TASK_PANEL_ID)?.focus();
            }
          }}
        />
      )}
    </main>
  );
}

/** Shows or hides the tasks beside the week, like the `]` key. */
function PanelButton({
  ref,
  shown,
  onClick,
}: {
  ref: Ref<HTMLButtonElement>;
  shown: boolean;
  onClick: () => void;
}) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label="Tasks beside the week"
      title={`${shown ? 'Hide' : 'Show'} tasks ( ] )`}
      aria-expanded={shown}
      aria-controls={shown ? TASK_PANEL_ID : undefined}
      aria-keyshortcuts="]"
      onClick={onClick}
      className="grid size-9 place-items-center rounded-lg hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 aria-expanded:text-indigo-700 dark:hover:bg-slate-800 dark:aria-expanded:text-indigo-400"
    >
      <svg
        viewBox="0 0 24 24"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4 5h16v14H4zM14.5 5v14" />
      </svg>
    </button>
  );
}
