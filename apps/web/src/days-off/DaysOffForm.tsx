import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { type CancelReason, type DaysOffEffect, type ISODate, paths } from '@tasks/core';
import { type FormEvent, useRef, useState } from 'react';
import {
  describedBy,
  Field,
  FormBanner,
  inputClass,
  SaveRow,
} from '../components/form-controls.tsx';
import { useToast } from '../components/toast-context.ts';
import { ApiError, apiGet, describeError } from '../lib/api.ts';
import { hasProblems } from '../lib/form-problems.ts';
import { newId, removeDaysOff, useSaveDaysOff } from '../lib/mutations.ts';
import { useFormProblems } from '../lib/use-form-problems.ts';
import { useSyncStatus } from '../lib/use-sync-status.ts';
import {
  blankDaysOff,
  checkDaysOff,
  DAYS_OFF_LABELS,
  type DaysOffField,
  type DaysOffFormValues,
  daysOffBody,
  daysOffProblems,
  effectSentence,
  firstDaysOffProblem,
  KINDS,
  staysSentence,
  withFirstDayOff,
} from './days-off.ts';

/** The most kept classes the preview names one by one. */
const NAMED = 5;

/** The form to add days off. What they would cancel is said before saving. */
export function DaysOffForm({ today }: { today: ISODate }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const toast = useToast();
  const online = useSyncStatus().state !== 'offline';
  const [values, setValues] = useState<DaysOffFormValues>(() => blankDaysOff(today));
  const { problems, failure, banner, register, reset, clearProblem, showProblems, showFailure } =
    useFormProblems<DaysOffField>(firstDaysOffProblem);
  // Made once and kept: Save again after a lost answer replaces the same batch.
  const [batchId] = useState(newId);
  const save = useSaveDaysOff();
  const sending = useRef(false);

  const body = daysOffBody(values, batchId);
  const { from, to, effect } = body;
  const askable = !hasProblems(checkDaysOff({ ...body, label: 'any' }));
  const preview = useQuery({
    queryKey: ['days-off-preview', from, to, effect],
    gcTime: 0,
    queryFn: askable
      ? ({ signal }) =>
          apiGet<DaysOffEffect>(
            `${paths.daysOff}/preview?${new URLSearchParams({ from, to, effect, batchId })}`,
            { signal },
          )
      : skipToken,
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || !online) return;
    reset();
    const found = checkDaysOff(body);
    if (hasProblems(found)) return showProblems(found);

    sending.current = true;
    try {
      await save.mutateAsync(body);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'validation_failed' && error.errors.length) {
        return showProblems(daysOffProblems(error.errors));
      }
      return showFailure(error);
    } finally {
      sending.current = false;
    }
    toast({
      text: `${body.label} added`,
      action: {
        label: 'Undo',
        onClick: () =>
          void removeDaysOff(queryClient, { batchId }).catch(() =>
            toast({ text: `Couldn't undo that. Remove ${body.label} under Days off.` }),
          ),
      },
    });
    await router.navigate({ to: '/days-off' });
  }

  const errors = problems.fields;
  const stays = preview.data?.stays ?? [];
  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
      <FormBanner
        ref={banner}
        failure={failure === null ? null : describeError(failure)}
        other={problems.other}
      />

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">What kind</legend>
        {(Object.keys(KINDS) as CancelReason[]).map((kind) => (
          <label key={kind} className="flex cursor-pointer items-start gap-3">
            <input
              type="radio"
              name="days-off-kind"
              checked={effect === kind}
              onChange={() => setValues((v) => ({ ...v, effect: kind }))}
              className="mt-0.5 size-5 shrink-0 accent-indigo-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            />
            <span>
              <span className="block font-medium">{KINDS[kind].name}</span>
              <span className="block text-sm text-slate-500 dark:text-slate-400">
                {KINDS[kind].hint}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      <Field id="days-off-from" label={DAYS_OFF_LABELS.from} error={errors.from}>
        <input
          id="days-off-from"
          ref={register('from')}
          type="date"
          value={from}
          onChange={(e) => {
            setValues((v) => withFirstDayOff(v, e.target.value));
            clearProblem('from');
          }}
          className={inputClass}
          {...describedBy('days-off-from', { error: errors.from })}
        />
      </Field>

      <Field id="days-off-to" label={DAYS_OFF_LABELS.to} error={errors.to}>
        <input
          id="days-off-to"
          ref={register('to')}
          type="date"
          value={to}
          min={from}
          onChange={(e) => {
            setValues((v) => ({ ...v, to: e.target.value }));
            clearProblem('to');
          }}
          className={inputClass}
          {...describedBy('days-off-to', { error: errors.to })}
        />
      </Field>

      <Field
        id="days-off-label"
        label={DAYS_OFF_LABELS.label}
        hint="Shown above the day, like “Diwali” or “Trip home”."
        error={errors.label}
      >
        <input
          id="days-off-label"
          ref={register('label')}
          value={values.label}
          placeholder={KINDS[effect].name}
          onChange={(e) => {
            setValues((v) => ({ ...v, label: e.target.value }));
            clearProblem('label');
          }}
          autoComplete="off"
          className={inputClass}
          {...describedBy('days-off-label', { hint: 'label', error: errors.label })}
        />
      </Field>

      <div aria-live="polite" className="empty:hidden">
        {preview.data !== undefined && (
          <p className="font-medium">{effectSentence(preview.data)}</p>
        )}
        {preview.isError && online && (
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Couldn't check which classes this cancels. You can still save it.
          </p>
        )}
        {stays.length > 0 && (
          <div className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            <p>These stay, because you put them there yourself:</p>
            <ul className="mt-1 list-disc pl-5">
              {stays.slice(0, NAMED).map((occ) => (
                <li key={occ.key}>{staysSentence(occ)}</li>
              ))}
              {stays.length > NAMED && <li>and {stays.length - NAMED} more</li>}
            </ul>
          </div>
        )}
      </div>

      <SaveRow
        saving={save.isPending}
        disabled={save.isPending || !online}
        offline={!online}
        cancelTo="days-off"
      />
    </form>
  );
}
