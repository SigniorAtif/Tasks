// What the server last said about something that's being changed. Several changes to it can be
// under way, each drawn on top of the one before. When one fails, the screen has to go back to
// what the server said, not to a guess of an earlier change, so they all share this value.

import type { QueryClient } from '@tanstack/react-query';

export interface Confirmed<T> {
  value: T;
  /** How many changes are using it. */
  users: number;
}

const held = new WeakMap<QueryClient, Map<string, Confirmed<unknown>>>();

/**
 * Joins the changes under way for `key`, or starts with `read()` if there are none. Call it
 * before drawing the change, and before any `await`: two changes made at the same moment would
 * otherwise each start their own.
 */
export function holdConfirmed<T>(
  queryClient: QueryClient,
  key: string,
  read: () => T,
): Confirmed<T> {
  const all = held.get(queryClient) ?? new Map<string, Confirmed<unknown>>();
  held.set(queryClient, all);
  const confirmed = (all.get(key) as Confirmed<T> | undefined) ?? { value: read(), users: 0 };
  confirmed.users += 1;
  all.set(key, confirmed);
  return confirmed;
}

/** A change is over. `true` if it was the last one. */
export function releaseConfirmed(
  queryClient: QueryClient,
  key: string,
  confirmed: Confirmed<unknown>,
): boolean {
  confirmed.users -= 1;
  if (confirmed.users > 0) return false;
  held.get(queryClient)?.delete(key);
  return true;
}
