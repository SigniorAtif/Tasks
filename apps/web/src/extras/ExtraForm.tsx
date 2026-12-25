import { useRouter } from '@tanstack/react-router';
import type { ISODate, ScheduleGroup, Series } from '@tasks/core';
import { type FormEvent, useMemo, useRef, useState } from 'react';
import { dayLabel, wallTimeLabel } from '../calendar/model/format.ts';
import { PlacementFields } from '../calendar/PlacementFields.tsx';
import {
  describedBy,
  Field,
  FormBanner,
  inputClass,
  SaveRow,
} from '../components/form-controls.tsx';
import { useToast } from '../components/toast-context.ts';
import { ApiError, describeError } from '../lib/api.ts';
import { hasProblems } from '../lib/form-problems.ts';
import { newId, useSaveExtra } from '../lib/mutations.ts';
import { useFormProblems } from '../lib/use-form-problems.ts';
import { useSyncStatus } from '../lib/use-sync-status.ts';
import { repeatLabel } from '../series/series-list.ts';
import {
  blankExtra,
  checkExtra,
  classChoices,
  EXTRA_LABELS,
  type ExtraField,
  extraBody,
  extraProblems,
  firstExtraProblem,
  withClass,
} from './extra-form.ts';

/** The form to add one class the timetable doesn't have. */
export function ExtraForm({
  groups,
  series,
  today,
}: {
  groups: readonly ScheduleGroup[];
  series: readonly Series[];
  today: ISODate;
}) {
  const router = useRouter();
  const toast = useToast();
  const online = useSyncStatus().state !== 'offline';
  const choices = useMemo(() => classChoices(groups, series, today), [groups, series, today]);
  const [values, setValues] = useState(() => blankExtra(today));
  const { problems, failure, banner, register, reset, clearProblem, showProblems, showFailure } =
    useFormProblems<ExtraField>(firstExtraProblem);
  // Made once and kept: Save again after a lost answer corrects the same extra.
  const [id] = useState(newId);
  const save = useSaveExtra();
  const sending = useRef(false);
  const pickedClass = (seriesId: string) =>
    choices.flatMap((choice) => choice.series).find((s) => s.id === seriesId);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || !online) return;
    reset();
    const picked = pickedClass(values.seriesId);
    const body = extraBody(values, id, picked);
    const found = checkExtra(body);
    if (hasProblems(found)) return showProblems(found);

    sending.current = true;
    try {
      await save.mutateAsync(body);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'validation_failed' && error.errors.length) {
        return showProblems(extraProblems(error.errors));
      }
      return showFailure(error);
    } finally {
      sending.current = false;
    }
    toast({ text: `Extra ${picked?.title ?? 'class'} added on ${dayLabel(body.date)}` });
    await router.navigate({ to: '/' });
  }

  function set(field: Exclude<ExtraField, 'seriesId'>, value: string) {
    setValues((v) => ({ ...v, [field]: value }));
    clearProblem(field);
  }

  const { fields: errors } = problems;
  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
      <FormBanner
        ref={banner}
        failure={failure === null ? null : describeError(failure)}
        other={problems.other}
      />

      <Field id="extra-class" label={EXTRA_LABELS.seriesId} error={errors.seriesId}>
        <select
          id="extra-class"
          ref={register('seriesId')}
          value={values.seriesId}
          onChange={(e) => {
            const picked = pickedClass(e.target.value);
            if (picked === undefined) return;
            setValues((v) => withClass(v, picked));
            reset();
          }}
          className={inputClass}
          {...describedBy('extra-class', { error: errors.seriesId })}
        >
          <option value="" disabled>
            Pick a class
          </option>
          {choices.map((choice) => (
            <optgroup key={choice.series[0]?.id} label={choice.label}>
              {choice.series.map((s) => (
                <option key={s.id} value={s.id}>
                  {`${s.title} (${repeatLabel(s.rule, s.startDate)}, ${wallTimeLabel(s.startTime)})`}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Field>

      <PlacementFields values={values} errors={errors} register={register} onChange={set} />

      <Field id="extra-location" label={EXTRA_LABELS.location} error={errors.location}>
        <input
          id="extra-location"
          ref={register('location')}
          value={values.location}
          onChange={(e) => set('location', e.target.value)}
          autoComplete="off"
          className={inputClass}
          {...describedBy('extra-location', { error: errors.location })}
        />
      </Field>

      <SaveRow
        saving={save.isPending}
        disabled={save.isPending || !online}
        offline={!online}
        cancelTo="calendar"
      />
    </form>
  );
}
