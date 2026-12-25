import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { ScreenFrame } from '../components/ScreenFrame.tsx';
import { ExtraForm } from '../extras/ExtraForm.tsx';
import { isUnauthenticated } from '../lib/api.ts';
import { groupsQuery, meQuery, seriesListQuery } from '../lib/queries.ts';
import { requireSession } from '../lib/require-session.ts';
import { todayFor } from '../lib/time.ts';

// `/extras/new`: add one class the timetable doesn't have. From the calendar's + menu.
export const Route = createFileRoute('/extras/new')({
  beforeLoad: ({ context }) => requireSession(context.queryClient),
  // The class select needs both, from the cache when there is one (offline too).
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(groupsQuery),
      context.queryClient.ensureQueryData(seriesListQuery),
    ]);
  },
  component: NewExtraScreen,
});

function NewExtraScreen() {
  const me = useSuspenseQuery(meQuery);
  const groups = useSuspenseQuery(groupsQuery);
  const list = useSuspenseQuery(seriesListQuery);

  // The session ended while the screen was open (a refetch got a 401).
  if (isUnauthenticated(me.error)) return <Navigate to="/login" replace />;

  return (
    <ScreenFrame title="Add an extra class" back="calendar">
      <ExtraForm
        groups={groups.data.groups}
        series={list.data.series}
        today={todayFor(me.data.profile)}
      />
    </ScreenFrame>
  );
}
