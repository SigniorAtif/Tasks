import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { useState } from 'react';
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
  const found = groups.data.groups.find((g) => g.id === groupId);
  // As the screen first found it: the refetch after the swap already has the new last
  // day, and Undo needs the old one.
  const [group] = useState(found);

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
