// Steps 2–4 of the engine: turn generated dates into occurrences for a window.
//
//   rule dates (dates.ts) → day exceptions → overrides → wall clock + zone → instants
//
// Precedence: an explicit action on one occurrence beats a bulk rule, and a bulk rule
// beats the series rule. In code: override > day exception > series rule.

import { Temporal } from 'temporal-polyfill';
import { notePreview } from '../note.ts';
import type {
  CancelOrigin,
  CancelReason,
  DateWindow,
  DayException,
  ExtraOverride,
  ISODate,
  ModifiedOverride,
  Occurrence,
  OccurrenceKey,
  OccurrenceOverride,
  ScheduleGroup,
  Series,
  Slot,
} from '../types.ts';
import { occursOn, seriesDates } from './dates.ts';
import { extraKey, occurrenceKey } from './keys.ts';
import { isMoved, placedShows, shownOn } from './placed.ts';

type PlainDate = Temporal.PlainDate;

export interface ExpandInput {
  /** Every group that holds one of `series`. Archived groups too: their past still renders. */
  groups: readonly ScheduleGroup[];
  series: readonly Series[];
  /**
   * Overrides for these series whose original date or new date might fall in the window,
   * plus extras. Overrides for series not in `series` are ignored.
   */
  overrides: readonly OccurrenceOverride[];
  dayExceptions: readonly DayException[];
  /** Inclusive. Occurrences are included by the local date they happen on. */
  window: DateWindow;
}

/** All occurrences in the window, sorted by start time. Pure: same input, same output. */
export function expand(input: ExpandInput): Occurrence[] {
  const { from, to, inWindow, groupOf, seriesById, days } = prepare(input);
  const modified = new Map<OccurrenceKey, ModifiedOverride>();
  for (const o of input.overrides) {
    if (o.kind === 'modified') modified.set(occurrenceKey(o.seriesId, o.originalDate), o);
  }

  const out: Resolved[] = [];

  // Pass 1: dates the rule generates inside the window, except those the user moved.
  for (const s of input.series) {
    const g = groupOf(s);
    for (const d of seriesDates(s, { from, to }, g)) {
      const o = modified.get(occurrenceKey(s.id, d.toString()));
      if (o === undefined || !isMoved(o)) out.push(resolve(s, g, d, o, days));
    }
  }

  // Pass 2: what the user placed in the window: moves, wherever they came from, and
  // extras, such as make-up classes.
  for (const o of input.overrides) {
    if (o.kind === 'modified' && !isMoved(o)) continue;
    const s = seriesById.get(o.seriesId);
    if (!s || !inWindow(Temporal.PlainDate.from(shownOn(o)))) continue;
    const g = groupOf(s);
    if (!placedShows(o, g)) continue;
    out.push(
      o.kind === 'extra'
        ? resolveExtra(s, o)
        : resolve(s, g, Temporal.PlainDate.from(o.originalDate), o, days),
    );
  }

  return inOrder(out);
}

/**
 * The moved occurrences whose old slot is in the window, by that slot, wherever they are now.
 * The calendar draws a faded mark there. None when the series no longer has the slot, or
 * for a move to the same day and time.
 */
export function ghosts(input: ExpandInput): Occurrence[] {
  const { inWindow, groupOf, seriesById, days } = prepare(input);
  const out: Resolved[] = [];
  for (const o of input.overrides) {
    if (o.kind !== 'modified' || !isMoved(o)) continue;
    const s = seriesById.get(o.seriesId);
    const original = Temporal.PlainDate.from(o.originalDate);
    if (!s || !inWindow(original)) continue;
    const { occurrence } = resolve(s, groupOf(s), original, o, days);
    if (!occurrence.moved || occurrence.slot === null) continue;
    const { epochNanoseconds: startNs } = Temporal.Instant.from(occurrence.slot.start);
    out.push({ occurrence, startNs });
  }
  return inOrder(out);
}

/** What `occurrenceOn` needs: one series, its group if it has one, and what was said about the date. */
export interface OccurrenceInput {
  series: Series;
  /** `undefined` for a series in no group. */
  group: ScheduleGroup | undefined;
  /** The override on this series and date, if there is one. */
  override: ModifiedOverride | undefined;
  dayExceptions: readonly DayException[];
}

/**
 * The occurrence of the series named by `originalDate`, exactly as `expand()` would compute
 * it, wherever it was moved to. `undefined` when it doesn't show: the series never generates
 * that date (before its first day, after its own or its group's last day, or off its rule),
 * and it wasn't moved, or was moved to after the group's last day.
 */
export function occurrenceOn(
  input: OccurrenceInput,
  originalDate: ISODate,
): Occurrence | undefined {
  const { series: s, group: g } = input;
  assertZoneName(s.tzid);
  const original = Temporal.PlainDate.from(originalDate);
  const o = input.override;
  const shows = o && isMoved(o) ? placedShows(o, g) : occursOn(s, original, g);
  if (!shows) return undefined;
  return resolve(s, g, original, o, daysOffByDate(input.dayExceptions)).occurrence;
}

/** The occurrence an extra of `series` is, as `expand()` would compute it. */
export const extraOccurrence = (series: Series, extra: ExtraOverride): Occurrence =>
  resolveExtra(series, extra).occurrence;

/**
 * Overrides whose original date their series no longer generates, for example after a series
 * moved from Mondays to Tuesdays. They're never rendered; the UI shows them before a change
 * that would create them. A move is never one: it shows where it was placed. The group's last day is ignored: an override after an earlier last
 * day is dormant, not orphaned, and comes back if the last day moves later.
 */
export function findOrphans(
  series: readonly Series[],
  overrides: readonly OccurrenceOverride[],
): ModifiedOverride[] {
  const seriesById = new Map(series.map((s) => [s.id, s]));
  return overrides.filter((o): o is ModifiedOverride => {
    if (o.kind !== 'modified' || isMoved(o)) return false;
    const s = seriesById.get(o.seriesId);
    return s !== undefined && !occursOn(s, o.originalDate);
  });
}

/** The groups and series an override is placed by: their dates decide whether it shows. */
export type Placement = Pick<ExpandInput, 'groups' | 'series'>;

/**
 * The overrides that show with `current` groups and series and wouldn't with `proposed` ones:
 * what a new last day (or, later, a new first day or timing) would hide. Hidden, never
 * erased: they go dormant and come back when the date moves back. Overrides already
 * hidden aren't in the list, so a later last day hides nothing.
 */
export function stopShowing(
  overrides: readonly OccurrenceOverride[],
  current: Placement,
  proposed: Placement,
): OccurrenceOverride[] {
  const showsNow = showsWith(current);
  const showsProposed = showsWith(proposed);
  return overrides.filter((o) => showsNow(o) && !showsProposed(o));
}

// ---------------------------------------------------------------------------

/**
 * Whether `expand()` shows the override's occurrence on some day: a change to a generated
 * occurrence while the series still generates it, a move or an extra up to its group's
 * last day. Change it with `expand()`.
 */
function showsWith({ groups, series }: Placement): (o: OccurrenceOverride) => boolean {
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const seriesById = new Map(series.map((s) => [s.id, s]));
  return (o) => {
    const s = seriesById.get(o.seriesId);
    if (!s) return false;
    const g = s.groupId === null ? undefined : groupById.get(s.groupId);
    if (s.groupId !== null && !g) return false;
    return o.kind === 'extra' || isMoved(o) ? placedShows(o, g) : occursOn(s, o.originalDate, g);
  };
}

/** The checks and lookups every reading of the window starts from. */
function prepare(input: ExpandInput) {
  const from = Temporal.PlainDate.from(input.window.from);
  const to = Temporal.PlainDate.from(input.window.to);
  if (Temporal.PlainDate.compare(from, to) > 0) {
    throw new RangeError(`Window starts after it ends: ${input.window.from} > ${input.window.to}`);
  }
  for (const s of input.series) assertZoneName(s.tzid);
  const groups = new Map(input.groups.map((g) => [g.id, g]));
  return {
    from,
    to,
    inWindow: (d: PlainDate) =>
      Temporal.PlainDate.compare(d, from) >= 0 && Temporal.PlainDate.compare(d, to) <= 0,
    // `undefined` for a series in no group: nothing but its own dates bounds it.
    groupOf: (s: Series): ScheduleGroup | undefined => {
      if (s.groupId === null) return undefined;
      const g = groups.get(s.groupId);
      if (g) return g;
      throw new Error(`Series ${s.id} belongs to group ${s.groupId}, which wasn't passed in`);
    },
    seriesById: new Map(input.series.map((s) => [s.id, s])),
    days: daysOffByDate(input.dayExceptions),
  };
}

/** Sorted by the real moment, then by key so ties come out in the same order every time. */
function inOrder(found: Resolved[]): Occurrence[] {
  // Plain < and >, not localeCompare: string order must not depend on the machine's locale.
  found.sort((a, b) => {
    if (a.startNs !== b.startNs) return a.startNs < b.startNs ? -1 : 1;
    return a.occurrence.key < b.occurrence.key ? -1 : a.occurrence.key > b.occurrence.key ? 1 : 0;
  });
  return found.map((r) => r.occurrence);
}

/** An occurrence plus its start in nanoseconds since 1970, for sorting. */
interface Resolved {
  occurrence: Occurrence;
  startNs: bigint;
}

/**
 * IANA zone names only (D-025). Temporal itself throws on unknown names like "IST", but it
 * accepts a raw offset like "+05:30" as a fixed zone, which would never follow daylight saving.
 */
function assertZoneName(tzid: string): void {
  if (/^[+-]/.test(tzid)) {
    throw new RangeError(`Use an IANA zone name such as Asia/Kolkata, not an offset: ${tzid}`);
  }
}

/** The days off, by day: at most one holiday and one "I'm away" each (the first of its kind). */
type DaysOff = Map<ISODate, Partial<Record<CancelReason, DayException>>>;

function daysOffByDate(rows: readonly DayException[]): DaysOff {
  const byDay: DaysOff = new Map();
  for (const row of rows) {
    const day = byDay.get(row.day) ?? {};
    day[row.effect] ??= row;
    byDay.set(row.day, day);
  }
  return byDay;
}

/**
 * The day off that cancels this group's occurrences on `date`. A holiday cancels only
 * groups that observe holidays, never a series in no group; "I'm away" cancels them all.
 * With both on one day, the holiday wins: nobody can skip a class that wasn't held.
 */
function dayOffFor(
  g: ScheduleGroup | undefined,
  days: DaysOff,
  date: ISODate,
): DayException | undefined {
  const day = days.get(date);
  return (dayOffHits('not_held', g) ? day?.not_held : undefined) ?? day?.skipped;
}

/** Whether a day off of this kind cancels the occurrences of this group, or of no group. */
export function dayOffHits(effect: CancelReason, g: ScheduleGroup | undefined): boolean {
  return effect === 'skipped' || g?.observesHolidays === true;
}

/** Applies the layers to one generated date. */
function resolve(
  s: Series,
  g: ScheduleGroup | undefined,
  original: PlainDate,
  ov: ModifiedOverride | undefined,
  days: DaysOff,
): Resolved {
  const newDate = ov?.newDate ?? null;
  const newStartTime = ov?.newStartTime ?? null;
  const date = newDate === null ? original : Temporal.PlainDate.from(newDate);
  const time = Temporal.PlainTime.from(newStartTime ?? s.startTime);
  const moved = !date.equals(original) || !time.equals(Temporal.PlainTime.from(s.startTime));

  let status: Occurrence['status'] = 'scheduled';
  let cancelReason: CancelReason | null = null;
  let cancelOrigin: CancelOrigin | null = null;
  let holidayLabel: string | null = null;

  if (ov?.status === 'cancelled') {
    // Layer 3: the user cancelled this one occurrence.
    status = 'cancelled';
    cancelReason = ov.cancelReason;
    cancelOrigin = 'user';
  } else if (ov?.status !== 'scheduled') {
    // Layer 2: a day exception, unless the user already decided about this occurrence:
    // an explicit "it's on" (status 'scheduled') or a placement on a new date or time.
    const exception = ov && isMoved(ov) ? undefined : dayOffFor(g, days, original.toString());
    if (exception) {
      status = 'cancelled';
      cancelReason = exception.effect;
      cancelOrigin = 'holiday';
      holidayLabel = exception.label;
    }
  }

  return withTimes(
    {
      key: occurrenceKey(s.id, original.toString()),
      seriesId: s.id,
      groupId: s.groupId,
      colorToken: ownColor(s),
      title: s.title,
      subject: s.subject,
      location: s.location,
      originalDate: original.toString(),
      status,
      cancelReason,
      cancelOrigin,
      holidayLabel,
      moved,
      slot: ov && isMoved(ov) ? slotOf(s, g, original) : null,
      extra: false,
      confirmedAt: ov?.confirmedAt ?? null,
      notePreview: notePreview(ov?.note),
    },
    s.tzid,
    date,
    time,
    ov?.durationMin ?? s.durationMin,
  );
}

/** The time the rule gives the occurrence on `original`, if the series still has that date. */
function slotOf(s: Series, g: ScheduleGroup | undefined, original: PlainDate): Slot | null {
  if (!occursOn(s, original, g)) return null;
  const { start, end } = moments(
    s.tzid,
    original,
    Temporal.PlainTime.from(s.startTime),
    s.durationMin,
  );
  return { date: original.toString(), start: instant(start), end: instant(end) };
}

/** The series' own colour, or `null` in a group: the group's is used there. */
const ownColor = (s: Series) => (s.groupId === null ? s.colorToken : null);

/** An extra is exactly what the user placed. Day exceptions don't touch it. */
function resolveExtra(s: Series, ov: ExtraOverride): Resolved {
  const cancelled = ov.status === 'cancelled';
  return withTimes(
    {
      key: extraKey(ov.id),
      seriesId: s.id,
      groupId: s.groupId,
      colorToken: ownColor(s),
      title: s.title,
      subject: s.subject,
      location: ov.location ?? s.location,
      originalDate: null,
      status: cancelled ? 'cancelled' : 'scheduled',
      cancelReason: cancelled ? ov.cancelReason : null,
      cancelOrigin: cancelled ? 'user' : null,
      holidayLabel: null,
      moved: false,
      slot: null,
      extra: true,
      confirmedAt: ov.confirmedAt,
      notePreview: notePreview(ov.note),
    },
    s.tzid,
    Temporal.PlainDate.from(ov.newDate),
    Temporal.PlainTime.from(ov.newStartTime),
    ov.durationMin ?? s.durationMin,
  );
}

const instant = (t: Temporal.ZonedDateTime) => t.toInstant().toString();

/**
 * Layer 4: wall clock + zone → real moments.
 *
 * Temporal's default 'compatible' disambiguation handles daylight saving:
 * - a time inside a gap (02:30 on a spring-forward night) moves forward by the gap's length
 *   (03:30), and we flag it instead of dropping the occurrence (D-025);
 * - a time that happens twice (01:30 on a fall-back night) resolves to the first one.
 * The end is the start plus real elapsed minutes, so a 60-minute class lasts 60 minutes
 * even across a transition.
 */
function moments(tzid: string, date: PlainDate, time: Temporal.PlainTime, durationMin: number) {
  const wanted = date.toPlainDateTime(time);
  const start = wanted.toZonedDateTime(tzid);
  return {
    start,
    end: start.add({ minutes: durationMin }),
    dstShifted: !start.toPlainDateTime().equals(wanted),
  };
}

function withTimes(
  base: Omit<Occurrence, 'date' | 'start' | 'end' | 'tzid' | 'dstShifted'>,
  tzid: string,
  date: PlainDate,
  time: Temporal.PlainTime,
  durationMin: number,
): Resolved {
  const { start, end, dstShifted } = moments(tzid, date, time, durationMin);
  return {
    occurrence: {
      ...base,
      date: date.toString(),
      start: instant(start),
      end: instant(end),
      tzid,
      dstShifted,
    },
    startNs: start.epochNanoseconds,
  };
}
