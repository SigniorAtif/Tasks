// What the phone tells the server for its usage counts: the app was opened, or a class
// looks wrong. The server counts everything else by itself.

import { type CreateEvent, type Occurrence, paths } from '@tasks/core';
import { apiSend, NetworkError } from './api.ts';
import { newId } from './mutations.ts';

const send = (event: CreateEvent) => apiSend<undefined>('POST', paths.events, event);

/**
 * Records one launch. Opened with no signal, it's sent when the signal returns. It never
 * fails: a count isn't worth an error on the screen.
 */
export async function recordOpen(): Promise<void> {
  const open: CreateEvent = { id: newId(), name: 'open' };
  try {
    await send(open);
  } catch (error) {
    if (!(error instanceof NetworkError)) return;
    // The same id, so an open that did arrive isn't counted twice.
    window.addEventListener('online', () => void send(open).catch(() => {}), { once: true });
  }
}

/** Reports that this class is wrong on the calendar. `id` is made once per report. */
export const reportWrong = (id: string, { key, date }: Occurrence, text: string) =>
  send({ id, name: 'report', occurrence: key, day: date, text: text.trim() || null });
