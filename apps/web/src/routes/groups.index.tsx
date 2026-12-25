import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { ScreenFrame } from '../components/ScreenFrame.tsx';
import { GroupList, NewGroupLink } from '../groups/GroupList.tsx';
import { isUnauthenticated } from '../lib/api.ts';
import { groupsQuery, meQuery, seriesListQuery } from '../lib/queries.ts';
import { requireSession } from '../lib/require-session.ts';
import { todayFor } from '../lib/time.ts';
import { classesIn } from '../series/series-list.ts';

// `/groups`: every group, the running ones first, then the classes in no group
// and the archived groups.
// Reached from the account menu.
export const Route = createFileRoute('/groups/')({
  beforeLoad: ({ context }) => requireSession(context.queryClient),
  // From the cache when there is one (offline too), from the server otherwise.
  // Only the groups are waited for: the calendar never loads the list of classes,
  // so a phone that goes offline may not have it, and the groups should still open.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(seriesListQuery);
    return context.queryClient.ensureQueryData(groupsQuery);
  },
  component: GroupsRoute,
});

function GroupsRoute() {
  const me = useSuspenseQuery(meQuery);
  const groups = useSuspenseQuery(groupsQuery);
  const list = useQuery(seriesListQuery);

  // The session ended while the screen was open (a refetch got a 401).
  if (isUnauthenticated(me.error)) return <Navigate to="/login" replace />;

  return (
    <ScreenFrame title="Groups" back="calendar" action={<NewGroupLink />}>
      <GroupList
        groups={groups.data.groups}
        ungrouped={classesIn(list.data?.series ?? [], null)}
        today={todayFor(me.data.profile)}
      />
    </ScreenFrame>
  );
}
