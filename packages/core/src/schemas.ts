// Request schemas for the calendar routes (D-041). One definition, two users: the
// API parses request bodies and query strings with them, and the PWA's series
// form checks what the user typed with the very same rules before sending, so
// the two can never disagree about what's valid.
//
// Each schema turns untrusted input into a typed value or a list of field errors
// ("parse, don't validate"). Dates and times stay strings, like everywhere else
// in core; the checks parse them with Temporal to make sure they're real.
//
// Create schemas take a client-generated UUIDv7 `id` (D-034): a retried create
// sends the same id again, and the server answers with the row it already has
// instead of making a second one (D-042).

import { Temporal } from 'temporal-polyfill';
import { z } from 'zod';
import { MAX_ESTIMATE_MINUTES } from './estimate.ts';
import { countWords, MAX_NOTE_CHARS, MAX_NOTE_WORDS } from './note.ts';
import { COLOR_TOKENS, DEFAULT_COLOR_TOKEN } from './palette.ts';
import { MAX_INTERVAL } from './recurrence/dates.ts';
import { MAX_TASK_NOTES, MAX_TASK_TITLE, TASK_STATUSES } from './tasks.ts';
import type { CancelReason, Rule, Weekday } from './types.ts';

/** The widest window `GET /api/v1/calendar` answers, counting both ends (B7). */
export const MAX_CALENDAR_DAYS = 62;

const WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const satisfies readonly Weekday[];

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

function isRealDate(value: string): boolean {
  try {
    Temporal.PlainDate.from(value);
    return true;
  } catch {
    return false;
  }
}

/**
 * `YYYY-MM-DD`, and a day that exists (`2026-02-30` doesn't). The format check
 * aborts, so `13/10/2026` gets one message, not a second "not a real date".
 */
export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'must be a date like 2026-10-13', abort: true })
  .refine(isRealDate, 'is not a real date')
  // Typing a year in a date box passes through 0002, 0020 and 0202.
  .refine((date) => date >= '1900', 'needs a year like 2026');

/** `HH:MM` on a 24-hour clock. Seconds aren't accepted: the calendar works in minutes. */
export const wallTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be a time like 09:30');

/**
 * An IANA zone name (D-025), returned in its canonical spelling (`asia/kolkata` →
 * `Asia/Kolkata`). Abbreviations like `IST` and raw offsets like `+05:30` are refused:
 * an offset never follows daylight saving, and abbreviations are ambiguous.
 */
export const ianaZoneSchema = z
  .string()
  .max(64)
  .transform((value, ctx) => {
    const fail = () => {
      ctx.addIssue({ code: 'custom', message: 'must be a time zone name like Asia/Kolkata' });
      return z.NEVER;
    };
    if (/^[+-]/.test(value)) return fail();
    try {
      return Temporal.ZonedDateTime.from({ year: 2026, month: 1, day: 1, timeZone: value })
        .timeZoneId;
    } catch {
      return fail();
    }
  });

export const colorTokenSchema = z.enum(COLOR_TOKENS);

/** A UUIDv7: time-ordered, so new rows land at the end of the index (D-034). */
const newIdSchema = z.uuidv7({ error: 'must be a UUIDv7' });

/** Any existing row's id. */
const idSchema = z.uuid({ error: 'must be a UUID' });

/** Trimmed text of 1 to `max` characters. */
const text = (max: number) => z.string().trim().min(1, 'must not be empty').max(max);

/** Optional free text: blank becomes `null`, so "no location" has one spelling. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => (value === '' ? null : value));

/** Days in `[from, to]`, counting both ends. Both are valid ISO dates. */
function daysInclusive(from: string, to: string): number {
  return Temporal.PlainDate.from(from).until(to, { largestUnit: 'days' }).days + 1;
}

// ---------------------------------------------------------------------------
// Rules (D-024)
// ---------------------------------------------------------------------------

/** Monday first, each day once, so equal rules are stored identically. */
function normaliseDays(days: readonly Weekday[]): Weekday[] {
  return WEEKDAYS.filter((day) => days.includes(day));
}

const weeklyRuleSchema = z.object({
  freq: z.literal('weekly'),
  interval: z.number().int().min(1).max(MAX_INTERVAL.weekly),
  byDay: z.array(z.enum(WEEKDAYS)).min(1, 'pick at least one day').transform(normaliseDays),
});

export const ruleSchema = z.discriminatedUnion('freq', [
  z.object({ freq: z.literal('once') }),
  z.object({
    freq: z.literal('daily'),
    interval: z.number().int().min(1).max(MAX_INTERVAL.daily),
  }),
  weeklyRuleSchema,
]);

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

/**
 * `POST /api/v1/groups`. A group is a folder: it has no first day, only an
 * optional last day (ADR v0.3).
 */
export const createGroupSchema = z
  .object({
    id: newIdSchema,
    name: text(80),
    colorToken: colorTokenSchema.default(DEFAULT_COLOR_TOKEN),
    /** Last day, inclusive. `null` = open-ended (a semester whose last day isn't known yet). */
    untilDate: isoDateSchema.nullable().default(null),
    /** Left out, it follows `attendance`: a holiday calls off classes, not a run. */
    observesHolidays: z.boolean().optional(),
    attendance: z.boolean().default(true),
    attendanceThresholdPct: z.number().int().min(0).max(100).default(75),
    attendanceTrackingFrom: isoDateSchema.nullable().default(null),
  })
  .transform(({ observesHolidays, ...group }) => ({
    ...group,
    observesHolidays: observesHolidays ?? group.attendance,
  }));

/**
 * `POST /api/v1/groups/:id/swap`: copies the group into a new one for the next semester,
 * whose classes all begin on `startsOn`. With `lastDay`, the old group ends then, in the
 * same step. The same `id` again, with something else asked, makes the copy again.
 */
export const swapGroupSchema = z.object({
  /** The new group's id. */
  id: newIdSchema,
  name: text(80),
  startsOn: isoDateSchema,
  /** The old group's last day from now on. Left out, it stays as it is. */
  lastDay: isoDateSchema.nullable().optional(),
});

/** `GET /api/v1/groups/:id/swap?startsOn=2027-01-05`: what that swap would make. */
export const swapPreviewQuerySchema = swapGroupSchema.pick({ startsOn: true });

/** `PATCH /api/v1/groups/:id`: only the fields being changed. */
export const updateGroupSchema = z
  .object({
    name: text(80),
    colorToken: colorTokenSchema,
    untilDate: isoDateSchema.nullable(),
    observesHolidays: z.boolean(),
    attendance: z.boolean(),
    attendanceThresholdPct: z.number().int().min(0).max(100),
    attendanceTrackingFrom: isoDateSchema.nullable(),
  })
  .partial();

// ---------------------------------------------------------------------------
// Series
// ---------------------------------------------------------------------------

const seriesDatesCheck = {
  check: (s: { startDate?: string; untilDate?: string | null }) =>
    s.startDate === undefined || s.untilDate == null || s.untilDate >= s.startDate,
  params: { path: ['untilDate'], message: 'must be on or after startDate' },
};

/** A one-off's last day is its only day (ADR v0.3b). An open last day is fine: it gets filled in. */
const onceDatesCheck = {
  check: (s: { rule?: Rule; startDate?: string; untilDate?: string | null }) =>
    s.rule?.freq !== 'once' ||
    s.startDate === undefined ||
    s.untilDate == null ||
    s.untilDate === s.startDate,
  params: { path: ['untilDate'], message: 'must be the same day for something that happens once' },
};

const seriesFields = {
  /** `null` = in no group. */
  groupId: idSchema.nullable(),
  /** Used only while the series is in no group. */
  colorToken: colorTokenSchema.nullable(),
  /** The short name on the calendar block: "DS". */
  title: text(80),
  /** The full name attendance is counted by (B8): "Data Structures". */
  subject: text(120),
  location: optionalText(80),
  rule: ruleSchema,
  /** The first day it can happen, and the anchor for "every N weeks". */
  startDate: isoDateSchema,
  /** The last day it can happen, inclusive. `null` = until its group ends, if it's in one. */
  untilDate: isoDateSchema.nullable(),
  startTime: wallTimeSchema,
  /** Up to a whole day. */
  durationMin: z.number().int().min(1).max(1440),
  tzid: ianaZoneSchema,
};

/**
 * `POST /api/v1/series`. `subject` defaults to the title (B8), `location` and
 * `untilDate` to `null`, or to its only day for a one-off. In no group, it gets the
 * default colour unless it brings one. Without `tzid`, the server uses the user's
 * profile zone.
 */
export const createSeriesSchema = z
  .object({
    id: newIdSchema,
    ...seriesFields,
    subject: seriesFields.subject.optional(),
    location: seriesFields.location.default(null),
    untilDate: seriesFields.untilDate.default(null),
    tzid: seriesFields.tzid.optional(),
    colorToken: seriesFields.colorToken.default(null),
  })
  .refine(seriesDatesCheck.check, seriesDatesCheck.params)
  .refine(onceDatesCheck.check, onceDatesCheck.params)
  .transform(({ subject, colorToken, untilDate, ...rest }) => ({
    ...rest,
    subject: subject ?? rest.title,
    colorToken: colorToken ?? (rest.groupId === null ? DEFAULT_COLOR_TOKEN : null),
    untilDate: rest.rule.freq === 'once' ? rest.startDate : untilDate,
  }));

/**
 * `PATCH /api/v1/series/:id`: only the fields being changed. A split series is changed as
 * one, whichever piece `:id` names: its title, subject, room, group and colour in every
 * piece, its timing and last day in the last.
 *
 * With `split`, a new timing (`rule`, `startTime`, `durationMin`) applies from that day
 * on, in a new piece with the client's `id`, and earlier occurrences keep the old one
 * (D-023). Without it, or with a day no later than the last piece's first, the timing of
 * that piece is corrected in place, past occurrences included.
 */
export const updateSeriesSchema = z
  .object({ ...seriesFields, split: z.object({ from: isoDateSchema, id: newIdSchema }) })
  .partial()
  .refine(seriesDatesCheck.check, seriesDatesCheck.params)
  .refine(onceDatesCheck.check, onceDatesCheck.params);

// ---------------------------------------------------------------------------
// The calendar
// ---------------------------------------------------------------------------

/** `GET /api/v1/calendar?from=2026-10-12&to=2026-10-18`: both days included. */
export const calendarQuerySchema = z
  .object({ from: isoDateSchema, to: isoDateSchema })
  .superRefine(({ from, to }, ctx) => {
    // zod runs this even when a date above already failed its own check (only
    // type errors stop it), and counting the days of `2026-02-30` would throw.
    // Those dates already have their error; there's nothing more to say.
    if (!isRealDate(from) || !isRealDate(to)) return;
    if (to < from) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: 'must be on or after from' });
    } else if (daysInclusive(from, to) > MAX_CALENDAR_DAYS) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: `the window can span at most ${MAX_CALENDAR_DAYS} days`,
      });
    }
  });

// ---------------------------------------------------------------------------
// Days off
// ---------------------------------------------------------------------------

/** The longest batch of days off: a summer break fits, a wrong year doesn't. */
export const MAX_DAYS_OFF = 120;

const daysOffFields = z.object({
  from: isoDateSchema,
  to: isoDateSchema,
  /** `not_held` for a holiday, `skipped` for "I'm away". */
  effect: z.enum(['not_held', 'skipped']),
});

/** Both days real (each has its own error otherwise), in order, and not too many. */
function checkDaysOff({ from, to }: { from: string; to: string }, ctx: z.RefinementCtx): void {
  if (!isRealDate(from) || !isRealDate(to)) return;
  if (to < from) {
    ctx.addIssue({ code: 'custom', path: ['to'], message: 'must be on or after the first day' });
  } else if (daysInclusive(from, to) > MAX_DAYS_OFF) {
    const message = `makes it more than ${MAX_DAYS_OFF} days`;
    ctx.addIssue({ code: 'custom', path: ['to'], message });
  }
}

/**
 * `GET /api/v1/days-off/preview?from=2026-11-07&to=2026-11-09&effect=not_held`. With
 * `batchId`, what that batch already saved is left out: it's about to be replaced.
 */
export const daysOffPreviewSchema = daysOffFields
  .extend({ batchId: newIdSchema.optional() })
  .superRefine(checkDaysOff);

/**
 * `POST /api/v1/days-off`: one row per day of the range, under the client's `batchId`.
 * The same `batchId` again replaces the batch, so a retry never makes a second one.
 */
export const createDaysOffSchema = daysOffFields
  .extend({ batchId: newIdSchema, label: text(60) })
  .superRefine(checkDaysOff);

// ---------------------------------------------------------------------------
// What a change would hide
// ---------------------------------------------------------------------------

/**
 * `GET /api/v1/groups/:id/impact?lastDay=2026-11-27`, and the same on a series:
 * the last day being considered. Without one, nothing changes and nothing is hidden.
 */
export const impactQuerySchema = z.object({ lastDay: isoDateSchema.optional() });

/**
 * `GET /api/v1/series/:id/impact`: a series can also be asked about a new first day
 * (`?firstDay=2026-10-01`), since moving it later hides what came before, and a new
 * weekly timing (`?byDay=MO,FR&interval=2`, always the two together), which hides
 * what was on the days it no longer produces. A new group (`?groupId=`) hides what
 * comes after that group's last day. With `?from=`, the new timing starts on that day,
 * as `split.from` does in a `PATCH`, so only what comes later can be hidden by it.
 */
export const seriesImpactQuerySchema = impactQuerySchema
  .extend({
    firstDay: isoDateSchema.optional(),
    groupId: idSchema.optional(),
    from: isoDateSchema.optional(),
    byDay: z
      .string()
      .transform((days) => days.split(','))
      .pipe(weeklyRuleSchema.shape.byDay)
      .optional(),
    interval: z.coerce.number().pipe(weeklyRuleSchema.shape.interval).optional(),
  })
  .superRefine(({ byDay, interval }, ctx) => {
    if (byDay === undefined && interval !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['byDay'], message: 'is needed with interval' });
    } else if (byDay !== undefined && interval === undefined) {
      ctx.addIssue({ code: 'custom', path: ['interval'], message: 'is needed with byDay' });
    }
  });

// ---------------------------------------------------------------------------
// One occurrence
// ---------------------------------------------------------------------------

/** Where the user places one class by hand: a move or an extra. */
const placementFields = {
  date: isoDateSchema,
  startTime: wallTimeSchema,
  durationMin: z.number().int().min(1).max(1440),
};

/**
 * Free text as it's stored: `null` when blank. Postgres can't store the NUL character, which
 * a paste can bring along.
 */
function storedText(text: string): string | null {
  const stored = text.replaceAll('\0', '');
  return stored.trim() === '' ? null : stored;
}

const noteSchema = z
  .string()
  .max(MAX_NOTE_CHARS, `must be ${MAX_NOTE_CHARS.toLocaleString('en')} characters or fewer`)
  .refine((note) => countWords(note) <= MAX_NOTE_WORDS, {
    message: `must be ${MAX_NOTE_WORDS.toLocaleString('en')} words or fewer`,
  })
  .transform(storedText)
  .nullable();

const changeFields = {
  /** `null` = inherit from the series: scheduled again. */
  status: z.enum(['cancelled']).nullable().optional(),
  cancelReason: z.enum(['not_held', 'skipped']).nullable().optional(),
  note: noteSchema.optional(),
};

/** Refuses a body with no change in it, or more than one. */
function oneChange(
  change: { status?: unknown; cancelReason?: unknown; note?: unknown; move?: unknown },
  ctx: z.RefinementCtx,
): void {
  const issue = (path: string, message: string) =>
    ctx.addIssue({ code: 'custom', path: [path], message });
  const { status, cancelReason, note, move } = change;
  const alone = move !== undefined ? 'move' : note !== undefined ? 'note' : undefined;
  if (alone !== undefined) {
    const sent = Object.values(change).filter((value) => value !== undefined);
    if (sent.length > 1) issue(alone, 'must come alone');
    return;
  }
  if (status === undefined) issue('status', 'is needed');
  if (cancelReason === undefined) issue('cancelReason', 'is needed');
  else if (cancelReason !== null && status !== 'cancelled') {
    issue('cancelReason', 'must be null unless status is cancelled');
  }
}

/**
 * `PATCH /api/v1/occurrences/:seriesId/:originalDate`. Cancel with
 * `{ status: 'cancelled', cancelReason }`, where the reason is `not_held` (Prof),
 * `skipped` (Me) or `null` (Not today); restore with `{ status: null, cancelReason: null }`.
 * The server doesn't check the reason against the group's attendance setting: that
 * setting only decides which buttons the sheet shows.
 *
 * Or place it with `{ move: { date, startTime, durationMin } }`, and put it back with
 * `{ move: null }`. Or write its note with `{ note }`; `null` or an empty text removes it.
 * One of the three at a time: a cancelled class is restored before it moves, and a note
 * waiting offline never carries an old cancel with it.
 */
export const updateOccurrenceSchema = z
  .object({
    ...changeFields,
    move: z.object(placementFields).nullable().optional(),
  })
  .superRefine(oneChange);

/** `PATCH /api/v1/extras/:id`: as `updateOccurrenceSchema`, but an extra never moves. */
export const updateExtraSchema = z.object(changeFields).superRefine(oneChange);

/**
 * `POST /api/v1/extras`: one more class than the timetable has, such as a make-up lecture.
 * The same `id` again replaces where it was put, so a retry never adds a second one.
 */
export const createExtraSchema = z.object({
  id: newIdSchema,
  /** The class it belongs to. */
  seriesId: idSchema,
  ...placementFields,
  /** Left out or `null`: the class's room. Empty: no room. */
  location: z.string().trim().max(80).nullable().default(null),
});

/** What `app_events` counts. The server records all but `open` and `report` by itself. */
export const EVENT_NAMES = ['open', 'cancel', 'restore', 'swap', 'days_off', 'report'] as const;
export type EventName = (typeof EVENT_NAMES)[number];

/**
 * `POST /api/v1/events`: what only the phone knows. The app was opened, or a class on the
 * calendar is wrong. The same `id` again changes nothing.
 */
export const createEventSchema = z.discriminatedUnion('name', [
  z.object({ id: newIdSchema, name: z.literal('open') }),
  z.object({
    id: newIdSchema,
    name: z.literal('report'),
    /** The occurrence's `key`: which class, and which of its days. */
    occurrence: z.string().min(1).max(80),
    /** The day it shows on. */
    day: isoDateSchema,
    /** What's wrong, if anything was typed. */
    text: optionalText(500).default(null),
  }),
]);

/** The body that cancels one occurrence, restores it or changes its reason. */
export interface CancelChange {
  status: 'cancelled' | null;
  cancelReason: CancelReason | null;
}

/** The body that writes one occurrence's note, or removes it with `null`. */
export interface NoteChange {
  note: string | null;
}

// What callers send (before defaults and normalising), for the PWA's forms and tests.
export type CreateGroup = z.input<typeof createGroupSchema>;
export type UpdateGroup = z.input<typeof updateGroupSchema>;
export type SwapGroup = z.input<typeof swapGroupSchema>;
export type CreateSeries = z.input<typeof createSeriesSchema>;
export type UpdateSeries = z.input<typeof updateSeriesSchema>;
export type CalendarQuery = z.input<typeof calendarQuerySchema>;
export type UpdateOccurrence = z.input<typeof updateOccurrenceSchema>;
export type CreateExtra = z.input<typeof createExtraSchema>;
export type CreateEvent = z.input<typeof createEventSchema>;
export type CreateDaysOff = z.input<typeof createDaysOffSchema>;

/**
 * A series' impact question as the server reads it: the days as a list, the
 * interval a number. The PWA builds one from its form and writes it into the
 * query string.
 */
export type SeriesImpactQuery = z.output<typeof seriesImpactQuerySchema>;

// ---------------------------------------------------------------------------
// Tasks (ADR v1.0)
// ---------------------------------------------------------------------------

const estimateSchema = z.int().min(1).max(MAX_ESTIMATE_MINUTES);

/** `POST /api/v1/tasks`. The task is open, and goes to the end of the list. */
export const createTaskSchema = z.object({
  id: newIdSchema,
  title: text(MAX_TASK_TITLE),
  /** `null` = Misc. */
  projectId: idSchema.nullable().default(null),
  estimateMinutes: estimateSchema.nullable().default(null),
});
export type CreateTask = z.input<typeof createTaskSchema>;

/** Where to put a row: right after the one with this id, or first in its list (`null`). */
const afterSchema = idSchema.nullable().optional();

/** `PATCH /api/v1/tasks/:id`: only the fields that change. */
export const updateTaskSchema = z.object({
  title: text(MAX_TASK_TITLE).optional(),
  /** Another project, or `null` for Misc. The task goes to the end of its new list, unless `after` says where. */
  projectId: idSchema.nullable().optional(),
  after: afterSchema,
  notes: z
    .string()
    .max(MAX_TASK_NOTES, `must be ${MAX_TASK_NOTES.toLocaleString('en')} characters or fewer`)
    .transform(storedText)
    .nullable()
    .optional(),
  dueDate: isoDateSchema.nullable().optional(),
  estimateMinutes: estimateSchema.nullable().optional(),
  /** Setting the status it already has changes nothing, the closing time included. */
  status: z.enum(TASK_STATUSES).optional(),
});
export type UpdateTask = z.input<typeof updateTaskSchema>;

/** `POST /api/v1/tasks/:id/checklist`. The item goes to the end, not ticked. */
export const createChecklistItemSchema = z.object({
  id: newIdSchema,
  text: text(MAX_TASK_TITLE),
});
export type CreateChecklistItem = z.input<typeof createChecklistItemSchema>;

/** `PATCH /api/v1/tasks/:id/checklist/:itemId`: only the fields that change. */
export const updateChecklistItemSchema = z.object({
  text: text(MAX_TASK_TITLE).optional(),
  done: z.boolean().optional(),
});
export type UpdateChecklistItem = z.input<typeof updateChecklistItemSchema>;

/** `POST /api/v1/projects`. The project goes to the end of the list. */
export const createProjectSchema = z.object({
  id: newIdSchema,
  name: text(80),
  colorToken: colorTokenSchema.default(DEFAULT_COLOR_TOKEN),
});
export type CreateProject = z.input<typeof createProjectSchema>;

/** `PATCH /api/v1/projects/:id`: only the fields that change. */
export const updateProjectSchema = z.object({
  name: text(80).optional(),
  colorToken: colorTokenSchema.optional(),
  /** `false` brings it back. Setting what it already is changes nothing. */
  archived: z.boolean().optional(),
  after: afterSchema,
});
export type UpdateProject = z.input<typeof updateProjectSchema>;
