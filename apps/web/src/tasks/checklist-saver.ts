// What was typed in a task's checklist and isn't saved yet, and the saving of it. Kept apart
// from the drawing (Checklist.tsx), because all the ways a save can overlap with typing,
// closing and another save are in here.

import type { ChecklistItem, Task } from '@tasks/core';
import type { ChecklistChange } from './checklist.ts';

interface NewItem {
  id: string;
  text: string;
}

export interface SaverState {
  /** The box for a new item. */
  added: string;
  /** Item id → its text as typed. It stays here until the server has it. */
  renamed: Readonly<Record<string, string>>;
  /** New items that couldn't be saved, to send again. */
  failed: readonly NewItem[];
  /** How many changes are on their way. */
  saving: number;
  /** Why the last change wasn't saved. */
  error: string | null;
}

type Items = readonly Pick<ChecklistItem, 'id' | 'text'>[];

/** Whether closing the sheet would lose something. A text of an item that's gone doesn't count. */
export const hasUnsaved = ({ added, renamed, failed, saving }: SaverState, items: Items): boolean =>
  saving > 0 || added.trim() !== '' || failed.length > 0 || items.some(({ id }) => id in renamed);

export function createChecklistSaver({
  send,
  describe,
  newId,
}: {
  /** Sends one change, and answers with the task as it is then. */
  send: (change: ChecklistChange) => Promise<Task>;
  /** The reason a change failed, for people. */
  describe: (error: unknown) => string;
  newId: () => string;
}) {
  let state: SaverState = { added: '', renamed: {}, failed: [], saving: 0, error: null };
  const listeners = new Set<() => void>();
  const underWay = new Set<Promise<boolean>>();
  /** The texts on their way, so that leaving the box after Enter doesn't send one twice. */
  const sending = new Map<string, string>();

  const update = (change: Partial<SaverState>) => {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  };

  /** Sends a change. `true` once it's saved. */
  function save(change: ChecklistChange): Promise<Task | null> {
    update({ saving: state.saving + 1 });
    const answer = send(change).then(
      (task) => {
        update({ saving: state.saving - 1 });
        return task;
      },
      (error: unknown) => {
        update({ saving: state.saving - 1, error: describe(error) });
        return null;
      },
    );
    const done = answer.then((task) => task !== null);
    underWay.add(done);
    void done.then(() => underWay.delete(done));
    return answer;
  }

  async function add(item: NewItem): Promise<void> {
    const task = await save({ type: 'add', ...item });
    if (task === null) update({ failed: [...state.failed, item] });
  }

  async function rename(id: string, typed: string): Promise<void> {
    const text = typed.trim();
    sending.set(id, text);
    const task = await save({ type: 'edit', id, text });
    if (sending.get(id) === text) sending.delete(id);
    // Unless it was changed again in the meantime.
    if (task !== null && state.renamed[id] === typed) forget(id);
  }

  function forget(id: string) {
    const { [id]: _saved, ...renamed } = state.renamed;
    update({ renamed });
  }

  function saveRenamed(items: Items) {
    for (const { id, text } of items) {
      const typed = state.renamed[id];
      if (typed === undefined) continue;
      const wanted = typed.trim();
      // Emptied or as it was: it keeps its old text. Removing has its own button.
      if (wanted === '' || (wanted === text && !sending.has(id))) forget(id);
      else if (sending.get(id) !== wanted) void rename(id, typed);
    }
  }

  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    typeNew: (added: string) => update({ added }),
    typeText: (id: string, text: string) => update({ renamed: { ...state.renamed, [id]: text } }),

    /** A tick, or a removal. */
    change(change: ChecklistChange) {
      update({ error: null });
      void save(change);
    },

    /** Leaving an item's box: saves the texts that changed. */
    saveTexts(items: Items) {
      if (items.some(({ id }) => id in state.renamed)) update({ error: null });
      saveRenamed(items);
    },

    /** Enter, Add or Try again: saves everything typed. Failed items go again with their old id. */
    saveAll(items: Items) {
      const { failed } = state;
      const text = state.added.trim();
      update({ error: null, failed: [], added: '' });
      saveRenamed(items);
      for (const item of failed) void add(item);
      if (text !== '') void add({ id: newId(), text });
    },

    discard: (id: string) =>
      update({ failed: state.failed.filter((item) => item.id !== id), error: null }),

    /** Waits for whatever is on its way. `true` if all of it was saved. */
    async settled(): Promise<boolean> {
      const results: boolean[] = [];
      while (underWay.size > 0) results.push(...(await Promise.all(underWay)));
      return results.every(Boolean);
    },
  };
}

export type ChecklistSaver = ReturnType<typeof createChecklistSaver>;
