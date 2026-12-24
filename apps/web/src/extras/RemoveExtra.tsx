import { useEffect, useRef, useState } from 'react';
import { neutralTone, OFFLINE_NOTE_ID, quietButton } from '../components/form-controls.tsx';
import { describeError } from '../lib/api.ts';

const redTone =
  'text-red-700 ring-red-200 hover:bg-red-50 dark:text-red-400 dark:ring-red-900 dark:hover:bg-red-950';

/** "Remove extra class", which asks once: nothing is typed, since it's one class. */
export function RemoveExtra({
  title,
  offline,
  onRemove,
}: {
  title: string;
  offline: boolean;
  /** Rejects when it didn't work: the question stays, and says so. */
  onRemove: () => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // The focus goes to the safe answer, and back to the button after it.
  const keep = useRef<HTMLButtonElement>(null);
  const ask = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (asking) keep.current?.focus();
    else if (asked.current) ask.current?.focus();
    asked.current = asking;
  }, [asking]);

  async function remove() {
    setRemoving(true);
    setFailure(null);
    try {
      await onRemove();
    } catch (error) {
      setFailure(describeError(error).message);
      setRemoving(false);
    }
  }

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
          disabled={offline}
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
      {failure !== null && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          Couldn't remove it. {failure}
        </p>
      )}
      <div className="grid auto-cols-fr grid-flow-col gap-2">
        <button
          type="button"
          disabled={removing || offline}
          onClick={() => void remove()}
          className={`${quietButton} ${redTone}`}
        >
          {removing ? 'Removing…' : 'Remove'}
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
