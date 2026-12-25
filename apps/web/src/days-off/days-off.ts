// Days off: the data and words of the form (DaysOffForm.tsx) and the list
// (DaysOffList.tsx), and the labels on the calendar's day headers.

import {
  type CancelReason,
  type CreateDaysOff,
  createDaysOffSchema,
  type DayException,
  type DaysOffEffect,
  type ISODate,
  type Occurrence,
} from '@tasks/core';
import { dateLabel, dayLabel, halfTyped } from '../calendar/model/format.ts';
import type { FieldError } from '../lib/api.ts';
import {
  type FieldMap,
  fieldSentence,
  firstProblem,
  type Problems,
  problemsFor,
  schemaErrors,
} from '../lib/form-problems.ts';

/** The two kinds, in the words of the form. */
export const KINDS: Record<CancelReason, { name: string; hint: string }> = {
  not_held: {
    name: 'Holiday',
    hint: 'Classes don’t happen. Only groups that observe holidays are cancelled, as not held.',
  },
  skipped: {
    name: 'I’m away',
    hint: 'Everything on these days is cancelled, as skipped.',
  },
};

export interface DaysOffFormValues {
  effect: CancelReason;
  from: string;
  to: string;
  label: string;
}

export const DAYS_OFF_FIELDS = ['from', 'to', 'label'] as const;
export type DaysOffField = (typeof DAYS_OFF_FIELDS)[number];
export const DAYS_OFF_LABELS: Record<DaysOffField, string> = {
  from: 'First day',
  to: 'Last day',
  label: 'Label',
};

export const blankDaysOff = (today: ISODate): DaysOffFormValues => ({
  effect: 'not_held',
  from: today,
  to: today,
  label: '',
});

/** A new first day. The last day goes along when it would otherwise come before it. */
export function withFirstDayOff(values: DaysOffFormValues, from: string): DaysOffFormValues {
  const follows =
    from !== '' && !halfTyped(from) && (values.to === values.from || values.to < from);
  return { ...values, from, to: follows ? from : values.to };
}

/** `POST /api/v1/days-off`. An empty label takes the kind's name. */
export function daysOffBody(values: DaysOffFormValues, batchId: string): CreateDaysOff {
  const { effect, from, to } = values;
  return { batchId, effect, from, to, label: values.label.trim() || KINDS[effect].name };
}

const FIELDS: FieldMap<DaysOffField> = {
  paths: { from: 'from', to: 'to', label: 'label' },
  sentence: (field, message) => fieldSentence(DAYS_OFF_LABELS[field], message),
};

export const daysOffProblems = (errors: readonly FieldError[]): Problems<DaysOffField> =>
  problemsFor(errors, FIELDS);

export const checkDaysOff = (body: CreateDaysOff): Problems<DaysOffField> =>
  daysOffProblems(schemaErrors(createDaysOffSchema, body));

export const firstDaysOffProblem = (problems: Problems<DaysOffField>): DaysOffField | undefined =>
  firstProblem(problems, DAYS_OFF_FIELDS);

/** "Cancels 6 classes.", for what `daysOffEffect` counted. */
export function effectSentence({ cancels }: Pick<DaysOffEffect, 'cancels'>): string {
  if (cancels === 0) return 'There are no classes to cancel on these days.';
  return `Cancels ${cancels === 1 ? '1 class' : `${cancels} classes`}.`;
}

/** Why one stays: "Chem Lab, Sat 7 Nov: an extra class". */
export function staysSentence(occ: Occurrence): string {
  const why = occ.extra ? 'an extra class' : occ.moved ? 'moved here' : 'restored by you';
  return `${occ.title}, ${dayLabel(occ.date)}: ${why}`;
}

/** The days entered together. */
export interface Batch {
  batchId: string;
  label: string;
  effect: CancelReason;
  days: ISODate[];
}

/** The batches still to come or running, soonest first, and those that are over, latest first. */
export function batchesOf(
  daysOff: readonly DayException[],
  today: ISODate,
): { coming: Batch[]; past: Batch[] } {
  const batches = new Map<string, Batch>();
  for (const { batchId, label, effect, day } of daysOff) {
    const batch = batches.get(batchId) ?? { batchId, label, effect, days: [] };
    batch.days.push(day);
    batches.set(batchId, batch);
  }
  const all = [...batches.values()];
  // The server sends them by day, so a batch's days, and the batches, are in order.
  const isPast = (batch: Batch) => batch.days.every((day) => day < today);
  return { coming: all.filter((b) => !isPast(b)), past: all.filter(isPast).reverse() };
}

/** `7 Nov 2026 – 9 Nov 2026 · 3 days`, or one date. Days taken out of the middle show in the count. */
export function batchSummary({ days, effect }: Batch): string {
  const first = days[0] ?? '';
  const last = days[days.length - 1] ?? '';
  const when =
    first === last
      ? dateLabel(first)
      : `${dateLabel(first)} – ${dateLabel(last)} · ${days.length} days`;
  return `${KINDS[effect].name} · ${when}`;
}

/** What each day's header says: every label once, a holiday's first. */
export function dayNotes(daysOff: readonly DayException[]): Partial<Record<ISODate, string>> {
  const labels = new Map<ISODate, Set<string>>();
  const holidaysFirst = [...daysOff].sort(
    (a, b) => Number(a.effect === 'skipped') - Number(b.effect === 'skipped'),
  );
  for (const { day, label } of holidaysFirst) {
    labels.set(day, (labels.get(day) ?? new Set()).add(label));
  }
  return Object.fromEntries([...labels].map(([day, set]) => [day, [...set].join(', ')]));
}
