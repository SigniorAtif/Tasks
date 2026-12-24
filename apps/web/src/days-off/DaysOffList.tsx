import type { DayException, ISODate } from '@tasks/core';
import { useState } from 'react';
import { dateLabel, dayLabel } from '../calendar/model/format.ts';
import { neutralTone, OFFLINE_NOTE_ID, quietButton } from '../components/form-controls.tsx';
import { rowsClass } from '../components/rows.tsx';
import { useToast } from '../components/toast-context.ts';
import { useRemoveDaysOff } from '../lib/mutations.ts';
import { useSyncStatus } from '../lib/use-sync-status.ts';
import { type Batch, batchesOf, batchSummary } from './days-off.ts';

/** Every batch: those still to come, then those that are over, folded away. */
export function DaysOffList({
  daysOff,
  today,
}: {
  daysOff: readonly DayException[];
  today: ISODate;
}) {
  const { coming, past } = batchesOf(daysOff, today);
  const offline = useSyncStatus().state === 'offline';
  if (daysOff.length === 0) {
    return (
      <div className="rounded-xl p-5 text-center ring-1 ring-slate-200 dark:ring-slate-800">
        <p className="font-medium">No days off yet</p>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Add a holiday or a trip once, and every class on those days is cancelled.
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      {offline && (
        <p id={OFFLINE_NOTE_ID} className="text-sm text-amber-800 dark:text-amber-300">
          You're offline. Changes need a connection.
        </p>
      )}
      {coming.length > 0 && <Batches batches={coming} label="Days off" offline={offline} />}
      {past.length > 0 && (
        <details>
          <summary className="cursor-pointer rounded px-1 text-sm font-semibold text-slate-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:text-slate-400">
            Over ({past.length})
          </summary>
          <div className="mt-2">
            <Batches batches={past} label="Days off that are over" offline={offline} />
          </div>
        </details>
      )}
    </div>
  );
}

function Batches({
  batches,
  label,
  offline,
}: {
  batches: readonly Batch[];
  label: string;
  offline: boolean;
}) {
  return (
    <ul aria-label={label} className={rowsClass}>
      {batches.map((batch) => (
        <li key={batch.batchId}>
          <BatchRow batch={batch} offline={offline} />
        </li>
      ))}
    </ul>
  );
}

/** One batch. It opens to its days, each with a Remove, and Remove all. */
function BatchRow({ batch, offline }: { batch: Batch; offline: boolean }) {
  const toast = useToast();
  const remove = useRemoveDaysOff();
  const [removing, setRemoving] = useState<ISODate | 'all' | null>(null);

  async function take(day?: ISODate) {
    setRemoving(day ?? 'all');
    try {
      await remove.mutateAsync({ batchId: batch.batchId, day });
      const what = day === undefined ? batch.label : `${batch.label}, ${dayLabel(day)}`;
      toast({ text: `${what} removed` });
    } catch {
      toast({ text: "Couldn't remove it. Try again when you're connected." });
    }
    setRemoving(null);
  }

  const button = {
    disabled: offline || removing !== null,
    'aria-describedby': offline ? OFFLINE_NOTE_ID : undefined,
    type: 'button',
  } as const;
  return (
    <details className="px-4 py-3">
      <summary className="cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600">
        <span className="font-medium">{batch.label}</span>
        <span className="block text-sm text-slate-600 dark:text-slate-400">
          {batchSummary(batch)}
        </span>
      </summary>
      <div className="mt-3 flex flex-col gap-2">
        {batch.days.length > 1 && (
          <ul className="flex flex-col gap-1">
            {batch.days.map((day) => (
              <li key={day} className="flex items-center justify-between gap-3 text-sm">
                {dayLabel(day)}
                <button
                  {...button}
                  onClick={() => void take(day)}
                  aria-label={`Remove ${dateLabel(day)}`}
                  className="rounded px-2 py-1.5 font-medium text-indigo-700 hover:underline focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:opacity-60 dark:text-indigo-300"
                >
                  {removing === day ? 'Removing…' : 'Remove'}
                </button>
              </li>
            ))}
          </ul>
        )}
        <button {...button} onClick={() => void take()} className={`${quietButton} ${neutralTone}`}>
          {removing === 'all'
            ? 'Removing…'
            : batch.days.length > 1
              ? `Remove all ${batch.days.length} days`
              : 'Remove'}
        </button>
      </div>
    </details>
  );
}
