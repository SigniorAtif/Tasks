// A task's checklist in the app: one change to it, and what the list looks like after it.

import type { ChecklistItem } from '@tasks/core';
import { ApiError, describeError } from '../lib/api.ts';

/** One change to a checklist. The app makes the id of a new item, so a retry can't add it twice. */
export type ChecklistChange =
  | { type: 'add'; id: string; text: string }
  | { type: 'edit'; id: string; text?: string; done?: boolean }
  | { type: 'remove'; id: string };

/** The checklist with the change made, to show until the server answers. */
export function changedChecklist(
  items: readonly ChecklistItem[],
  change: ChecklistChange,
): ChecklistItem[] {
  switch (change.type) {
    case 'add':
      return [...items, { id: change.id, text: change.text, done: false }];
    case 'edit':
      return items.map((item) =>
        item.id === change.id
          ? { ...item, text: change.text ?? item.text, done: change.done ?? item.done }
          : item,
      );
    case 'remove':
      return items.filter((item) => item.id !== change.id);
  }
}

/** "2 of 5 ticked", or `null` without a checklist. */
export function checklistProgress(items: readonly ChecklistItem[]): string | null {
  if (items.length === 0) return null;
  return `${items.filter((item) => item.done).length} of ${items.length} ticked`;
}

/** Why a change to the checklist wasn't saved. The server's own reason if it refused the text. */
export function checklistProblem(error: unknown): string {
  const refusal = error instanceof ApiError ? error.errors[0]?.message : undefined;
  const reason = refusal === undefined ? describeError(error).message : `${refusal}.`;
  return `Not saved: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}`;
}
