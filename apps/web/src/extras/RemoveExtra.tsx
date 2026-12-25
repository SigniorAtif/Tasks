import { useEffect, useRef, useState } from 'react';
import { neutralTone, OFFLINE_NOTE_ID, quietButton } from '../components/form-controls.tsx';

const redTone =
  'text-red-700 ring-red-200 hover:bg-red-50 dark:text-red-400 dark:ring-red-900 dark:hover:bg-red-950';

/** "Remove extra class", which asks once: nothing is typed, since it's one class. */
export function RemoveExtra({
  title,
  offline,
  waiting,
  onRemove,
}: {
  title: string;
  offline: boolean;
  /** A cancel or restore of it is on its way: removed first, that one would be refused. */
  waiting: boolean;
  onRemove: () => void;
}) {
  const [asking, setAsking] = useState(false);
  // The focus goes to the safe answer, and back to the button after it.
  const keep = useRef<HTMLButtonElement>(null);
  const ask = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (asking) keep.current?.focus();
    else if (asked.current) ask.current?.focus();
    asked.current = asking;
  }, [asking]);

  if (!asking) {
    return (
      <div className="flex flex-col gap-2">
        {offline && (
          <p id={OFFLINE_NOTE_ID} className="text-sm text-amber-800 dark:text-amber-300">
            You're offline. Removing needs a connection.
          </p>
        )}
        <button
          ref={ask}
          type="button"
          disabled={offline || waiting}
          aria-describedby={offline ? OFFLINE_NOTE_ID : undefined}
          onClick={() => setAsking(true)}
          className={`${quietButton} ${redTone}`}
        >
          Remove extra class
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm font-medium">Remove this extra {title}? This can't be undone.</p>
      <div className="grid auto-cols-fr grid-flow-col gap-2">
        <button
          type="button"
          disabled={offline || waiting}
          onClick={onRemove}
          className={`${quietButton} ${redTone}`}
        >
          Remove
        </button>
        <button
          ref={keep}
          type="button"
          onClick={() => setAsking(false)}
          className={`${quietButton} ${neutralTone}`}
        >
          Keep it
        </button>
      </div>
    </div>
  );
}
