import { type ChecklistItem, MAX_CHECKLIST_ITEMS, MAX_TASK_TITLE } from '@tasks/core';
import { type KeyboardEvent, useRef } from 'react';
import {
  inputClass,
  neutralTone,
  OFFLINE_NOTE_ID,
  quietButton,
} from '../components/form-controls.tsx';
import type { ChecklistChange } from './checklist.ts';

/** What's typed in the checklist and not saved yet. The sheet keeps it, so it can warn. */
export interface ChecklistDrafts {
  /** The box for a new item. */
  added: string;
  /** Item id → its text as typed. */
  renamed: Readonly<Record<string, string>>;
}

export const NO_DRAFTS: ChecklistDrafts = { added: '', renamed: {} };

export const hasDrafts = (drafts: ChecklistDrafts): boolean =>
  drafts.added.trim() !== '' || Object.keys(drafts.renamed).length > 0;

/**
 * The checklist in the task's sheet. Unlike the fields above it, it saves as you go: a tick at
 * once, a text on Enter or when you leave its box.
 */
export function Checklist({
  items,
  drafts,
  onDrafts,
  onChange,
  onSaveDrafts,
  error,
  offline,
}: {
  items: readonly ChecklistItem[];
  drafts: ChecklistDrafts;
  onDrafts: (change: (drafts: ChecklistDrafts) => ChecklistDrafts) => void;
  /** A tick or a removal: saved right away. */
  onChange: (change: ChecklistChange) => void;
  /** Saves what was typed: the changed texts, and with `withNew` the new item too. */
  onSaveDrafts: (what: { withNew: boolean }) => void;
  /** Why the last change wasn't saved. */
  error: string | null;
  offline: boolean;
}) {
  const newItem = useRef<HTMLInputElement>(null);
  const full = items.length >= MAX_CHECKLIST_ITEMS;
  const offlineNote = offline ? { 'aria-describedby': OFFLINE_NOTE_ID } : {};
  // Enter in a form's box presses Save. Here it saves the item, and the sheet stays open.
  const onEnter = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onSaveDrafts({ withNew: true });
  };

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">Checklist</legend>
      {items.length > 0 && (
        <ul className="flex flex-col">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={item.done}
                disabled={offline}
                onChange={() => onChange({ type: 'edit', id: item.id, done: !item.done })}
                aria-label={item.text}
                {...offlineNote}
                className="size-5 shrink-0 accent-indigo-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-60"
              />
              <input
                aria-label={`Text of ${item.text}`}
                value={drafts.renamed[item.id] ?? item.text}
                readOnly={offline}
                {...offlineNote}
                onChange={(event) => {
                  const text = event.target.value;
                  onDrafts((now) => ({ ...now, renamed: { ...now.renamed, [item.id]: text } }));
                }}
                onKeyDown={onEnter}
                onBlur={() => {
                  if (Object.keys(drafts.renamed).length > 0) onSaveDrafts({ withNew: false });
                }}
                maxLength={MAX_TASK_TITLE}
                autoComplete="off"
                className={`min-w-0 flex-1 rounded bg-transparent px-1 py-2 focus-visible:outline-2 focus-visible:outline-indigo-600 ${item.done ? 'text-slate-500 line-through dark:text-slate-400' : ''}`}
              />
              <button
                type="button"
                aria-label={`Remove ${item.text}`}
                disabled={offline}
                {...offlineNote}
                onClick={() => {
                  onChange({ type: 'remove', id: item.id });
                  // The button goes away with its row.
                  newItem.current?.focus();
                }}
                className="grid size-10 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:opacity-60 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="size-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <input
          ref={newItem}
          aria-label="Add to the checklist"
          placeholder={full ? `${MAX_CHECKLIST_ITEMS} items: that's all it holds` : 'Add an item'}
          value={drafts.added}
          readOnly={full || offline}
          {...offlineNote}
          onChange={(event) => {
            const added = event.target.value;
            onDrafts((now) => ({ ...now, added }));
          }}
          onKeyDown={onEnter}
          maxLength={MAX_TASK_TITLE}
          autoComplete="off"
          enterKeyHint="done"
          className={inputClass}
        />
        <button
          type="button"
          onClick={() => {
            onSaveDrafts({ withNew: true });
            newItem.current?.focus();
          }}
          disabled={offline || drafts.added.trim() === ''}
          {...offlineNote}
          className={`${quietButton} ${neutralTone} shrink-0`}
        >
          Add
        </button>
      </div>
      <p role="status" className="text-sm font-medium text-red-700 empty:hidden dark:text-red-400">
        {error}
      </p>
    </fieldset>
  );
}
