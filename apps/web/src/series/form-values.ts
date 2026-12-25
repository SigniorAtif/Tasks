// The series form's data and rules, apart from how it's drawn (SeriesForm.tsx).
//
// The form keeps what the user typed as plain strings, exactly as the inputs
// hold them ('' for an empty box). On Save, these functions turn the strings
// into request bodies, check them with the same zod schemas the API uses
// (@tasks/core's schemas.ts), and turn any problems, ours or the server's,
// into one message per field.

import {
  type ColorToken,
  type CreateGroup,
  type CreateSeries,
  createGroupSchema,
  createSeriesSchema,
  DEFAULT_COLOR_TOKEN,
  expandDates,
  type ISODate,
  isArchived,
  type Rule,
  type ScheduleGroup,
  type Series,
  type SeriesImpactQuery,
  TIMING_FIELDS,
  type UpdateSeries,
  updateSeriesSchema,
  type Weekday,
} from '@tasks/core';
import { addDays } from '../calendar/model/dates.ts';
import { dateLabel, halfTyped } from '../calendar/model/format.ts';
import { sortedByName } from '../groups/group-list.ts';
import type { FieldError } from '../lib/api.ts';
import {
  type FieldMap,
  fieldSentence,
  firstProblem,
  mergeProblems,
  type Problems,
  problemsFor,
  schemaErrors,
} from '../lib/form-problems.ts';
import { newLastDay } from '../lib/last-day.ts';

/** The days, Monday first (B11), as the toggle buttons show them. */
export const WEEKDAYS: readonly { day: Weekday; short: string; long: string }[] = [
  { day: 'MO', short: 'Mon', long: 'Monday' },
  { day: 'TU', short: 'Tue', long: 'Tuesday' },
  { day: 'WE', short: 'Wed', long: 'Wednesday' },
  { day: 'TH', short: 'Thu', long: 'Thursday' },
  { day: 'FR', short: 'Fri', long: 'Friday' },
  { day: 'SA', short: 'Sat', long: 'Saturday' },
  { day: 'SU', short: 'Sun', long: 'Sunday' },
];

/** The "Group" select's value for "make a new group". Never a real id: those are UUIDs. */
export const NEW_GROUP = 'new';

/** Its value for "in no group". Not a real id either. */
export const NO_GROUP = 'none';

/** The "Repeats" select's value for a one-off: every 0 weeks. */
export const NEVER = 0;

/** What the form holds while the user types. */
export interface SeriesFormValues {
  title: string;
  /** `''` means "the same as the title": the box shows the title as its placeholder. */
  subject: string;
  location: string;
  /** An existing group's id, `NO_GROUP` or `NEW_GROUP`. */
  groupId: string;
  /** Only used when `groupId` is `NEW_GROUP`. */
  newGroup: { name: string; colorToken: ColorToken };
  /** Its own colour, only used when `groupId` is `NO_GROUP`. */
  colorToken: ColorToken;
  /** Every N weeks, 1 to 4, or `NEVER`. */
  interval: number;
  /** Not used when it never repeats: `startDate` is then the one day. */
  days: Weekday[];
  /** `HH:MM` from `<input type="time">`, `''` until picked. */
  startTime: string;
  /** The minutes box, as typed: a string, so it can be empty while editing. */
  durationMin: string;
  startDate: string;
  /** `''` = no last day. */
  untilDate: string;
  /** The day a new timing takes effect. Only used, and shown, when `changesTiming`. */
  appliesFrom: string;
}

/** Every input that can show an error, in the order they appear on screen. */
export const FIELD_ORDER = [
  'title',
  'subject',
  'location',
  'groupId',
  'groupName',
  'groupColor',
  'seriesColor',
  'interval',
  'days',
  'startTime',
  'durationMin',
  'appliesFrom',
  'startDate',
  'untilDate',
] as const;

export type FieldName = (typeof FIELD_ORDER)[number];

/** The labels on screen, also used to start error messages: "Title must not be empty". */
export const LABELS: Record<FieldName, string> = {
  title: 'Title',
  subject: 'Subject',
  location: 'Location',
  groupId: 'Group',
  groupName: 'Group name',
  groupColor: 'Colour',
  seriesColor: 'Colour',
  days: 'Days',
  interval: 'Repeats',
  startTime: 'Starts at',
  durationMin: 'Duration in minutes',
  appliesFrom: 'Applies from',
  startDate: 'First day',
  untilDate: 'Last day',
};

/** The changes that can make a class overlap another. A new title or room can't. */
const PLACES_IT = ['rule', 'startTime', 'durationMin', 'startDate', 'untilDate'] as const;

/** Whether saving `changes` calls for a look at what the class overlaps. */
export const canClash = (changes: UpdateSeries): boolean =>
  PLACES_IT.some((field) => changes[field] !== undefined);

/** The first field with a problem, in screen order: the one to move the focus to. */
export function firstProblemField(problems: Problems<FieldName>): FieldName | undefined {
  return firstProblem(problems, FIELD_ORDER);
}

// ---------------------------------------------------------------------------
// Starting values
// ---------------------------------------------------------------------------

/**
 * The groups the "Group" select offers, by name as on the Groups screen: every
 * one not archived (core's `isArchived`, against the user's day), plus the series' own.
 */
export function selectableGroups(
  groups: readonly ScheduleGroup[],
  today: ISODate,
  currentGroupId?: string,
): ScheduleGroup[] {
  return sortedByName(groups).filter(
    (group) => !isArchived(group, today) || group.id === currentGroupId,
  );
}

/** Where each series sits and when it starts: all a first-day suggestion needs. */
export type SeriesFirstDays = readonly Pick<
  Series,
  'groupId' | 'startDate' | 'rule' | 'previousSeriesId'
>[];

/**
 * The first day a new series in this group suggests: the earliest first day of a
 * repeating series already in it that is still to come, else today. Adding a semester's
 * twenty classes then means typing its first day once.
 */
export function suggestedFirstDay(
  groupId: string,
  seriesList: SeriesFirstDays,
  today: ISODate,
): ISODate {
  const upcoming = seriesList
    .filter((s) => s.groupId === groupId && s.startDate >= today)
    // Neither a one-off nor a new timing part-way is when the classes start.
    .filter((s) => s.rule.freq !== 'once' && s.previousSeriesId === null)
    .map((s) => s.startDate)
    .sort();
  return upcoming[0] ?? today;
}

/**
 * A new class put in another group. Its first day follows that group's
 * suggestion, unless the user already changed it from the old group's.
 */
export function withGroupChosen(
  values: SeriesFormValues,
  groupId: string,
  seriesList: SeriesFirstDays,
  today: ISODate,
): SeriesFormValues {
  const untouched = values.startDate === suggestedFirstDay(values.groupId, seriesList, today);
  return {
    ...values,
    groupId,
    startDate: untouched ? suggestedFirstDay(groupId, seriesList, today) : values.startDate,
  };
}

/** A blank form for a new class. With no groups yet, it starts on "New group". */
export function blankValues(
  today: ISODate,
  groups: readonly ScheduleGroup[],
  seriesList: SeriesFirstDays = [],
): SeriesFormValues {
  const groupId = selectableGroups(groups, today)[0]?.id ?? NEW_GROUP;
  return {
    title: '',
    subject: '',
    location: '',
    groupId,
    newGroup: { name: '', colorToken: DEFAULT_COLOR_TOKEN },
    colorToken: DEFAULT_COLOR_TOKEN,
    days: [],
    interval: 1,
    startTime: '',
    durationMin: '60',
    startDate: suggestedFirstDay(groupId, seriesList, today),
    untilDate: '',
    appliesFrom: '',
  };
}

/** The Repeats and Days inputs for a saved rule. */
function repeatsOf(rule: Rule): Pick<SeriesFormValues, 'interval' | 'days'> {
  switch (rule.freq) {
    case 'once':
      return { interval: NEVER, days: [] };
    case 'daily':
      return { interval: 1, days: WEEKDAYS.map((w) => w.day) };
    case 'weekly':
      return { interval: rule.interval, days: [...rule.byDay] };
  }
}

/**
 * The form filled in from an existing series. A daily rule shows as every day of
 * every week, which is the same thing for "every day" (the form only makes
 * weekly rules); it's only sent back if the user changes the days. A new timing
 * suggests starting today, or on the first day of a class that hasn't begun.
 */
export function valuesFromSeries(series: Series, today: ISODate): SeriesFormValues {
  const { rule } = series;
  return {
    title: series.title,
    subject: series.subject === series.title ? '' : series.subject,
    location: series.location ?? '',
    groupId: series.groupId ?? NO_GROUP,
    newGroup: { name: '', colorToken: DEFAULT_COLOR_TOKEN },
    colorToken: series.colorToken ?? DEFAULT_COLOR_TOKEN,
    ...repeatsOf(rule),
    // Postgres may send `HH:MM:SS`; the time input and the schema want `HH:MM`.
    startTime: series.startTime.slice(0, 5),
    durationMin: String(series.durationMin),
    startDate: series.startDate,
    // A one-off's last day is only its first again: the form doesn't show it.
    untilDate: rule.freq === 'once' ? '' : (series.untilDate ?? ''),
    appliesFrom: series.startDate > today ? series.startDate : today,
  };
}

// ---------------------------------------------------------------------------
// Request bodies
// ---------------------------------------------------------------------------

/** Monday first, so the same days always make the same rule (and compare equal). */
function orderedDays(days: readonly Weekday[]): Weekday[] {
  return WEEKDAYS.map((w) => w.day).filter((day) => days.includes(day));
}

/** The rule the Repeats and Days inputs describe. */
function ruleOf(values: SeriesFormValues): Rule {
  return values.interval === NEVER
    ? { freq: 'once' }
    : { freq: 'weekly', interval: values.interval, byDay: orderedDays(values.days) };
}

/**
 * The fields create and update share. `groupId` is the real id, the new group's
 * included, or `NO_GROUP`; the colour goes along only then, and is cleared in a
 * group, which has its own.
 */
function seriesFields(values: SeriesFormValues, groupId: string) {
  const minutes = values.durationMin.trim();
  const rule = ruleOf(values);
  const lastDay = rule.freq === 'once' ? values.startDate : values.untilDate;
  return {
    groupId: groupId === NO_GROUP ? null : groupId,
    colorToken: groupId === NO_GROUP ? values.colorToken : null,
    title: values.title,
    location: values.location.trim() === '' ? null : values.location,
    rule,
    startDate: values.startDate,
    untilDate: lastDay === '' ? null : lastDay,
    startTime: values.startTime,
    // An empty box is "no number", which the schema refuses, not 0.
    durationMin: minutes === '' ? Number.NaN : Number(minutes),
  };
}

/** `POST /api/v1/groups` for the inline "New group" fields. */
export function toCreateGroup(values: SeriesFormValues, id: string): CreateGroup {
  const { name, colorToken } = values.newGroup;
  return { id, name, colorToken };
}

/** `POST /api/v1/series`. `subject` only when the user typed one; the server copies the title. */
export function toCreateSeries(
  values: SeriesFormValues,
  ids: { series: string; group: string },
): CreateSeries {
  return {
    id: ids.series,
    ...seriesFields(values, ids.group),
    ...(values.subject.trim() === '' ? {} : { subject: values.subject }),
  };
}

/**
 * Every field of an edited series as the form shows it now. An empty subject
 * follows the title, as the placeholder promised.
 */
export function toFullUpdate(values: SeriesFormValues, groupId: string): UpdateSeries {
  return {
    ...seriesFields(values, groupId),
    subject: values.subject.trim() === '' ? values.title : values.subject,
  };
}

/**
 * `PATCH /api/v1/series/:id`: only the fields that differ from what the form
 * started with. Anything the user didn't touch isn't sent, so a change made on
 * another device to another field in the meantime isn't overwritten.
 */
export function changedFields(
  values: SeriesFormValues,
  initial: SeriesFormValues,
  groupId: string,
): UpdateSeries {
  const now = toFullUpdate(values, groupId);
  const before = toFullUpdate(initial, initial.groupId);
  const changes: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(now)) {
    // JSON compares the rule object by content.
    if (JSON.stringify(value) !== JSON.stringify(before[key as keyof UpdateSeries])) {
      changes[key] = value;
    }
  }
  return changes as UpdateSeries;
}

/**
 * Whether the edit changes the timing of a class that repeats, before and after. A
 * one-off has a single day, so there's no "from then on".
 */
export function changesTiming(values: SeriesFormValues, initial: SeriesFormValues): boolean {
  if (values.interval === NEVER || initial.interval === NEVER) return false;
  const changes = changedFields(values, initial, values.groupId);
  return TIMING_FIELDS.some((field) => changes[field] !== undefined);
}

/**
 * The part of a `PATCH` that starts a new timing on a day, in a new piece with this id.
 * `undefined` when the timing is the same, or corrected from the first day on. A class
 * whose timing already changed once (`retimed`) always says the day: other days can make
 * the newer timing begin earlier than the old ones did.
 */
export function toSplit(
  values: SeriesFormValues,
  initial: SeriesFormValues,
  id: string,
  retimed = false,
): UpdateSeries['split'] {
  if (!changesTiming(values, initial) || (correctsAll(values) && !retimed)) return undefined;
  return { from: values.appliesFrom, id };
}

/**
 * Whether "Applies from" is the first day or earlier: a correction, past classes included.
 * Not while its year is still being typed (`0202-…`).
 */
export function correctsAll({ appliesFrom, startDate }: SeriesFormValues): boolean {
  return !halfTyped(appliesFrom) && appliesFrom !== '' && appliesFrom <= startDate;
}

/**
 * A new first day. "Applies from" goes with it while the two are the same day, as they
 * are for a class that hasn't begun.
 */
export function withFirstDay(values: SeriesFormValues, startDate: string): SeriesFormValues {
  const together = values.appliesFrom === values.startDate;
  return { ...values, startDate, appliesFrom: together ? startDate : values.appliesFrom };
}

/** The form with its timing as it was: what Archive saves, since an ended class can't get a new one. */
export function withoutNewTiming(
  values: SeriesFormValues,
  { days, interval, startTime, durationMin }: SeriesFormValues,
): SeriesFormValues {
  return { ...values, days, interval, startTime, durationMin };
}

/**
 * What the series impact read is asked about an edit: the first day, last day,
 * timing and group Save would send, the four changes that can hide cancels. A
 * cleared last day, a new group or none hides nothing, and an empty first day or
 * no days isn't a change yet.
 */
export function impactAsk(
  values: SeriesFormValues,
  initial: SeriesFormValues,
): SeriesImpactQuery | undefined {
  const { startDate, rule, groupId } = changedFields(values, initial, values.groupId);
  const lastDay = newLastDay(
    toFullUpdate(values, values.groupId).untilDate,
    toFullUpdate(initial, initial.groupId).untilDate,
  );
  const ask: SeriesImpactQuery = {};
  if (startDate) ask.firstDay = startDate;
  if (lastDay) ask.lastDay = lastDay;
  if (groupId && groupId !== NEW_GROUP) ask.groupId = groupId;
  if (rule?.freq === 'weekly' && rule.byDay.length > 0) {
    ask.byDay = rule.byDay;
    ask.interval = rule.interval;
    if (values.appliesFrom && changesTiming(values, initial) && !correctsAll(values)) {
      ask.from = values.appliesFrom;
    }
  }
  return Object.keys(ask).length > 0 ? ask : undefined;
}

/**
 * Said under Group when the class could never show there: every class it has comes after
 * the group's last day. For a saved class, `saved` is what it is now and `earlier` its
 * older timings: one class that shows in any of them is enough.
 */
export function neverShowsWarning(
  values: SeriesFormValues,
  initial: SeriesFormValues,
  group: Pick<ScheduleGroup, 'name' | 'untilDate'> | undefined,
  saved: Series | null = null,
  earlier: readonly Series[] = [],
): string | undefined {
  const lastDay = group?.untilDate;
  const { rule, startDate } = toFullUpdate(values, values.groupId);
  if (!lastDay || !rule || !startDate || halfTyped(startDate)) return undefined;
  if (rule.freq === 'weekly' && rule.byDay.length === 0) return undefined;

  const from = saved === null ? undefined : toSplit(values, initial, '')?.from;
  if (from !== undefined && (from === '' || halfTyped(from))) return undefined;
  const pieces: Timing[] = [...earlier, { rule, startDate: from ?? startDate, untilDate: null }];
  // Until "Applies from", the timing it has now stays.
  if (saved !== null && from !== undefined) {
    pieces.push({ rule: saved.rule, startDate, untilDate: addDays(from, -1) });
  }
  if (pieces.some((piece) => meetsBy(piece, lastDay))) return undefined;
  return `${group.name} ends on ${dateLabel(lastDay)}, before this class starts. It won't show on the calendar.`;
}

type Timing = Pick<Series, 'rule' | 'startDate' | 'untilDate'>;

/** Whether the class meets at least once up to `lastDay`. */
function meetsBy(timing: Timing, lastDay: ISODate): boolean {
  const { rule, startDate } = timing;
  // The first class comes within one interval, so there's no need to look further.
  const soon = addDays(startDate, rule.freq === 'once' ? 0 : 7 * (rule.interval + 1));
  const to = lastDay < soon ? lastDay : soon;
  return expandDates(timing, { from: startDate, to }).length > 0;
}

// ---------------------------------------------------------------------------
// Problems: from the schemas here, or from the server's 422
// ---------------------------------------------------------------------------

/** Schema messages name other fields by their JSON names; say what the screen says. */
const FIELD_WORDS: Record<string, string> = {
  startDate: 'the first day',
};

/** A schema message as a sentence about one field: "Title must not be empty". */
export function fieldMessage(field: FieldName, message: string): string {
  const text = message.replace(/\bstartDate\b/g, (word) => FIELD_WORDS[word] ?? word);
  return fieldSentence(LABELS[field], text);
}

/** Where each series body path is shown. A longer path falls back to its start: `rule.byDay.0` → days. */
const SERIES_FIELDS: FieldMap<FieldName> = {
  paths: {
    title: 'title',
    subject: 'subject',
    location: 'location',
    groupId: 'groupId',
    colorToken: 'seriesColor',
    rule: 'days',
    'rule.byDay': 'days',
    'rule.interval': 'interval',
    startTime: 'startTime',
    durationMin: 'durationMin',
    startDate: 'startDate',
    untilDate: 'untilDate',
    split: 'appliesFrom',
  },
  sentence: fieldMessage,
};

/** The series form's inline "New group" fields. */
const NEW_GROUP_FIELDS: FieldMap<FieldName> = {
  paths: { name: 'groupName', colorToken: 'groupColor' },
  sentence: fieldMessage,
};

/** Turns `{ path, message }` pairs (the server's 422, or our own check) into `Problems`. */
export function problemsFromErrors(
  errors: readonly FieldError[],
  body: 'series' | 'group',
): Problems<FieldName> {
  return problemsFor(errors, body === 'series' ? SERIES_FIELDS : NEW_GROUP_FIELDS);
}

/** The new group's fields, checked by the API's own `createGroupSchema`. */
export function checkGroup(input: CreateGroup): Problems<FieldName> {
  return problemsFromErrors(schemaErrors(createGroupSchema, input), 'group');
}

/**
 * "The last day is before the first" on its own. zod skips a check that compares
 * two fields when any field has the wrong type, and an empty duration box arrives
 * as NaN, which zod counts as the wrong type. Then the full check wouldn't mention
 * the dates yet. Checking just the two dates with the same schema shows every
 * problem at once instead of one round at a time.
 */
function checkDateOrder(input: {
  startDate?: string;
  untilDate?: string | null;
}): Problems<FieldName> {
  const dates = { startDate: input.startDate, untilDate: input.untilDate };
  return problemsFromErrors(schemaErrors(updateSeriesSchema, dates), 'series');
}

/** A new series, checked by the API's own `createSeriesSchema`. */
export function checkCreateSeries(input: CreateSeries): Problems<FieldName> {
  return mergeProblems(
    problemsFromErrors(schemaErrors(createSeriesSchema, input), 'series'),
    checkDateOrder(input),
  );
}

/** An edited series: every field, so the date order is checked too, by `updateSeriesSchema`. */
export function checkUpdateSeries(input: UpdateSeries): Problems<FieldName> {
  return mergeProblems(
    problemsFromErrors(schemaErrors(updateSeriesSchema, input), 'series'),
    checkDateOrder(input),
  );
}
