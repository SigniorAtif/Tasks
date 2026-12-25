import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link, Navigate } from '@tanstack/react-router';
import { ScreenFrame } from '../components/ScreenFrame.tsx';
import { DaysOffList } from '../days-off/DaysOffList.tsx';
import { isUnauthenticated } from '../lib/api.ts';
import { daysOffQuery, meQuery } from '../lib/queries.ts';
import { requireSession } from '../lib/require-session.ts';
import { todayFor } from '../lib/time.ts';

// `/days-off`: every holiday and "I'm away", to look at and take back. From the account menu.
export const Route = createFileRoute('/days-off/')({
  beforeLoad: ({ context }) => requireSession(context.queryClient),
  loader: ({ context }) => context.queryClient.ensureQueryData(daysOffQuery),
  component: DaysOffScreen,
});

function DaysOffScreen() {
  const me = useSuspenseQuery(meQuery);
  const list = useSuspenseQuery(daysOffQuery);
  if (isUnauthenticated(me.error)) return <Navigate to="/login" replace />;
  return (
    <ScreenFrame
      title="Days off"
      back="calendar"
      action={
        <Link
          to="/days-off/new"
          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:bg-indigo-500 dark:hover:bg-indigo-400"
        >
          <span aria-hidden="true">+</span> Add
        </Link>
      }
    >
      <DaysOffList daysOff={list.data.daysOff} today={todayFor(me.data.profile)} />
    </ScreenFrame>
  );
}
