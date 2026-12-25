import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { GoneScreen, ScreenFrame } from '../components/ScreenFrame.tsx';
import { SwapForm } from '../groups/SwapForm.tsx';
import { isUnauthenticated } from '../lib/api.ts';
import { groupsQuery, meQuery } from '../lib/queries.ts';
import { requireSession } from '../lib/require-session.ts';
import { todayFor } from '../lib/time.ts';

// `/groups/<id>/next`: copy the group for the next semester. Opened from its form.
export const Route = createFileRoute('/groups/$groupId_/next')({
  beforeLoad: ({ context }) => requireSession(context.queryClient),
  loader: ({ context }) => context.queryClient.ensureQueryData(groupsQuery),
  component: SwapScreen,
});

function SwapScreen() {
  const { groupId } = Route.useParams();
  const me = useSuspenseQuery(meQuery);
  const groups = useSuspenseQuery(groupsQuery);
  const group = groups.data.groups.find((g) => g.id === groupId);

  if (isUnauthenticated(me.error)) return <Navigate to="/login" replace />;
  if (group === undefined) {
    return <GoneScreen title="This group doesn't exist any more" back="groups" />;
  }
  return (
    <ScreenFrame title="Start next semester" back={{ groupId }}>
      <SwapForm group={group} today={todayFor(me.data.profile)} />
    </ScreenFrame>
  );
}
