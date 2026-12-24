// The sheet for one occurrence, opened by tapping its block: what it is, and
// what can be done to this one occurrence (Prof, Me or Not today, Restore,
// Change reason), plus a link to edit the whole series. Which buttons show is
// decided by `sheetActions` (model/sheet.ts).
//
// A button hands its change to the screen, which queues it (it works offline,
// #9), and the sheet closes at once: the calendar already shows the change.
// The note saves itself the same way while you type (NoteBox.tsx).
// Move… is different: it needs a connection, so its form waits for the answer.

import { Link } from '@tanstack/react-router';
import type { CancelChange, IanaZone, ISODate, Occurrence, ScheduleGroup } from '@tasks/core';
import { useEffect, useRef, useState } from 'react';
import { neutralTone, OFFLINE_NOTE_ID, quietButton } from '../components/form-controls.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { RemoveExtra } from '../extras/RemoveExtra.tsx';
import { useSyncStatus } from '../lib/use-sync-status.ts';
import { MoveForm } from './MoveForm.tsx';
import { dayTimeLabel, longDayLabel, timeRangeLabel } from './model/format.ts';
import type { Placement } from './model/placement.ts';
import { type CancelButton, sheetActions } from './model/sheet.ts';
import { NoteBox } from './NoteBox.tsx';
import { ReportWrong } from './ReportWrong.tsx';

export function OccurrenceSheet({
  occurrence,
  waiting,
  group,
  zone,
  today,
  onClose,
  onChange,
  onMove,
  onPutBack,
  onRemove,
}: {
  /** As the calendar shows it: with any queued change already applied. */
  occurrence: Occurrence;
  /** A change to it hasn't reached the server yet. */
  waiting: boolean;
  /** Its group's settings, or those of no group. Until the groups have loaded, there are no actions. */
  group: Pick<ScheduleGroup, 'attendance'> | undefined;
  zone: IanaZone;
  /** The user's day (`todayFor`): which lines Prof and Me carry. */
  today: ISODate;
  /** The sheet closed, by a button, Escape, a tap outside it, or after an action. */
  onClose: () => void;
  /** An action was tapped: queue this change. The sheet then closes itself. */
  onChange: (change: CancelChange) => void;
  /**
   * Move it. Rejects when the server says no: the form shows why. The sheet closes itself
   * once it worked.
   */
  onMove: (move: Placement) => Promise<void>;
  /** Put a moved one back. A failure is told in a toast, since the sheet closes at once. */
  onPutBack: () => void;
  /** Remove an extra class for good. A failure is told in a toast, as with Put back. */
  onRemove: () => void;
}) {
  const offline = useSyncStatus().state === 'offline';
  const [moving, setMoving] = useState(false);
  // Back from the Move form, the focus returns to the button that opened it.
  const wasMoving = useRef(false);
  const moveButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!moving && wasMoving.current) moveButton.current?.focus();
    wasMoving.current = moving;
  }, [moving]);

  const actions = group ? sheetActions(occurrence, group, today) : null;

  const time = timeRangeLabel(Date.parse(occurrence.start), Date.parse(occurrence.end), zone);
  const { slot } = occurrence;

  return (
    <Sheet
      title={occurrence.title}
      about={
        <>
          <p>
            {longDayLabel(occurrence.date)} · {time}
          </p>
          {occurrence.location && <p>{occurrence.location}</p>}
          {occurrence.extra && <p>Extra class</p>}
          {slot !== null && <p>Moved from {dayTimeLabel(slot, zone)}</p>}
        </>
      }
      onClose={onClose}
    >
      {(close) => {
        const send = (change: CancelChange) => {
          onChange(change);
          close();
        };
        if (moving) {
          return (
            <MoveForm
              occurrence={occurrence}
              offline={offline}
              onMove={async (move) => {
                await onMove(move);
                close();
              }}
              onCancel={() => setMoving(false)}
            />
          );
        }
        return (
          <>
            {actions?.state && (
              <p className="flex items-center gap-2 text-sm font-medium">{actions.state}</p>
            )}
            {waiting && (
              <p className="text-sm text-amber-800 dark:text-amber-300">
                Waiting to sync: saved on this phone, not yet on the server.
              </p>
            )}

            {actions && actions.cancel.length > 0 && (
              <div className="grid auto-cols-fr grid-flow-col gap-2">
                {actions.cancel.map((button) => (
                  <ReasonButton
                    key={button.word}
                    button={button}
                    onClick={() => send(button.change)}
                  />
                ))}
              </div>
            )}

            {actions?.restore && (
              <button
                type="button"
                onClick={() => actions.restore && send(actions.restore)}
                className="rounded-xl bg-indigo-600 px-4 py-2.5 font-medium text-white hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:bg-indigo-500 dark:hover:bg-indigo-400"
              >
                Restore
              </button>
            )}

            {actions && actions.changeReason.length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="text-sm text-slate-600 dark:text-slate-400">Change reason</p>
                <div className="grid auto-cols-fr grid-flow-col gap-2">
                  {actions.changeReason.map((button) => (
                    <ReasonButton
                      key={button.word}
                      button={button}
                      onClick={() => send(button.change)}
                    />
                  ))}
                </div>
              </div>
            )}

            {actions?.move && (
              <div className="flex flex-col gap-2">
                {offline && (
                  <p id={OFFLINE_NOTE_ID} className="text-sm text-amber-800 dark:text-amber-300">
                    You're offline. Moving needs a connection.
                  </p>
                )}
                <div className="grid auto-cols-fr grid-flow-col gap-2">
                  <button
                    ref={moveButton}
                    type="button"
                    // The server refuses it until it has a restore that waits. The line above says so.
                    disabled={offline || waiting}
                    aria-describedby={offline ? OFFLINE_NOTE_ID : undefined}
                    onClick={() => setMoving(true)}
                    className={`${quietButton} ${neutralTone}`}
                  >
                    Move…
                  </button>
                  {slot !== null && (
                    <button
                      type="button"
                      disabled={offline}
                      aria-describedby={offline ? OFFLINE_NOTE_ID : undefined}
                      onClick={() => {
                        onPutBack();
                        close();
                      }}
                      className={`${quietButton} ${neutralTone}`}
                    >
                      Put back
                    </button>
                  )}
                </div>
              </div>
            )}

            <NoteBox occurrence={occurrence} offline={offline} />

            {occurrence.extra && (
              <RemoveExtra
                title={occurrence.title}
                offline={offline}
                waiting={waiting}
                onRemove={() => {
                  onRemove();
                  close();
                }}
              />
            )}

            <Link
              to="/series/$seriesId"
              params={{ seriesId: occurrence.seriesId }}
              className="self-start rounded text-sm font-medium text-indigo-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:text-indigo-300"
            >
              Edit all {occurrence.title}…
            </Link>
            <ReportWrong occurrence={occurrence} offline={offline} />
          </>
        );
      }}
    </Sheet>
  );
}

/** Prof, Me or Not today: the word in large type, its small line under it. */
function ReasonButton({ button, onClick }: { button: CancelButton; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-center rounded-xl px-3 py-2.5 ring-1 ring-slate-300 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:ring-slate-700 dark:hover:bg-slate-800"
    >
      <span className="text-base font-semibold">{button.word}</span>
      {button.line && (
        <span className="text-xs text-slate-600 dark:text-slate-400">{button.line}</span>
      )}
    </button>
  );
}
