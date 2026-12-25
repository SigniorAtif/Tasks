import type { Occurrence } from '@tasks/core';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import {
  FormBanner,
  neutralTone,
  OFFLINE_NOTE_ID,
  quietButton,
} from '../components/form-controls.tsx';
import { ApiError, describeError } from '../lib/api.ts';
import { hasProblems } from '../lib/form-problems.ts';
import { useFormProblems } from '../lib/use-form-problems.ts';
import {
  checkMove,
  firstPlacementProblem,
  moveProblems,
  type Placement,
  type PlacementField,
  placementBody,
  placementOf,
  placementValues,
} from './model/placement.ts';
import { PlacementFields } from './PlacementFields.tsx';

/** The new date, time and duration of one occurrence, inside its sheet. */
export function MoveForm({
  occurrence,
  offline,
  onMove,
  onCancel,
}: {
  occurrence: Occurrence;
  offline: boolean;
  /** Sends the move; a refusal is shown on its field, or above the form. */
  onMove: (move: Placement) => Promise<void>;
  onCancel: () => void;
}) {
  const [values, setValues] = useState(() => placementValues(placementOf(occurrence)));
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  const { problems, failure, banner, register, reset, clearProblem, showProblems, showFailure } =
    useFormProblems<PlacementField>(firstPlacementProblem);

  // The button that opened this form is gone, and the focus with it.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current?.querySelector('input')?.focus(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || offline) return;
    reset();
    const move = placementBody(values);
    const found = checkMove(move);
    if (hasProblems(found)) return showProblems(found);
    sending.current = true;
    setSaving(true);
    try {
      await onMove(move);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'validation_failed' && error.errors.length) {
        showProblems(moveProblems(error.errors));
      } else {
        showFailure(error);
      }
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }

  return (
    <form
      ref={form}
      noValidate
      onSubmit={(event) => void submit(event)}
      className="flex flex-col gap-4"
    >
      <FormBanner
        ref={banner}
        failure={failure === null ? null : describeError(failure)}
        other={problems.other}
      />
      <PlacementFields
        values={values}
        errors={problems.fields}
        register={register}
        onChange={(field, value) => {
          setValues((v) => ({ ...v, [field]: value }));
          clearProblem(field);
        }}
      />
      {offline && (
        <p id={OFFLINE_NOTE_ID} className="text-sm text-amber-800 dark:text-amber-300">
          You're offline. Moving needs a connection.
        </p>
      )}
      <div className="flex gap-3">
        <button
          type="submit"
          disabled={saving || offline}
          aria-describedby={offline ? OFFLINE_NOTE_ID : undefined}
          className="flex-1 rounded-lg bg-indigo-600 px-4 py-2.5 font-medium text-white hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-indigo-500 dark:hover:bg-indigo-400"
        >
          {saving ? 'Moving…' : 'Move'}
        </button>
        <button type="button" onClick={onCancel} className={`${quietButton} ${neutralTone}`}>
          Cancel
        </button>
      </div>
    </form>
  );
}
