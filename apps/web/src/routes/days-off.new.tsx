import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { ScreenFrame } from '../components/ScreenFrame.tsx';
import { DaysOffForm } from '../days-off/DaysOffForm.tsx';
import { isUnauthenticated } from '../lib/api.ts';
import { meQuery } from '../lib/queries.ts';
import { requireSession } from '../lib/require-session.ts';
import { todayFor } from '../lib/time.ts';

// `/days-off/new`: add a holiday or days away. From the calendar's + menu, and the list.
export const Route = createFileRoute('/days-off/new')({
  beforeLoad: ({ context }) => requireSession(context.queryClient),
  component: NewDaysOffScreen,
});

function NewDaysOffScreen() {
  const me = useSuspenseQuery(meQuery);
  if (isUnauthenticated(me.error)) return <Navigate to="/login" replace />;
  return (
    <ScreenFrame title="Add days off" back="days-off">
      <DaysOffForm today={todayFor(me.data.profile)} />
    </ScreenFrame>
  );
}
