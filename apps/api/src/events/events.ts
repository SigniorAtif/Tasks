// The `app_events` table: what the app counts for its own exit check (D-014, D-096).
// Every function takes the `UserScope` of the change it's about, so an event and its
// change are saved together or not at all.

import type { createEventSchema, EventName, Occurrence } from '@tasks/core';
import type { z } from 'zod';
import { appEvents } from '../db/schema.ts';
import type { UserScope } from '../db/user-scope.ts';

/** Records one event. Never put a note's text or a class's title in `props`. */
export async function recordEvent(
  scope: UserScope,
  name: EventName,
  props: Record<string, unknown> = {},
  id?: string,
): Promise<void> {
  await scope.tx
    .insert(appEvents)
    .values({ id, userId: scope.userId, name, props })
    .onConflictDoNothing({ target: appEvents.id });
}

/** Records what the phone reports (`POST /api/v1/events`). */
export function recordFromPhone(
  scope: UserScope,
  event: z.output<typeof createEventSchema>,
): Promise<void> {
  const { id, name, ...props } = event;
  return recordEvent(scope, name, props, id);
}

/**
 * Records a cancel or a restore, by comparing the occurrence before and after: a retry, a
 * new reason or a note changes neither, so it adds nothing.
 */
export async function recordStatus(
  scope: UserScope,
  before: Occurrence,
  after: Occurrence,
): Promise<void> {
  if (before.status === after.status) return;
  if (after.status === 'cancelled') {
    await recordEvent(scope, 'cancel', { occurrence: after.key, reason: after.cancelReason });
  } else {
    await recordEvent(scope, 'restore', { occurrence: after.key });
  }
}
