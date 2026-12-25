import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Occurrence } from '@tasks/core';
import { useEffect, useRef, useState } from 'react';
import { inputClass } from '../components/form-controls.tsx';
import { occurrenceName } from '../lib/occurrence-name.ts';
import { queueOccurrenceChange } from '../lib/occurrence-queue.ts';
import { noteQuery } from '../lib/queries.ts';
import { useQueuedChanges } from '../lib/use-queued-changes.ts';
import { boxText, linksIn, noteToSave, tooLong, withLateNote } from './model/note.ts';
import { isAbout } from './model/queued.ts';

/** How long after the last key a note saves itself. */
const SAVE_AFTER_MS = 1_000;

/** Texts too long to save when their sheet closed, so opening it again brings them back. */
const unsaved = new Map<string, { text: string; known: ReadonlySet<string> }>();

/**
 * The note of one class. It saves itself a second after the last key, when the sheet
 * closes and when the app goes to the background, through the offline queue.
 */
export function NoteBox({ occurrence, offline }: { occurrence: Occurrence; offline: boolean }) {
  const queryClient = useQueryClient();
  const name = occurrenceName(occurrence);
  const saved = useQuery(noteQuery(name));
  const waiting = useQueuedChanges().findLast((q) => 'note' in q.change && isAbout(q, occurrence));

  // What's stored, newest first: the version on its way, then the server's. Until either is
  // known, a class whose block shows no note has none. `undefined`: there's one, not here yet.
  const stored =
    waiting && 'note' in waiting.change
      ? boxText(waiting.change.note)
      : saved.data !== undefined
        ? boxText(saved.data.note)
        : occurrence.notePreview === null
          ? ''
          : undefined;

  // What was typed since the sheet opened. `null`: nothing, so a newer answer may still show.
  const [kept] = useState(() => unsaved.get(occurrence.key));
  const [typed, setTyped] = useState<string | null>(kept?.text ?? null);
  const text = typed ?? stored ?? '';
  const problem = tooLong(text);
  // The texts this box began from or sent (`withLateNote`), and the last one of them.
  const known = useRef(new Set(kept?.known));
  const last = useRef<string | undefined>(undefined);

  function type(next: string) {
    if (typed === null) {
      last.current = stored ?? '';
      known.current.add(last.current);
    }
    // The server can't store this character, which a paste can bring along.
    setTyped(next.replaceAll('\0', ''));
  }

  // The server's note arrived after the typing began. One written on another device isn't
  // overwritten without having been seen.
  const late = saved.data === undefined ? undefined : boxText(saved.data.note);
  const superseded = waiting !== undefined;
  useEffect(() => {
    if (late === undefined) return;
    const before = new Set(known.current);
    // With a version on its way, the server's is the one that version was written over.
    if (!superseded) {
      setTyped((now) => (now === null ? null : withLateNote(now, late, before)));
    }
    known.current.add(late);
  }, [late, superseded]);

  const save = () => {
    if (typed === null) return;
    const next = noteToSave(typed, last.current ?? stored ?? '');
    if (next.do === 'keep') unsaved.set(occurrence.key, { text: typed, known: known.current });
    else unsaved.delete(occurrence.key);
    if (next.do !== 'save') return;
    last.current = boxText(next.note);
    known.current.add(last.current);
    queueOccurrenceChange(queryClient, {
      ...name,
      title: occurrence.title,
      change: { note: next.note },
    });
  };
  // The newest `save`, for the moments below that outlive the render that set them up.
  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  // Not while the server's note is still on its way: it may need to be kept too.
  const settled = !saved.isFetching || saved.isFetchedAfterMount;
  useEffect(() => {
    if (typed === null || !settled) return;
    const timer = setTimeout(() => latest.current(), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [typed, settled]);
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
        onChange={(e) => type(e.target.value)}
        aria-invalid={problem !== null || undefined}
        aria-describedby={problem === null ? 'note-hint' : 'note-problem'}
        className={`${inputClass} field-sizing-content max-h-60 min-h-18 resize-none`}
      />
      {problem === null ? (
        <p id="note-hint" className="mt-1 text-xs text-slate-600 dark:text-slate-400">
          Saves by itself, for this class only.
        </p>
      ) : (
        <div id="note-problem" className="mt-1 text-sm text-red-700 dark:text-red-400">
          {/* Only the limit is read out: the count changes with every word. */}
          <span role="alert">{problem.limit}</span> {problem.now}
        </div>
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
