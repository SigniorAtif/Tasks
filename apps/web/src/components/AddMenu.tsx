import { Link } from '@tanstack/react-router';
import { useId } from 'react';
import { useSyncStatus } from '../lib/use-sync-status.ts';

const itemClass =
  'block rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600 dark:hover:bg-slate-800';

/**
 * The + in the calendar's title bar: what can be added. A native popover, like the
 * account menu, so the browser closes it on Escape or a tap outside.
 */
export function AddMenu() {
  const panelId = useId();
  const offline = useSyncStatus().state === 'offline';
  return (
    <>
      <button
        type="button"
        popoverTarget={panelId}
        aria-label="Add"
        className="flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:bg-indigo-500 dark:hover:bg-indigo-400"
      >
        <span aria-hidden="true" className="text-base leading-none">
          +
        </span>
        <span className="hidden sm:inline">Add</span>
      </button>
      <nav
        id={panelId}
        popover="auto"
        aria-label="Add"
        className="header-menu w-56 rounded-2xl border border-slate-200 bg-white p-2 text-slate-900 shadow-lg dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      >
        <Link to="/series/new" className={itemClass}>
          Add a class
          {offline && <NeedsConnection />}
        </Link>
        <Link to="/extras/new" className={itemClass}>
          Add extra class…
          {offline && <NeedsConnection />}
        </Link>
        <Link to="/days-off/new" className={itemClass}>
          Days off…
          {offline && <NeedsConnection />}
        </Link>
      </nav>
    </>
  );
}

function NeedsConnection() {
  return (
    <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">
      Needs a connection
    </span>
  );
}
