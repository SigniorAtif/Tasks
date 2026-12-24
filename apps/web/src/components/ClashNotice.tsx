import type { Clash, ISODate } from '@tasks/core';
import { useEffect, useRef } from 'react';
import { clashSentence } from '../lib/clashes.ts';

/** The clashes as a list, for the notice after a save and the swap's preview. */
export function ClashList({ clashes, today }: { clashes: readonly Clash[]; today: ISODate }) {
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {clashes.map((clash) => (
        <li
          key={`${clash.occurrence.key} ${clash.other.key}`}
          className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
        >
          {clashSentence(clash, today)}
        </li>
      ))}
    </ul>
  );
}

/**
 * What the form turns into after a save that overlaps another class. The class is saved
 * already: this only says so, and offers the way back into the form.
 */
export function ClashNotice({
  clashes,
  today,
  onKeep,
  onEdit,
}: {
  clashes: readonly Clash[];
  today: ISODate;
  onKeep: () => void;
  onEdit: () => void;
}) {
  // The form, and the Save button that had the focus, are gone: start from the heading.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section aria-labelledby="clash-heading" className="flex flex-col gap-4">
      <h2 id="clash-heading" ref={heading} tabIndex={-1} className="font-semibold outline-none">
        Saved, but it overlaps {clashes.length === 1 ? 'another class' : 'other classes'}
      </h2>
      <ClashList clashes={clashes} today={today} />
      <div className="flex gap-3">
        <button
          type="button"
          onClick={onKeep}
          className="flex-1 rounded-lg bg-indigo-600 px-4 py-3 font-medium text-white hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:bg-indigo-500 dark:hover:bg-indigo-400"
        >
          {clashes.length === 1 ? 'Keep both' : 'Keep them all'}
        </button>
        <button
          type="button"
          onClick={onEdit}
          className="rounded-lg px-4 py-3 font-medium text-slate-700 ring-1 ring-slate-300 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:text-slate-200 dark:ring-slate-700 dark:hover:bg-slate-800"
        >
          Edit
        </button>
      </div>
    </section>
  );
}
