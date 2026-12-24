// The writes the screens make, as TanStack Query mutations. A mutation is a
// request that changes something on the server: it isn't cached like a read,
// but TanStack Query tracks whether it's running or failed, and what to do
// once it worked. Usually that's marking the cached reads the change makes out
// of date ("invalidating" them), so they're fetched again. A cancel or
// restore of one occurrence instead gets the occurrence back and puts it
// straight into the cached calendar weeks, with no refetch.
//
// Writes are online-only (D-048): nothing is queued while offline, and the
// screens disable their buttons instead. The one exception is the cancel or
// restore of one occurrence, which is queued (occurrence-queue.ts) so it works with no signal.

import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  type CalendarResponse,
  type CreateDaysOff,
  type CreateExtra,
  type CreateGroup,
  type CreateSeries,
  type DaysOffList,
  extraIdOf,
  type ISODate,
  type Occurrence,
  paths,
  type ScheduleGroup,
  type Series,
  type SwapGroup,
  type UpdateGroup,
  type UpdateOccurrence,
  type UpdateSeries,
} from '@tasks/core';
import { v7 as uuidv7 } from 'uuid';
import type { Placement } from '../calendar/model/placement.ts';
import { ApiError, apiSend } from './api.ts';
import { daysOffQuery, groupsQuery, seriesListQuery } from './queries.ts';

/**
 * An id for a row the app is about to create: a UUIDv7, made here on the phone
 * rather than by the server (D-034). Make it once per thing being created and
 * keep it until the create has worked. If the answer is lost and the user taps
 * Save again, the same id goes again, and the server answers with the row it
 * already made instead of making a second one (D-042).
 */
export function newId(): string {
  return uuidv7();
}

/**
 * Marks every cached read a calendar write can change as out of date. Screens
 * showing them fetch again now; the rest fetch when they're next shown. The
 * returned promise waits for the refetches of what's on screen.
 */
export async function invalidateAfterWrite(
  queryClient: QueryClient,
  { groups = false }: { groups?: boolean } = {},
): Promise<void> {
  await Promise.all([
    // A prefix: every cached window, `['calendar', from, to]`, whatever its dates.
    queryClient.invalidateQueries({ queryKey: ['calendar'] }),
    queryClient.invalidateQueries({ queryKey: seriesListQuery.queryKey }),
    groups ? queryClient.invalidateQueries({ queryKey: groupsQuery.queryKey }) : undefined,
  ]);
}

// The requests themselves, as plain functions: easy to test without React.

/** `POST /api/v1/groups`. 201 with the new group, or 200 with the existing one for a repeated id. */
export function createGroup(input: CreateGroup): Promise<ScheduleGroup> {
  return apiSend<ScheduleGroup>('POST', paths.groups, input);
}

/** `PATCH /api/v1/groups/:id` with only the fields that changed. */
export function updateGroup({ id, changes }: { id: string; changes: UpdateGroup }) {
  return apiSend<ScheduleGroup>('PATCH', `${paths.groups}/${id}`, changes);
}

/** `POST /api/v1/groups/:id/swap`: the group copied for the next semester. */
export function swapGroup({ id, swap }: { id: string; swap: SwapGroup }) {
  return apiSend<ScheduleGroup>('POST', `${paths.groups}/${id}/swap`, swap);
}

/** `POST /api/v1/series`. Same idempotent answer as `createGroup`. */
export function createSeries(input: CreateSeries): Promise<Series> {
  return apiSend<Series>('POST', paths.series, input);
}

/** `PATCH /api/v1/series/:id` with only the fields that changed. */
export function updateSeries({ id, changes }: { id: string; changes: UpdateSeries }) {
  return apiSend<Series>('PATCH', `${paths.series}/${id}`, changes);
}

/**
 * `DELETE` the row at `path`. A 404 counts as done: the row is gone either
 * way. That happens when an earlier try worked but its answer was lost, so the
 * user tapped Delete again.
 */
async function deleteRow(path: string): Promise<void> {
  try {
    await apiSend<undefined>('DELETE', path);
  } catch (error) {
    if (error instanceof ApiError && error.code === 'not_found') return;
    throw error;
  }
}

/** `DELETE /api/v1/series/:id`: the series and its overrides. */
export const deleteSeries = (id: string) => deleteRow(`${paths.series}/${id}`);

/** `DELETE /api/v1/groups/:id`: the group, its series and their overrides. */
export const deleteGroup = (id: string) => deleteRow(`${paths.groups}/${id}`);

/** `POST /api/v1/days-off`. The same `batchId` again replaces the batch. */
export function saveDaysOff(input: CreateDaysOff): Promise<DaysOffList> {
  return apiSend<DaysOffList>('POST', paths.daysOff, input);
}

/** A batch of days off, or one `day` of it. */
export interface DaysOffToRemove {
  batchId: string;
  day?: ISODate | undefined;
}

/** `DELETE /api/v1/days-off/:batchId`, or `/:batchId/:day` for one day. */
export const deleteDaysOff = ({ batchId, day }: DaysOffToRemove) =>
  deleteRow(`${paths.daysOff}/${batchId}${day === undefined ? '' : `/${day}`}`);

/** Which occurrence: its series and the date the rule generated (D-022), or an extra's id. */
export interface OccurrenceName {
  seriesId: string;
  /** `null` for an extra. */
  originalDate: ISODate | null;
  extraId?: string | undefined;
}

/** What to call `occ` in a change to it. */
export const occurrenceName = (occ: Occurrence): OccurrenceName => ({
  seriesId: occ.seriesId,
  originalDate: occ.originalDate,
  ...(occ.extra && { extraId: extraIdOf(occ) }),
});

/** A change to one occurrence. */
export interface OccurrenceChange extends OccurrenceName {
  change: UpdateOccurrence;
}

/**
 * `PATCH /api/v1/occurrences/:seriesId/:originalDate`: cancel, restore, change the
 * reason, move or put back. An extra has an address of its own, `/api/v1/extras/:id`. Answers with the occurrence as the server now computes it. Sending the
 * same change twice is harmless.
 */
export function changeOccurrence({
  seriesId,
  originalDate,
  extraId,
  change,
}: OccurrenceChange): Promise<Occurrence> {
  const path =
    extraId === undefined
      ? `${paths.occurrences}/${seriesId}/${originalDate}`
      : `${paths.extras}/${extraId}`;
  return apiSend<Occurrence>('PATCH', path, change);
}

/**
 * Moves one occurrence, or puts it back with `move: null`. The weeks are fetched again also
 * when it fails: a lost answer can hide a move that worked.
 */
export async function moveOccurrence(
  queryClient: QueryClient,
  { occurrence, move }: { occurrence: Occurrence; move: Placement | null },
): Promise<Occurrence> {
  try {
    return await changeOccurrence({ ...occurrenceName(occurrence), change: { move } });
  } finally {
    await queryClient.invalidateQueries({ queryKey: ['calendar'] });
  }
}

/** `POST /api/v1/extras`: the same `id` again corrects it, so a retry never adds a second one. */
export function useSaveExtra() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateExtra) => apiSend<Occurrence>('POST', paths.extras, input),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['calendar'] }),
  });
}

/** `DELETE /api/v1/extras/:id`. One already gone counts as removed: a retry says so too. */
export async function removeExtra(queryClient: QueryClient, id: string): Promise<void> {
  try {
    await deleteRow(`${paths.extras}/${id}`);
  } finally {
    await queryClient.invalidateQueries({ queryKey: ['calendar'] });
  }
}

/**
 * Puts an occurrence the server sent into every cached calendar window that
 * shows it, in place of the old copy. Windows without it are left alone, so
 * nothing is fetched again.
 */
export function putOccurrence(queryClient: QueryClient, occurrence: Occurrence): void {
  const replaced = (list: Occurrence[]) =>
    list.map((o) => (o.key === occurrence.key ? occurrence : o));
  queryClient.setQueriesData<CalendarResponse>({ queryKey: ['calendar'] }, (window) => {
    // A moved one can be in two weeks: where it is, and the mark where it was.
    const shown = [...(window?.occurrences ?? []), ...(window?.ghosts ?? [])];
    if (!window || !shown.some((o) => o.key === occurrence.key)) return window;
    return {
      ...window,
      occurrences: replaced(window.occurrences),
      ghosts: replaced(window.ghosts),
    };
  });
}

// The hooks the screens use. Returning the invalidation from `onSuccess` keeps
// the mutation "pending" until the refetches of what's on screen are back, so
// a screen never shows the old data after saying "saved".

export function useCreateGroup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createGroup,
    onSuccess: () => invalidateAfterWrite(queryClient, { groups: true }),
  });
}

/** A group's colour and last day show on the calendar, so the weeks are fetched again too. */
export function useUpdateGroup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateGroup,
    onSuccess: () => invalidateAfterWrite(queryClient, { groups: true }),
  });
}

/** Its series go with it, off the calendar and the series list. */
export function useDeleteGroup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteGroup,
    onSuccess: () => invalidateAfterWrite(queryClient, { groups: true }),
  });
}

export function useSwapGroup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: swapGroup,
    onSuccess: () => invalidateAfterWrite(queryClient, { groups: true }),
  });
}

/**
 * Takes a swap back: `old`, when the swap ended it, gets the last day it had, then the
 * new group goes. A plain function, since the screen that made the swap is gone by then.
 * The old group first: if the second step fails, no semester is left without its classes.
 */
export async function undoSwap(
  queryClient: QueryClient,
  { made, old }: { made: string; old: Pick<ScheduleGroup, 'id' | 'untilDate'> | undefined },
): Promise<void> {
  try {
    if (old) await updateGroup({ id: old.id, changes: { untilDate: old.untilDate } });
    await deleteGroup(made);
  } finally {
    await invalidateAfterWrite(queryClient, { groups: true });
  }
}

/** After a write that failed too: a lost answer can hide one that worked. */
const daysOffChanged = (queryClient: QueryClient) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: ['calendar'] }),
    queryClient.invalidateQueries({ queryKey: daysOffQuery.queryKey }),
  ]);

export function useSaveDaysOff() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: saveDaysOff, onSettled: () => daysOffChanged(queryClient) });
}

export function useRemoveDaysOff() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: deleteDaysOff, onSettled: () => daysOffChanged(queryClient) });
}

/** Undo of a batch, from a toast: a plain function, since its form is gone by then. */
export async function removeDaysOff(queryClient: QueryClient, what: DaysOffToRemove) {
  try {
    await deleteDaysOff(what);
  } finally {
    await daysOffChanged(queryClient);
  }
}

export function useCreateSeries() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createSeries,
    onSuccess: () => invalidateAfterWrite(queryClient),
  });
}

export function useUpdateSeries() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateSeries,
    onSuccess: () => invalidateAfterWrite(queryClient),
  });
}

export function useDeleteSeries() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteSeries,
    onSuccess: () => invalidateAfterWrite(queryClient),
  });
}
