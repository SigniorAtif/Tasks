import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { GoneScreen, ScreenFrame } from '../components/ScreenFrame.tsx';
import { GroupForm } from '../groups/GroupForm.tsx';
import { isUnauthenticated } from '../lib/api.ts';
import { groupsQuery, meQuery, seriesListQuery } from '../lib/queries.ts';
import { requireSession } from '../lib/require-session.ts';
import { todayFor } from '../lib/time.ts';
import { SeriesList } from '../series/SeriesList.tsx';
import { classesIn } from '../series/series-list.ts';

// `/groups/<id>`: one group's classes, and the form to change it. The Groups screen opens it from a row.
export const Route = createFileRoute('/groups/$groupId')({
  // `?classes=open` unfolds the list: a copy for the next semester lands on its classes.
  validateSearch: (search: Record<string, unknown>): { classes?: 'open' } =>
    search.classes === 'open' ? { classes: 'open' } : {},
  beforeLoad: ({ context }) => requireSession(context.queryClient),
  // The group comes from the list every screen shares (there's no "one group" read).
  // Only the groups are waited for: the calendar never loads the list of classes,
  // so a phone that goes offline may not have it, and the groups should still open.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(seriesListQuery);
    return context.queryClient.ensureQueryData(groupsQuery);
  },
  component: EditGroupRoute,
});

function EditGroupRoute() {
  const { groupId } = Route.useParams();
  const { classes } = Route.useSearch();
  // A new id is a new form: `key` starts it from scratch rather than keeping
  // the last group's half-typed values.
  return <EditGroupScreen key={groupId} groupId={groupId} unfolded={classes === 'open'} />;
}

function EditGroupScreen({ groupId, unfolded }: { groupId: string; unfolded: boolean }) {
  const me = useSuspenseQuery(meQuery);
  const groups = useSuspenseQuery(groupsQuery);
  const list = useQuery(seriesListQuery);
  const group = groups.data.groups.find((g) => g.id === groupId);

  if (isUnauthenticated(me.error)) return <Navigate to="/login" replace />;
  if (group === undefined) {
    return <GoneScreen title="This group doesn't exist any more" back="groups" />;
  }

  const today = todayFor(me.data.profile);
  const classes = classesIn(list.data?.series ?? [], groupId);
  return (
    <ScreenFrame title="Edit group" back="groups">
      {classes.length > 0 && (
        // Folded away: a semester's twenty classes would push the form off the screen.
        <details
          open={unfolded}
          className="rounded-xl p-4 ring-1 ring-slate-200 dark:ring-slate-800"
        >
          <summary className="cursor-pointer rounded font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600">
            {classes.length === 1 ? '1 class' : `${classes.length} classes`}
          </summary>
          <div className="mt-3">
            <SeriesList series={classes} group={group} today={today} />
          </div>
        </details>
      )}
      <GroupForm group={group} today={today} />
    </ScreenFrame>
  );
}
