// Where one occurrence is placed by hand: the date, start time and duration that the
// Move form and the extra class form ask for, and the words and errors that go with them.

import { type ISODate, type Occurrence, updateOccurrenceSchema, type WallTime } from '@tasks/core';
import { Temporal } from 'temporal-polyfill';
import type { FieldError } from '../../lib/api.ts';
import {
  type FieldMap,
  fieldSentence,
  firstProblem,
  type Problems,
  problemsFor,
  schemaErrors,
} from '../../lib/form-problems.ts';

/** A day and time for one occurrence, as the API takes it. */
export interface Placement {
  date: ISODate;
  startTime: WallTime;
  durationMin: number;
}

/** What the inputs hold while the user types. */
export interface PlacementValues {
  date: string;
  startTime: string;
  durationMin: string;
}

export const PLACEMENT_FIELDS = ['date', 'startTime', 'durationMin'] as const;
export type PlacementField = (typeof PLACEMENT_FIELDS)[number];
export const PLACEMENT_LABELS: Record<PlacementField, string> = {
  date: 'Date',
  startTime: 'Starts at',
  durationMin: 'Duration in minutes',
};

/** Where the occurrence is now, on the wall clock of its own zone. */
export function placementOf(occ: Pick<Occurrence, 'date' | 'start' | 'end' | 'tzid'>): Placement {
  const start = Temporal.Instant.from(occ.start).toZonedDateTimeISO(occ.tzid);
  return {
    date: occ.date,
    startTime: start.toPlainTime().toString({ smallestUnit: 'minute' }),
    durationMin: (Date.parse(occ.end) - Date.parse(occ.start)) / 60_000,
  };
}

export const placementValues = (placement: Placement): PlacementValues => ({
  ...placement,
  durationMin: String(placement.durationMin),
});

/** What the API gets. An empty duration is "not a number", so the check words it. */
export function placementBody({ date, startTime, durationMin }: PlacementValues): Placement {
  const minutes = durationMin.trim();
  return { date, startTime, durationMin: minutes === '' ? Number.NaN : Number(minutes) };
}

const FIELDS: FieldMap<PlacementField> = {
  paths: {
    'move.date': 'date',
    'move.startTime': 'startTime',
    'move.durationMin': 'durationMin',
  },
  sentence: (field, message) => fieldSentence(PLACEMENT_LABELS[field], message),
};

export const moveProblems = (errors: readonly FieldError[]): Problems<PlacementField> =>
  problemsFor(errors, FIELDS);

export const checkMove = (move: Placement): Problems<PlacementField> =>
  moveProblems(schemaErrors(updateOccurrenceSchema, { move }));

export const firstPlacementProblem = (
  problems: Problems<PlacementField>,
): PlacementField | undefined => firstProblem(problems, PLACEMENT_FIELDS);
