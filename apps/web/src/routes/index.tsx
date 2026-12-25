import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { CalendarScreen } from '../calendar/CalendarScreen.tsx';
import { AccountMenu } from '../components/AccountMenu.tsx';
import { AddMenu } from '../components/AddMenu.tsx';
import { Logo } from '../components/Logo.tsx';
import { SyncBadge } from '../components/SyncBadge.tsx';
import { isUnauthenticated } from '../lib/api.ts';
import { meQuery, projectsQuery, tasksQuery } from '../lib/queries.ts';
import { requireSession } from '../lib/require-session.ts';

// `/`, the home screen: this week's calendar, a menu to add things, the
// "offline · last synced" badge, and the account menu (sign out, deployed
// commit) behind the avatar. Tapping a class opens its sheet (CalendarScreen).
export const Route = createFileRoute('/')({
  staticData: { section: 'calendar' },
  // No session → /login before anything draws; offline, the user saved on the
  // device counts (src/lib/require-session.ts).
  beforeLoad: ({ context }) => requireSession(context.queryClient),
  // Not for this screen: so the Tasks tab opens at once, and also with no signal.
  loader: ({ context: { queryClient } }) => {
    void queryClient.prefetchQuery(tasksQuery);
    void queryClient.prefetchQuery(projectsQuery);
  },
  component: HomeScreen,
});

function HomeScreen() {
  // Already in the cache (beforeLoad put it there), so this never waits.
  const me = useSuspenseQuery(meQuery);

  // The session ended while the screen was open (a refetch got a 401).
  if (isUnauthenticated(me.error)) return <Navigate to="/login" replace />;

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <CalendarScreen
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
              <AddMenu />
              <AccountMenu user={me.data.user} />
            </span>
          </>
        }
      />
    </main>
  );
}
