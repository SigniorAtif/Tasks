// What the phone tells the server for its usage counts: the app was opened, or a class
// looks wrong. The server counts everything else by itself.

import { type CreateEvent, type Occurrence, paths } from '@tasks/core';
import { apiSend, isUnauthenticated } from './api.ts';
import { newId } from './mutations.ts';
import { shouldRetryChange } from './occurrence-queue.ts';

const send = (event: CreateEvent) => apiSend<undefined>('POST', paths.events, event);

/** The first wait before trying an open again, doubled each time up to the longest. */
const FIRST_WAIT_MS = 2_000;
const LONGEST_WAIT_MS = 5 * 60_000;

/**
 * Records one launch. On a bad connection it keeps trying quietly while the app is open:
 * "used on 12 of 14 days" is judged by these. The id stays the same, so an open that did
 * arrive isn't counted twice. It never fails: a count isn't worth an error on the screen.
 */
export async function recordOpen(): Promise<void> {
  const open: CreateEvent = { id: newId(), name: 'open' };
  for (let wait = FIRST_WAIT_MS; ; wait = Math.min(wait * 2, LONGEST_WAIT_MS)) {
    try {
      return await send(open);
    } catch (error) {
      // Signed out: signing in starts the app again, and that launch is counted.
      if (isUnauthenticated(error) || !shouldRetryChange(error)) return;
    }
    await untilOnlineOr(wait);
  }
}

/** Resolves after `ms`, or as soon as the browser says it's back online. */
function untilOnlineOr(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener('online', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    window.addEventListener('online', done);
  });
}

/** Reports that this class is wrong on the calendar. `id` is made once per report. */
export const reportWrong = (id: string, { key, date }: Occurrence, text: string) =>
  send({ id, name: 'report', occurrence: key, day: date, text: text.trim() || null });
