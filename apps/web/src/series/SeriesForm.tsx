import { useRouter } from '@tanstack/react-router';
import {
  archiveDay,
  type Clash,
  type ISODate,
  isArchived,
  paths,
  type ScheduleGroup,
  type Series,
  type UpdateSeries,
} from '@tasks/core';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { dateLabel } from '../calendar/model/format.ts';
import { ClashNotice } from '../components/ClashNotice.tsx';
import {
  ArchiveSection,
  ColorSwatches,
  DeleteSection,
  describedBy,
  Field,
  FieldNotes,
  FormBanner,
  inputClass,
  SaveRow,
  warningId,
} from '../components/form-controls.tsx';
import { backTarget, type ClassBackTo, fromParam } from '../components/ScreenFrame.tsx';
import { ApiError, describeSaveError } from '../lib/api.ts';
import { clashesAfterSave } from '../lib/clashes.ts';
import { hasProblems, mergeProblems, NO_PROBLEMS } from '../lib/form-problems.ts';
import { useHasHistory, useHiddenChangesWarning, useSeriesChangeWarnings } from '../lib/impact.ts';
import {
  newId,
  useCreateGroup,
  useCreateSeries,
  useDeleteSeries,
  useUpdateSeries,
} from '../lib/mutations.ts';
import { useFormProblems } from '../lib/use-form-problems.ts';
import { useSyncStatus } from '../lib/use-sync-status.ts';
import { DayToggles } from './controls.tsx';
import {
  blankValues,
  canClash,
  changedFields,
  changesTiming,
  checkCreateSeries,
  checkGroup,
  checkUpdateSeries,
  correctsAll,
  type FieldName,
  firstProblemField,
  impactAsk,
  LABELS,
  NEVER,
  NEW_GROUP,
  NO_GROUP,
  neverShowsWarning,
  problemsFromErrors,
  type SeriesFormValues,
  selectableGroups,
  toCreateGroup,
  toCreateSeries,
  toFullUpdate,
  toSplit,
  valuesFromSeries,
  withFirstDay,
  withGroupChosen,
  withoutNewTiming,
} from './form-values.ts';
import { earlierTiming } from './series-list.ts';

const HINTS = {
  title: 'The short name on the calendar, like “DS”.',
  subject: 'Attendance is counted by subject. Leave it empty to use the title.',
  location: 'Optional. A room, like C-301.',
  groupName: 'Like “Classes · Sem 3”.',
  untilDate: 'Optional. Empty means it goes on until its group ends, if it has one.',
  noGroup: 'It has its own colour, never counts attendance, and holidays leave it alone.',
};

/** The banner's title when the class was deleted elsewhere (a 404). */
const CLASS_GONE = "This class doesn't exist any more";

/** Quick picks next to the minutes box: the usual class and lab lengths. */
const QUICK_DURATIONS = [
  { minutes: 60, label: '1 hour' },
  { minutes: 120, label: '2 hours' },
];

/**
 * The form to add a class (`series` is `null`) or change one, with Archive and
 * Delete below the Save row (a class that hasn't started offers only Delete).
 * Checks what was typed with the API's own schemas before sending anything,
 * creates a new group first when one was asked for, and goes back to where it was
 * opened from once it's saved. If the class then overlaps another, it says that first.
 */
export function SeriesForm(props: SeriesFormProps) {
  const { series, today, back = 'calendar' } = props;
  const router = useRouter();
  const [overlap, setOverlap] = useState<{ id: string; clashes: Clash[] } | null>(null);
  // Edit starts the form again from the class as it was just saved.
  const [round, setRound] = useState(0);

  // The clash check takes a moment. Someone who left meanwhile isn't pulled back.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  // The Edit button that had the focus is gone: start from the first field.
  useEffect(() => {
    if (round > 0) document.getElementById('series-title')?.focus();
  }, [round]);

  const leave = () => router.navigate(backTarget(back));
  async function saved(id: string, look: boolean) {
    const clashes = look ? await clashesAfterSave(id) : [];
    if (!here.current) return;
    if (clashes.length === 0) await leave();
    else setOverlap({ id, clashes });
  }
  async function editAgain(id: string) {
    if (series === null) {
      const search = { from: fromParam(back) };
      await router.navigate({ to: '/series/$seriesId', params: { seriesId: id }, search });
      return;
    }
    setRound((n) => n + 1);
    setOverlap(null);
  }

  if (overlap === null) return <Form key={round} {...props} back={back} onSaved={saved} />;
  return (
    <ClashNotice
      clashes={overlap.clashes}
      today={today}
      onKeep={() => void leave()}
      onEdit={() => void editAgain(overlap.id)}
    />
  );
}

interface SeriesFormProps {
  series: Series | null;
  /** What the class was before its timing changed, oldest first. `series` is what it is now. */
  earlier?: readonly Series[];
  groups: readonly ScheduleGroup[];
  /** Every series, for a new class: its first day suggests the earliest future first day in its group. */
  seriesList?: readonly Series[];
  /** The user's day (`todayFor`): the default first day, what counts as archived, the day Archive ends before. */
  today: ISODate;
  /** Where Save, Delete and Cancel go: the screen the form was opened from. */
  back?: ClassBackTo | undefined;
}

function Form({
  series,
  earlier = [],
  groups,
  seriesList = [],
  today,
  back = 'calendar',
  onSaved,
}: SeriesFormProps & {
  /** Where to go from here. `look`: the save may have made the class overlap another. */
  onSaved: (id: string, look: boolean) => Promise<void>;
}) {
  const router = useRouter();
  // Writes are online-only in v0.2 (D-048): Save and Delete are off while the
  // badge says offline, rather than failing after a tap.
  const online = useSyncStatus().state !== 'offline';
  // What the form started with: an edit sends only what differs from it.
  const [initial] = useState(() =>
    series === null ? blankValues(today, groups, seriesList) : valuesFromSeries(series, today),
  );
  const [values, setValues] = useState<SeriesFormValues>(initial);
  const { problems, failure, banner, register, reset, clearProblem, showProblems, showFailure } =
    useFormProblems<FieldName>(firstProblemField);

  // Ids for the rows this form creates: made on the first Save and kept, so
  // pressing Save again after a failure re-sends the same ids (D-042).
  const pendingIds = useRef<{ group?: string; series?: string; split?: string }>({});

  const createGroup = useCreateGroup();
  const createSeries = useCreateSeries();
  const updateSeries = useUpdateSeries();
  const deleteSeries = useDeleteSeries();
  const saving = createGroup.isPending || createSeries.isPending || updateSeries.isPending;
  // From a save that worked until the screen is gone: the clash check takes a moment.
  const [leaving, setLeaving] = useState(false);
  const busy = saving || leaving || deleteSeries.isPending;
  const [archiving, setArchiving] = useState(false);

  const once = values.interval === NEVER;
  const retimed = series !== null && changesTiming(values, initial);
  const appliesHint = correctsAll(values)
    ? earlier.length === 0
      ? 'From its first day: corrects every class, past ones too.'
      : `From ${dateLabel(values.startDate)}: corrects this timing, and leaves the earlier one.`
    : 'Classes before this day keep the old timing.';
  // Archive takes the earlier of the last day as typed, the group's and
  // yesterday (none for a class that starts today or later). What Archive, or
  // the first day, last day and timing as typed, would hide is said before saving.
  const rowPath = series === null ? null : `${paths.series}/${series.id}`;
  const typed = {
    // The class began with its first piece, even when its newest timing hasn't yet.
    startDate: earlier[0]?.startDate ?? values.startDate,
    untilDate: (once ? values.startDate : values.untilDate) || null,
  };
  const group = groups.find((g) => g.id === values.groupId);
  const archiveOn = series === null ? undefined : archiveDay(typed, today, group);
  const warnings = useSeriesChangeWarnings(rowPath, impactAsk(values, initial), once);
  const hiddenByArchive = useHiddenChangesWarning(rowPath, archiveOn, initial.untilDate);
  const groupWarning = [neverShowsWarning(values, initial, group, series, earlier), warnings.group]
    .filter(Boolean)
    .join(' ');
  const pieces = series === null ? [] : [...earlier, series];
  const hasHistory = useHasHistory(
    rowPath,
    pieces.map((piece) => piece.id),
  );

  const choices = selectableGroups(groups, today, series?.groupId ?? undefined);
  const makingGroup = values.groupId === NEW_GROUP;
  const errors = problems.fields;

  function set<K extends Exclude<keyof SeriesFormValues, 'newGroup'>>(
    key: K,
    value: SeriesFormValues[K],
  ) {
    setValues((v) => ({ ...v, [key]: value }));
    clearProblem(key === 'colorToken' ? 'seriesColor' : key);
  }
  function setNewGroup(change: Partial<SeriesFormValues['newGroup']>) {
    setValues((v) => ({ ...v, newGroup: { ...v.newGroup, ...change } }));
    if (change.name !== undefined) clearProblem('groupName');
    if (change.colorToken !== undefined) clearProblem('groupColor');
  }
  /** A new class's first day follows the group picked, until the user changes it. */
  function chooseGroup(groupId: string) {
    if (series === null) {
      setValues((v) => withGroupChosen(v, groupId, seriesList, today));
      clearProblem('groupId');
    } else {
      set('groupId', groupId);
    }
  }
  /** The id for the group, series or new timing this form creates: the same one on every try. */
  function pendingId(kind: 'group' | 'series' | 'split'): string {
    const id = pendingIds.current[kind] ?? newId();
    pendingIds.current[kind] = id;
    return id;
  }
  /** `split` for the request, when the timing changes from a later day on. */
  function splitOf(next: SeriesFormValues): Pick<UpdateSeries, 'split'> {
    if (series === null) return {};
    const split = toSplit(next, initial, pendingId('split'), earlier.length > 0);
    return split === undefined ? {} : { split };
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(values);
  }

  /** Save, with Archive's last day. */
  async function archive(day: ISODate) {
    // A class that ends yesterday can't change its timing today: that edit is left out.
    const kept = toSplit(values, initial, '') ? withoutNewTiming(values, initial) : values;
    const next = { ...kept, untilDate: day };
    setValues(next);
    clearProblem('untilDate');
    setArchiving(true);
    await submit(next);
    setArchiving(false);
  }

  /** Checks and sends `next`, then goes to `back`. */
  async function submit(next: SeriesFormValues) {
    if (busy || !online) return;
    reset();

    const making = next.groupId === NEW_GROUP;
    const groupId = making ? pendingId('group') : next.groupId;

    // Check everything before sending anything.
    const groupBody = making ? toCreateGroup(next, groupId) : null;
    const createBody =
      series === null
        ? toCreateSeries(next, { series: pendingId('series'), group: groupId })
        : null;
    const found = mergeProblems(
      groupBody === null ? NO_PROBLEMS : checkGroup(groupBody),
      createBody === null
        ? checkUpdateSeries({ ...toFullUpdate(next, groupId), ...splitOf(next) })
        : checkCreateSeries(createBody),
    );
    if (hasProblems(found)) return showProblems(found);

    let step: 'group' | 'series' = 'group';
    let saved = { id: series?.id ?? '', look: false };
    try {
      if (groupBody !== null) await createGroup.mutateAsync(groupBody);
      step = 'series';
      if (createBody !== null) {
        const { id } = await createSeries.mutateAsync(createBody);
        saved = { id, look: true };
      } else if (series !== null) {
        const changes = changedFields(next, initial, groupId);
        if (Object.keys(changes).length > 0) {
          const { id } = await updateSeries.mutateAsync({
            id: series.id,
            changes: { ...changes, ...splitOf(next) },
          });
          saved = { id, look: canClash(changes) };
        }
      }
    } catch (error) {
      // The server found something our check didn't: show it on the field too.
      if (error instanceof ApiError && error.code === 'validation_failed' && error.errors.length) {
        return showProblems(problemsFromErrors(error.errors, step));
      }
      // The id is already used by a row we can't see (with UUIDv7, practically
      // never): make a new one for the next try.
      if (error instanceof ApiError && error.code === 'conflict') {
        delete pendingIds.current[step];
        delete pendingIds.current.split;
      }
      return showFailure(error);
    }
    // The calendar refetches by itself: the save invalidated it.
    setLeaving(true);
    await onSaved(saved.id, saved.look);
  }

  async function remove() {
    if (series === null || busy || !online) return;
    reset();
    try {
      await deleteSeries.mutateAsync(series.id);
    } catch (error) {
      return showFailure(error);
    }
    await router.navigate(backTarget(back));
  }

  return (
    <form noValidate onSubmit={save} className="flex flex-col gap-5">
      <FormBanner
        ref={banner}
        failure={failure === null ? null : describeSaveError(failure, CLASS_GONE)}
        other={problems.other}
      />

      <Field id="series-title" label={LABELS.title} hint={HINTS.title} error={errors.title}>
        <input
          id="series-title"
          ref={register('title')}
          value={values.title}
          onChange={(e) => set('title', e.target.value)}
          autoComplete="off"
          className={inputClass}
          {...describedBy('series-title', { hint: HINTS.title, error: errors.title })}
        />
      </Field>

      <Field id="series-subject" label={LABELS.subject} hint={HINTS.subject} error={errors.subject}>
        <input
          id="series-subject"
          ref={register('subject')}
          value={values.subject}
          // Follows the title until the user types a subject of their own.
          placeholder={values.title.trim() === '' ? 'Same as the title' : values.title}
          onChange={(e) => set('subject', e.target.value)}
          autoComplete="off"
          className={inputClass}
          {...describedBy('series-subject', { hint: HINTS.subject, error: errors.subject })}
        />
      </Field>

      <Field
        id="series-location"
        label={LABELS.location}
        hint={HINTS.location}
        error={errors.location}
      >
        <input
          id="series-location"
          ref={register('location')}
          value={values.location}
          onChange={(e) => set('location', e.target.value)}
          autoComplete="off"
          className={inputClass}
          {...describedBy('series-location', { hint: HINTS.location, error: errors.location })}
        />
      </Field>

      <Field
        id="series-group"
        label={LABELS.groupId}
        hint={values.groupId === NO_GROUP ? HINTS.noGroup : undefined}
        error={errors.groupId}
        warning={groupWarning}
      >
        <select
          id="series-group"
          ref={register('groupId')}
          value={values.groupId}
          onChange={(e) => chooseGroup(e.target.value)}
          className={inputClass}
          {...describedBy('series-group', {
            hint: values.groupId === NO_GROUP ? HINTS.noGroup : undefined,
            error: errors.groupId,
            warning: groupWarning || undefined,
          })}
        >
          {choices.map((group) => (
            <option key={group.id} value={group.id}>
              {isArchived(group, today) ? `${group.name} (archived)` : group.name}
            </option>
          ))}
          <option value={NO_GROUP}>No group</option>
          <option value={NEW_GROUP}>New group…</option>
        </select>
      </Field>

      {values.groupId === NO_GROUP && (
        <ColorSwatches
          id="series-color"
          label={LABELS.seriesColor}
          value={values.colorToken}
          onChange={(colorToken) => set('colorToken', colorToken)}
          error={errors.seriesColor}
          checkedRef={register('seriesColor')}
        />
      )}

      {makingGroup && (
        <fieldset className="flex flex-col gap-4 rounded-xl p-4 ring-1 ring-slate-200 dark:ring-slate-800">
          <legend className="px-1 text-sm font-semibold">New group</legend>
          {choices.length === 0 && (
            <p className="text-sm text-slate-600 dark:text-slate-400">
              A group holds classes you manage together, such as a semester. Make your first one
              here and it's saved together with the class, or pick “No group” above.
            </p>
          )}
          <Field
            id="group-name"
            label={LABELS.groupName}
            hint={HINTS.groupName}
            error={errors.groupName}
          >
            <input
              id="group-name"
              ref={register('groupName')}
              value={values.newGroup.name}
              onChange={(e) => setNewGroup({ name: e.target.value })}
              autoComplete="off"
              className={inputClass}
              {...describedBy('group-name', { hint: HINTS.groupName, error: errors.groupName })}
            />
          </Field>
          <ColorSwatches
            id="group-color"
            label={LABELS.groupColor}
            value={values.newGroup.colorToken}
            onChange={(colorToken) => setNewGroup({ colorToken })}
            error={errors.groupColor}
            checkedRef={register('groupColor')}
          />
        </fieldset>
      )}

      {/* The timing warning covers the days below too. */}
      <Field
        id="series-interval"
        label={LABELS.interval}
        error={errors.interval}
        warning={warnings.timing ?? ''}
      >
        <select
          id="series-interval"
          ref={register('interval')}
          value={values.interval}
          onChange={(e) => set('interval', Number(e.target.value))}
          className={inputClass}
          {...describedBy('series-interval', { error: errors.interval, warning: warnings.timing })}
        >
          {earlier.length === 0 && <option value={NEVER}>Never: it happens once</option>}
          {[1, 2, 3, 4].map((n) => (
            <option key={n} value={n}>
              {n === 1 ? 'Every week' : `Every ${n} weeks`}
            </option>
          ))}
        </select>
      </Field>

      {!once && (
        <DayToggles
          id="series-days"
          label={LABELS.days}
          days={values.days}
          onChange={(days) => set('days', days)}
          error={errors.days}
          describedById={warnings.timing === undefined ? undefined : warningId('series-interval')}
          firstRef={register('days')}
        />
      )}

      <Field id="series-start-time" label={LABELS.startTime} error={errors.startTime}>
        <input
          id="series-start-time"
          ref={register('startTime')}
          type="time"
          step={60}
          value={values.startTime}
          onChange={(e) => set('startTime', e.target.value)}
          className={inputClass}
          {...describedBy('series-start-time', { error: errors.startTime })}
        />
      </Field>

      <div>
        <label htmlFor="series-duration" className="mb-1 block text-sm font-medium">
          {LABELS.durationMin}
        </label>
        <div className="flex gap-2">
          <input
            id="series-duration"
            ref={register('durationMin')}
            type="number"
            inputMode="numeric"
            min={1}
            max={1440}
            step={1}
            value={values.durationMin}
            onChange={(e) => set('durationMin', e.target.value)}
            className={`${inputClass} min-w-0 flex-1`}
            {...describedBy('series-duration', { error: errors.durationMin })}
          />
          {QUICK_DURATIONS.map(({ minutes, label }) => (
            <button
              key={minutes}
              type="button"
              aria-pressed={values.durationMin.trim() === String(minutes)}
              onClick={() => set('durationMin', String(minutes))}
              className="shrink-0 rounded-lg px-3 text-sm font-medium ring-1 ring-slate-300 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 aria-pressed:bg-indigo-600 aria-pressed:text-white aria-pressed:ring-indigo-600 dark:ring-slate-700 dark:hover:bg-slate-800 dark:aria-pressed:bg-indigo-500"
            >
              {label}
            </button>
          ))}
        </div>
        <FieldNotes id="series-duration" error={errors.durationMin} />
      </div>

      {retimed && (
        <Field
          id="series-applies-from"
          label={LABELS.appliesFrom}
          hint={appliesHint}
          error={errors.appliesFrom}
        >
          <input
            id="series-applies-from"
            ref={register('appliesFrom')}
            type="date"
            value={values.appliesFrom}
            min={earlier.length === 0 ? values.startDate : undefined}
            onChange={(e) => set('appliesFrom', e.target.value)}
            className={inputClass}
            {...describedBy('series-applies-from', {
              hint: appliesHint,
              error: errors.appliesFrom,
            })}
          />
        </Field>
      )}

      {earlier.length > 0 && (
        <div className="text-sm text-slate-600 dark:text-slate-400">
          <p>This timing is from {dateLabel(values.startDate)}.</p>
          {earlier.map((piece) => (
            <p key={piece.id}>Earlier: {earlierTiming(piece)}</p>
          ))}
        </div>
      )}

      <div className={once || earlier.length > 0 ? undefined : 'grid grid-cols-2 gap-3'}>
        {earlier.length === 0 && (
          <Field
            id="series-start-date"
            label={once ? 'Day' : LABELS.startDate}
            error={once ? errors.startDate?.replace(LABELS.startDate, 'Day') : errors.startDate}
            warning={warnings.firstDay ?? ''}
          >
            <input
              id="series-start-date"
              ref={register('startDate')}
              type="date"
              value={values.startDate}
              onChange={(e) => {
                setValues((v) => withFirstDay(v, e.target.value));
                clearProblem('startDate');
              }}
              className={inputClass}
              {...describedBy('series-start-date', {
                error: errors.startDate,
                warning: warnings.firstDay,
              })}
            />
          </Field>
        )}
        {!once && (
          <Field
            id="series-until-date"
            label={LABELS.untilDate}
            hint={HINTS.untilDate}
            error={errors.untilDate}
            warning={warnings.lastDay ?? ''}
          >
            <input
              id="series-until-date"
              ref={register('untilDate')}
              type="date"
              value={values.untilDate}
              min={values.startDate}
              onChange={(e) => set('untilDate', e.target.value)}
              className={inputClass}
              {...describedBy('series-until-date', {
                hint: HINTS.untilDate,
                error: errors.untilDate,
                warning: warnings.lastDay,
              })}
            />
          </Field>
        )}
      </div>

      <SaveRow
        saving={(saving || leaving) && !archiving}
        disabled={busy || !online}
        offline={!online}
        cancelTo={back}
      />

      {archiveOn !== undefined && (
        <ArchiveSection
          what="class"
          day={archiveOn}
          hiddenWarning={hiddenByArchive}
          onArchive={() => void archive(archiveOn)}
          archiving={archiving}
          disabled={busy || !online}
          offline={!online}
        />
      )}

      {series !== null && (
        <DeleteSection
          what="class"
          name={series.title}
          hasHistory={hasHistory}
          onDelete={() => void remove()}
          deleting={deleteSeries.isPending}
          onArchive={archiveOn === undefined ? undefined : () => void archive(archiveOn)}
          disabled={busy || !online}
          offline={!online}
          today={today}
        />
      )}
    </form>
  );
}
