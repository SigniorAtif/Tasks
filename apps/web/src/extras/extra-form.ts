// The extra class form: its values, its classes to pick from, and its errors.

import {
  type CreateExtra,
  createExtraSchema,
  type ISODate,
  isArchived,
  type ScheduleGroup,
  type Series,
} from '@tasks/core';
import {
  PLACEMENT_FIELDS,
  PLACEMENT_LABELS,
  type PlacementField,
  type PlacementValues,
  placementBody,
} from '../calendar/model/placement.ts';
import type { FieldError } from '../lib/api.ts';
import {
  type FieldMap,
  fieldSentence,
  firstProblem,
  type Problems,
  problemsFor,
  schemaErrors,
} from '../lib/form-problems.ts';
import { classesIn } from '../series/series-list.ts';

export interface ExtraFormValues extends PlacementValues {
  /** `''` until one is picked. */
  seriesId: string;
  location: string;
}

export type ExtraField = PlacementField | 'seriesId' | 'location';
const FIELD_ORDER: readonly ExtraField[] = ['seriesId', ...PLACEMENT_FIELDS, 'location'];
export const EXTRA_LABELS: Record<ExtraField, string> = {
  ...PLACEMENT_LABELS,
  seriesId: 'Class',
  location: 'Location',
};

/** One heading of the class select, with the classes under it. */
export interface ClassChoices {
  label: string;
  series: Series[];
}

/**
 * Every class, by group, then those in no group. Archived groups come last: a past
 * make-up class can still be added there.
 */
export function classChoices(
  groups: readonly ScheduleGroup[],
  series: readonly Series[],
  today: ISODate,
): ClassChoices[] {
  const over = (g: ScheduleGroup) => isArchived(g, today);
  const of = (g: ScheduleGroup): ClassChoices => ({
    label: over(g) ? `${g.name} (archived)` : g.name,
    series: classesIn(series, g.id),
  });
  return [
    ...groups.filter((g) => !over(g)).map(of),
    { label: 'No group', series: classesIn(series, null) },
    ...groups.filter(over).map(of),
  ].filter((choices) => choices.series.length > 0);
}

/** The class's usual time, length and room; the date stays. */
export const withClass = (values: ExtraFormValues, picked: Series): ExtraFormValues => ({
  ...values,
  seriesId: picked.id,
  startTime: picked.startTime,
  durationMin: String(picked.durationMin),
  location: picked.location ?? '',
});

export const blankExtra = (today: ISODate): ExtraFormValues => ({
  seriesId: '',
  date: today,
  startTime: '',
  durationMin: '',
  location: '',
});

/** `POST /api/v1/extras`. The class's own room is left out, so a new room follows there. */
export function extraBody(
  values: ExtraFormValues,
  id: string,
  picked: Series | undefined,
): CreateExtra {
  const location = values.location.trim();
  return {
    id,
    seriesId: values.seriesId,
    ...placementBody(values),
    location: location === (picked?.location ?? '') ? null : location,
  };
}

const FIELDS: FieldMap<ExtraField> = {
  paths: {
    seriesId: 'seriesId',
    date: 'date',
    startTime: 'startTime',
    durationMin: 'durationMin',
    location: 'location',
  },
  sentence: (field, message) => fieldSentence(EXTRA_LABELS[field], message),
};

export const extraProblems = (errors: readonly FieldError[]): Problems<ExtraField> =>
  problemsFor(errors, FIELDS);

export function checkExtra(body: CreateExtra): Problems<ExtraField> {
  // One thing at a time: with no class yet, there's no time to complain about.
  if (body.seriesId === '') return { fields: { seriesId: 'Pick a class' }, other: [] };
  return extraProblems(schemaErrors(createExtraSchema, body));
}

export const firstExtraProblem = (problems: Problems<ExtraField>): ExtraField | undefined =>
  firstProblem(problems, FIELD_ORDER);
