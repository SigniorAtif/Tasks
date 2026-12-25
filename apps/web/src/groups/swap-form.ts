// "Start next semester…": the data and words of its form (SwapForm.tsx).

import {
  dayBefore,
  type ISODate,
  nextGroupName,
  type ScheduleGroup,
  type SwapGroup,
  type SwapPreview,
  swapGroupSchema,
} from '@tasks/core';
import { addDays, mondayOf } from '../calendar/model/dates.ts';
import { dateLabel } from '../calendar/model/format.ts';
import type { FieldError } from '../lib/api.ts';
import {
  type FieldMap,
  fieldSentence,
  firstProblem,
  type Problems,
  problemsFor,
  schemaErrors,
} from '../lib/form-problems.ts';

export interface SwapFormValues {
  name: string;
  startsOn: string;
  /** End the old group the day before the new one starts. */
  endOld: boolean;
}

export const SWAP_FIELD_ORDER = ['name', 'startsOn'] as const;
export type SwapField = (typeof SWAP_FIELD_ORDER)[number];
export const SWAP_LABELS: Record<SwapField, string> = { name: 'Name', startsOn: 'Starts on' };

/** The name counted up, and the first Monday after the old group's last day, or after today. */
export function swapValues(group: ScheduleGroup, today: ISODate): SwapFormValues {
  const after = group.untilDate !== null && group.untilDate > today ? group.untilDate : today;
  return { name: nextGroupName(group.name), startsOn: addDays(mondayOf(after), 7), endOld: false };
}

/** Whether both groups would have classes from `startsOn` on. */
export function runsAlongside(group: ScheduleGroup, startsOn: ISODate): boolean {
  return group.untilDate === null || group.untilDate >= startsOn;
}

/** The old group's new last day, when the swap gives it one. */
export function oldLastDay(values: SwapFormValues, group: ScheduleGroup): ISODate | undefined {
  if (!values.endOld || values.startsOn === '' || !runsAlongside(group, values.startsOn)) {
    return undefined;
  }
  return dayBefore(values.startsOn);
}

/**
 * `POST /api/v1/groups/:id/swap`. `endedBefore`: an earlier try, whose answer never came,
 * asked to end the old group. Then the last day is said either way, to put it back.
 */
export function swapBody(
  values: SwapFormValues,
  group: ScheduleGroup,
  id: string,
  endedBefore = false,
): SwapGroup {
  const lastDay = oldLastDay(values, group) ?? (endedBefore ? group.untilDate : undefined);
  const { name, startsOn } = values;
  return { id, name, startsOn, ...(lastDay === undefined ? {} : { lastDay }) };
}

const SWAP_FIELDS: FieldMap<SwapField> = {
  paths: { name: 'name', startsOn: 'startsOn' },
  sentence: (field, message) => fieldSentence(SWAP_LABELS[field], message),
};

export function swapProblemsFromErrors(errors: readonly FieldError[]): Problems<SwapField> {
  return problemsFor(errors, SWAP_FIELDS);
}

export function checkSwap(body: SwapGroup): Problems<SwapField> {
  return swapProblemsFromErrors(schemaErrors(swapGroupSchema, body));
}

export function firstSwapProblem(problems: Problems<SwapField>): SwapField | undefined {
  return firstProblem(problems, SWAP_FIELD_ORDER);
}

/** "Creates 6 classes from 4 Jan 2027. 1 one-off stays with Sem 3." */
export function previewSentence(
  { classes, oneOffs }: SwapPreview,
  startsOn: ISODate,
  group: ScheduleGroup,
): string {
  const from = `from ${dateLabel(startsOn)}`;
  const makes =
    classes === 0
      ? 'There are no classes to copy: the new group starts empty.'
      : `Creates ${classes === 1 ? '1 class' : `${classes} classes`} ${from}.`;
  if (oneOffs === 0) return makes;
  return `${makes} ${oneOffs === 1 ? '1 one-off stays' : `${oneOffs} one-offs stay`} with ${group.name}.`;
}
