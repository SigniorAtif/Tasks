import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { type ISODate, paths, type ScheduleGroup, type SwapPreview } from '@tasks/core';
import { type FormEvent, useRef, useState } from 'react';
import { dateLabel, halfTyped } from '../calendar/model/format.ts';
import { ClashList } from '../components/ClashNotice.tsx';
import {
  describedBy,
  Field,
  FormBanner,
  inputClass,
  SaveRow,
} from '../components/form-controls.tsx';
import { useToast } from '../components/toast-context.ts';
import { ApiError, apiGet, describeSaveError, type ErrorText } from '../lib/api.ts';
import { hasProblems } from '../lib/form-problems.ts';
import { useHiddenChangesWarning } from '../lib/impact.ts';
import { newId, undoSwap, useSwapGroup } from '../lib/mutations.ts';
import { useFormProblems } from '../lib/use-form-problems.ts';
import { useSyncStatus } from '../lib/use-sync-status.ts';
import {
  checkSwap,
  firstSwapProblem,
  oldLastDay,
  previewSentence,
  runsAlongside,
  SWAP_LABELS,
  type SwapField,
  type SwapFormValues,
  swapBody,
  swapProblemsFromErrors,
  swapValues,
} from './swap-form.ts';

const HINTS = {
  startsOn: 'Every class begins from this day. Change single ones afterwards.',
};

/**
 * Copies a group for the next semester. The preview below the fields says what that makes
 * and what would overlap; Undo in the toast takes all of it back.
 */
export function SwapForm({ group, today }: { group: ScheduleGroup; today: ISODate }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const toast = useToast();
  const online = useSyncStatus().state !== 'offline';
  const [values, setValues] = useState<SwapFormValues>(() => swapValues(group, today));
  const { problems, failure, banner, register, reset, clearProblem, showProblems, showFailure } =
    useFormProblems<SwapField>(firstSwapProblem);
  // Made once and kept, so Save again after a lost answer can't make a second copy (D-042).
  const [pendingId] = useState(newId);
  const swap = useSwapGroup();
  // Set at the first tap: the list refetched after a save already has the new last day.
  const sending = useRef(false);

  const rowPath = `${paths.groups}/${group.id}`;
  const { startsOn } = values;
  const preview = useQuery({
    queryKey: ['swap', group.id, startsOn],
    gcTime: 0,
    queryFn:
      startsOn === '' || halfTyped(startsOn)
        ? skipToken
        : ({ signal }) => apiGet<SwapPreview>(`${rowPath}/swap?startsOn=${startsOn}`, { signal }),
  });
  const alongside = startsOn !== '' && !halfTyped(startsOn) && runsAlongside(group, startsOn);
  const endsOn = oldLastDay({ ...values, endOld: alongside }, group);
  const hidden = useHiddenChangesWarning(rowPath, endsOn, group.untilDate ?? '');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || !online) return;
    reset();
    const body = swapBody(values, group, pendingId);
    const found = checkSwap(body);
    if (hasProblems(found)) return showProblems(found);

    sending.current = true;
    try {
      const made = await swap.mutateAsync({ id: group.id, swap: body });
      toast({
        text: `${made.name} is ready`,
        action: {
          label: 'Undo',
          onClick: () => void undo(made),
        },
      });
      await router.navigate({
        to: '/groups/$groupId',
        params: { groupId: made.id },
        search: { classes: 'open' },
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'validation_failed' && error.errors.length) {
        return showProblems(swapProblemsFromErrors(error.errors));
      }
      return showFailure(error);
    } finally {
      sending.current = false;
    }
  }

  /** The new group goes, and the old one gets the last day it had. */
  async function undo(made: ScheduleGroup) {
    try {
      const ended = oldLastDay(values, group) !== undefined;
      await undoSwap(queryClient, { made: made.id, old: ended ? group : undefined });
      await router.navigate({ to: '/groups/$groupId', params: { groupId: group.id } });
      toast({ text: `${made.name} is gone again` });
    } catch {
      toast({ text: `Couldn't undo that. ${made.name} is on the Groups screen: delete it there.` });
    }
  }

  return (
    <form noValidate onSubmit={(event) => void save(event)} className="flex flex-col gap-5">
      <FormBanner
        ref={banner}
        failure={failure === null ? null : describeSwapError(failure)}
        other={problems.other}
      />
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Copies {group.name} into a new group: its classes and settings. What happened in it, like
        cancelled classes, stays where it is.
      </p>

      <Field id="swap-name" label={SWAP_LABELS.name} error={problems.fields.name}>
        <input
          id="swap-name"
          ref={register('name')}
          value={values.name}
          onChange={(e) => {
            setValues((v) => ({ ...v, name: e.target.value }));
            clearProblem('name');
          }}
          autoComplete="off"
          className={inputClass}
          {...describedBy('swap-name', { error: problems.fields.name })}
        />
      </Field>

      <Field
        id="swap-starts-on"
        label={SWAP_LABELS.startsOn}
        hint={HINTS.startsOn}
        error={problems.fields.startsOn}
      >
        <input
          id="swap-starts-on"
          ref={register('startsOn')}
          type="date"
          value={startsOn}
          onChange={(e) => {
            setValues((v) => ({ ...v, startsOn: e.target.value }));
            clearProblem('startsOn');
          }}
          className={inputClass}
          {...describedBy('swap-starts-on', {
            hint: HINTS.startsOn,
            error: problems.fields.startsOn,
          })}
        />
      </Field>

      {alongside && endsOn !== undefined && (
        <div className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <p>
            {group.untilDate === null
              ? `${group.name} has no last day, so both groups' classes would show.`
              : `${group.name} goes on until ${dateLabel(group.untilDate)}, so both groups' classes would show.`}
          </p>
          <label className="mt-2 flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={values.endOld}
              onChange={(e) => setValues((v) => ({ ...v, endOld: e.target.checked }))}
              className="mt-0.5 size-5 shrink-0 accent-indigo-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            />
            <span className="font-medium">
              End {group.name} on {dateLabel(endsOn)}
            </span>
          </label>
          {values.endOld && hidden !== undefined && <p className="mt-2">{hidden}</p>}
        </div>
      )}

      <div aria-live="polite" className="flex flex-col gap-2 empty:hidden">
        {preview.data !== undefined && (
          <p className="font-medium">{previewSentence(preview.data, startsOn, group)}</p>
        )}
        {preview.data !== undefined && preview.data.clashes.length > 0 && (
          <ClashList clashes={preview.data.clashes} today={today} />
        )}
      </div>

      <SaveRow
        label="Create it"
        saving={swap.isPending}
        disabled={swap.isPending || !online}
        offline={!online}
        cancelTo={{ groupId: group.id }}
      />
    </form>
  );
}

/** A retry that asks for something else than the copy its lost first try made. */
function describeSwapError(error: unknown): ErrorText {
  if (error instanceof ApiError && error.code === 'conflict') {
    return {
      title: 'That copy was already made',
      message:
        'An earlier try got through, with what you had typed then. It is on the Groups screen.',
      small: undefined,
    };
  }
  return describeSaveError(error, "This group doesn't exist any more");
}
