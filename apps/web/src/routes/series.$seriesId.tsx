import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { chainOf, lastPiece } from '@tasks/core';
import { useState } from 'react';
import { backFrom, type ClassBackTo, GoneScreen, ScreenFrame } from '../components/ScreenFrame.tsx';
import { isUnauthenticated } from '../lib/api.ts';
import { groupsQuery, meQuery, seriesListQuery } from '../lib/queries.ts';
import { requireSession } from '../lib/require-session.ts';
import { todayFor } from '../lib/time.ts';
import { SeriesForm } from '../series/SeriesForm.tsx';

// `/series/<id>`: the form to change or delete one class. The calendar's
// sheet opens it (`occurrence.seriesId`), and so do the lists of classes.
export const Route = createFileRoute('/series/$seriesId')({
  // The screen that opened it, as `fromParam` writes it.
  validateSearch: (search: Record<string, unknown>): { from?: string } =>
    typeof search.from === 'string' ? { from: search.from } : {},
  beforeLoad: ({ context }) => requireSession(context.queryClient),
  // The series comes from the list every screen shares (there's no "one
  // series" read yet), and the group select needs the groups.
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(seriesListQuery),
      context.queryClient.ensureQueryData(groupsQuery),
    ]);
  },
  component: EditSeriesRoute,
});

function EditSeriesRoute() {
  const { seriesId } = Route.useParams();
  const { from } = Route.useSearch();
  // A new id is a new form: `key` starts it from scratch rather than keeping
  // the last series' half-typed values.
  return <EditSeriesScreen key={seriesId} seriesId={seriesId} back={backFrom(from)} />;
}

function EditSeriesScreen({ seriesId, back }: { seriesId: string; back: ClassBackTo }) {
  const me = useSuspenseQuery(meQuery);
  const list = useSuspenseQuery(seriesListQuery);
  const groups = useSuspenseQuery(groupsQuery);

  // Any piece of a class whose timing changed opens the whole class: an old
  // occurrence names the piece it came from.
  const found = chainOf(list.data.series, seriesId);
  // The series as the screen first found it. After Delete, the refetched list
  // no longer has it; keep drawing the form for the moment until the app has
  // gone back, instead of flashing "doesn't exist".
  const [firstFound] = useState(found);
  const chain = found ?? firstFound;

  if (isUnauthenticated(me.error)) return <Navigate to="/login" replace />;
  if (chain === undefined) {
    return <GoneScreen title="This class doesn't exist any more" back={back} />;
  }

  return (
    <ScreenFrame title="Edit class" back={back}>
      <SeriesForm
        series={lastPiece(chain)}
        earlier={chain.slice(0, -1)}
        groups={groups.data.groups}
        today={todayFor(me.data.profile)}
        back={back}
      />
    </ScreenFrame>
  );
}
