import type { IanaZone, ISODate, Occurrence } from '@tasks/core';
import { neutralTone, OFFLINE_NOTE_ID, quietButton } from '../components/form-controls.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { useSyncStatus } from '../lib/use-sync-status.ts';
import { dayTimeLabel } from './model/format.ts';

/** The sheet of the faded mark a moved class left: where it went, and Put back. */
export function GhostSheet({
  occurrence,
  zone,
  onClose,
  onShow,
  onPutBack,
}: {
  /** The moved occurrence. */
  occurrence: Occurrence;
  zone: IanaZone;
  onClose: () => void;
  /** Take the calendar to the day it's on now. */
  onShow: (day: ISODate) => void;
  onPutBack: () => void;
}) {
  const offline = useSyncStatus().state === 'offline';
  return (
    <Sheet
      title={`${occurrence.title} was here`}
      about={<p>Moved to {dayTimeLabel(occurrence, zone)}</p>}
      onClose={onClose}
    >
      {(close) => (
        <div className="flex flex-col gap-2">
          {offline && (
            <p id={OFFLINE_NOTE_ID} className="text-sm text-amber-800 dark:text-amber-300">
              You're offline. Putting it back needs a connection.
            </p>
          )}
          <button
            type="button"
            disabled={offline}
            aria-describedby={offline ? OFFLINE_NOTE_ID : undefined}
            onClick={() => {
              onPutBack();
              close();
            }}
            className="rounded-xl bg-indigo-600 px-4 py-2.5 font-medium text-white hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-indigo-500 dark:hover:bg-indigo-400"
          >
            Put back
          </button>
          <button
            type="button"
            onClick={() => {
              onShow(occurrence.date);
              close();
            }}
            className={`${quietButton} ${neutralTone}`}
          >
            Show it on its new day
          </button>
        </div>
      )}
    </Sheet>
  );
}
