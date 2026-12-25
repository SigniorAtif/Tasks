import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { OFFLINE_NOTE_ID } from '../components/form-controls.tsx';
import { stepAfter } from './order.ts';

const buttonClass =
  'grid size-11 place-items-center rounded-lg hover:bg-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600 aria-disabled:cursor-not-allowed aria-disabled:opacity-30 dark:hover:bg-slate-800';

/**
 * Up and down buttons for a list ordered by hand. They show only while the user is reordering
 * (`toggle` turns that on and off), so a row is normally just the thing itself.
 */
export function useReorder<R extends { id: string }>({
  rows,
  nameOf,
  onMove,
  offline,
}: {
  /** The rows on screen, in order. */
  rows: readonly R[];
  nameOf: (row: R) => string;
  onMove: (row: R, after: string | null) => void;
  offline: boolean;
}): {
  toggle: ReactNode;
  /** The two buttons for one row, or `null` when not reordering. */
  buttonsFor: (index: number) => ReactNode;
} {
  const [on, setOn] = useState(false);
  const [said, setSaid] = useState('');
  const pressed = useRef<HTMLButtonElement | null>(null);
  const order = rows.map(({ id }) => id).join();

  // When a row changes places, the browser may take it out of the page and put it back, and
  // the button in it loses the focus. Give it back, so the row can be moved again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the order changed.
  useLayoutEffect(() => {
    if (document.activeElement === document.body) pressed.current?.focus();
    pressed.current = null;
  }, [order]);

  const active = on && rows.length > 1;
  const toggle = rows.length > 1 && (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => setOn(!on)}
      disabled={offline}
      aria-describedby={offline ? OFFLINE_NOTE_ID : undefined}
      className="rounded-lg px-2 py-1 text-sm font-medium text-indigo-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-60 dark:text-indigo-400 dark:hover:bg-slate-800"
    >
      {on ? 'Done reordering' : 'Reorder'}
    </button>
  );

  const buttonsFor = (index: number) => {
    const row = rows[index];
    if (!active || row === undefined) return null;
    const button = (step: 'up' | 'down') => {
      const after = stepAfter(rows, index, step);
      const off = after === undefined || offline;
      return (
        <button
          type="button"
          aria-label={`Move ${nameOf(row)} ${step}`}
          // Not `disabled`: at the end of the list the button would lose the focus.
          aria-disabled={off}
          onClick={(event) => {
            if (off) return;
            pressed.current = event.currentTarget;
            setSaid(`${nameOf(row)}: ${index + (step === 'up' ? 0 : 2)} of ${rows.length}`);
            onMove(row, after);
          }}
          className={buttonClass}
        >
          <svg
            viewBox="0 0 24 24"
            className="size-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d={step === 'up' ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} />
          </svg>
        </button>
      );
    };
    return (
      <span className="flex shrink-0 pr-1">
        {button('up')}
        {button('down')}
      </span>
    );
  };

  return {
    toggle: (
      <>
        {toggle}
        <span role="status" className="sr-only">
          {said}
        </span>
      </>
    ),
    buttonsFor,
  };
}
