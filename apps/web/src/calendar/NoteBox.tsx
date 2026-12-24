import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Occurrence } from '@tasks/core';
import { useEffect, useRef, useState } from 'react';
import { inputClass } from '../components/form-controls.tsx';
import { occurrenceName } from '../lib/occurrence-name.ts';
import { queueOccurrenceChange } from '../lib/occurrence-queue.ts';
import { noteQuery } from '../lib/queries.ts';
import { useQueuedChanges } from '../lib/use-queued-changes.ts';
import { linksIn, tooLong } from './model/note.ts';
import { names } from './model/queued.ts';

/** How long after the last key a note saves itself. */
const SAVE_AFTER_MS = 1_000;

/** Texts too long to save when their sheet closed, so opening it again brings them back. */
const unsaved = new Map<string, string>();

/**
 * The note of one class. It saves itself a second after the last key, when the sheet
 * closes and when the app goes to the background, through the offline queue.
 */
export function NoteBox({ occurrence, offline }: { occurrence: Occurrence; offline: boolean }) {
  const queryClient = useQueryClient();
  const name = occurrenceName(occurrence);
  const saved = useQuery(noteQuery(name));
  const waiting = useQueuedChanges().findLast((q) => 'note' in q.change && names(q, occurrence));

  // What's stored, newest first: the version on its way, then the server's. Until either is
  // known, a class whose block shows no note has none. `undefined`: there's one, not here yet.
  const stored =
    waiting && 'note' in waiting.change
      ? (waiting.change.note ?? '')
      : saved.data !== undefined
        ? (saved.data.note ?? '')
        : occurrence.notePreview === null
          ? ''
          : undefined;

  // What was typed since the sheet opened. `null`: nothing, so a newer answer may still show.
  const [typed, setTyped] = useState<string | null>(() => unsaved.get(occurrence.key) ?? null);
  const text = typed ?? stored ?? '';
  const problem = tooLong(text);

  const save = () => {
    if (typed === null || typed === stored) return;
    if (tooLong(typed) !== null) {
      unsaved.set(occurrence.key, typed);
      return;
    }
    unsaved.delete(occurrence.key);
    const note = typed.trim() === '' ? null : typed;
    if (note === (stored || null)) return;
    queueOccurrenceChange(queryClient, { ...name, title: occurrence.title, change: { note } });
  };
  // The newest `save`, for the moments below that outlive the render that set them up.
  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  useEffect(() => {
    if (typed === null) return;
    const timer = setTimeout(() => latest.current(), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  useEffect(() => {
    const whenHidden = () => {
      if (document.visibilityState === 'hidden') latest.current();
    };
    document.addEventListener('visibilitychange', whenHidden);
    return () => {
      document.removeEventListener('visibilitychange', whenHidden);
      latest.current();
    };
  }, []);

  if (stored === undefined && typed === null) {
    return (
      <div className="text-sm">
        <p className="font-medium">Note</p>
        <p className="mt-1 break-words">{occurrence.notePreview}</p>
        <p className="mt-1 text-slate-600 dark:text-slate-400">
          {offline || saved.isError
            ? "The whole note isn't on this phone yet. It needs a connection."
            : 'Loading the whole note…'}
        </p>
      </div>
    );
  }

  const links = linksIn(text);
  return (
    <div>
      <label htmlFor="note" className="mb-1 block text-sm font-medium">
        Note
      </label>
      <textarea
        id="note"
        rows={2}
        value={text}
        onChange={(e) => setTyped(e.target.value)}
        aria-invalid={problem !== null || undefined}
        aria-describedby={problem === null ? 'note-hint' : 'note-problem'}
        className={`${inputClass} field-sizing-content max-h-60 min-h-18 resize-none`}
      />
      {problem === null ? (
        <p id="note-hint" className="mt-1 text-xs text-slate-600 dark:text-slate-400">
          Saves by itself, for this class only.
        </p>
      ) : (
        <p id="note-problem" role="alert" className="mt-1 text-sm text-red-700 dark:text-red-400">
          {problem}
        </p>
      )}
      {links.length > 0 && (
        <ul aria-label="Links in the note" className="mt-2 flex flex-col gap-1 text-sm">
          {links.map((link) => (
            <li key={link}>
              <a
                href={link}
                target="_blank"
                rel="noopener noreferrer"
                className="block truncate rounded text-indigo-700 underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:text-indigo-300"
              >
                {link}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
