import { useQuery } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import { archiveDay, type ISODate, paths, type ScheduleGroup } from '@tasks/core';
import { type FormEvent, useRef, useState } from 'react';
import {
  ArchiveSection,
  belowSaveRow,
  ColorSwatches,
  DeleteSection,
  describedBy,
  Field,
  FormBanner,
  inputClass,
  neutralTone,
  quietButton,
  SaveRow,
} from '../components/form-controls.tsx';
import { ApiError, describeSaveError } from '../lib/api.ts';
import { hasProblems } from '../lib/form-problems.ts';
import { useHasHistory, useHiddenChangesWarning } from '../lib/impact.ts';
import { newId, useCreateGroup, useDeleteGroup, useUpdateGroup } from '../lib/mutations.ts';
import { seriesListQuery } from '../lib/queries.ts';
import { useFormProblems } from '../lib/use-form-problems.ts';
import { useSyncStatus } from '../lib/use-sync-status.ts';
import {
  blankGroupValues,
  checkGroupForm,
  firstGroupProblem,
  GROUP_LABELS,
  type GroupField,
  type GroupFormValues,
  groupChanges,
  groupCreateBody,
  groupProblemsFromErrors,
  valuesFromGroup,
} from './group-form.ts';

const HINTS = {
  name: 'Like “Classes · Sem 3” or “Health”.',
  attendance:
    'Cancelling a class asks why: Prof (it wasn’t held) or Me (I skipped it). Off, a cancel is just “Not today”.',
  holidays: 'A holiday under Days off cancels its classes. “I’m away” cancels them either way.',
  untilDate:
    'Optional. Every class in the group ends on this day. Once it has passed, the group moves to Archived.',
};

/** The banner's title when the group was deleted elsewhere (a 404). */
const GROUP_GONE = "This group doesn't exist any more";

/**
 * The form to make a group (`group` is `null`) or change one: name, colour,
 * attendance, holidays and last day, with Archive and Delete below the Save row. Checks
 * what was typed with the API's own schema before sending anything, and goes
 * back to Groups once it's saved or deleted.
 */
export function GroupForm({
  group,
  today,
}: {
  group: ScheduleGroup | null;
  /** The user's day (`todayFor`): Archive ends the group the day before. */
  today: ISODate;
}) {
  const router = useRouter();
  // Writes are online-only (D-048): Save is off while the badge says offline.
  const online = useSyncStatus().state !== 'offline';
  // What the form started with: an edit sends only what differs from it.
  const [initial] = useState(() => (group === null ? blankGroupValues() : valuesFromGroup(group)));
  const [values, setValues] = useState<GroupFormValues>(initial);
  const { problems, failure, banner, register, reset, clearProblem, showProblems, showFailure } =
    useFormProblems<GroupField>(firstGroupProblem);

  // The new group's id: made on the first Save and kept, so Save again after a
  // failure re-sends the same id and can't make a second group (D-042).
  const pendingId = useRef<string | undefined>(undefined);

  const createGroup = useCreateGroup();
  const updateGroup = useUpdateGroup();
  const deleteGroup = useDeleteGroup();
  const saving = createGroup.isPending || updateGroup.isPending;
  const busy = saving || deleteGroup.isPending;
  const [archiving, setArchiving] = useState(false);
  const errors = problems.fields;

  // Archive takes the earlier of the last day as typed and yesterday, and what
  // either would hide is said before saving.
  const rowPath = group === null ? null : `${paths.groups}/${group.id}`;
  const typedLastDay = values.untilDate === '' ? null : values.untilDate;
  const archiveOn = group === null ? undefined : archiveDay({ untilDate: typedLastDay }, today);
  const hiddenByTyped = useHiddenChangesWarning(rowPath, values.untilDate, initial.untilDate);
  const hiddenByArchive = useHiddenChangesWarning(rowPath, archiveOn, initial.untilDate);
  const allSeries = useQuery({ ...seriesListQuery, enabled: group !== null });
  const hasHistory = useHasHistory(
    rowPath,
    allSeries.data?.series.filter((s) => s.groupId === group?.id).map((s) => s.id),
  );

  function set<K extends GroupField>(key: K, value: GroupFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    clearProblem(key);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(values);
  }

  /** Save, with Archive's last day. */
  async function archive(day: ISODate) {
    const next = { ...values, untilDate: day };
    setValues(next);
    clearProblem('untilDate');
    setArchiving(true);
    await submit(next);
    setArchiving(false);
  }

  /** Checks and sends `next`, then goes back to Groups. */
  async function submit(next: GroupFormValues) {
    if (busy || !online) return;
    reset();

    const found = checkGroupForm(next);
    if (hasProblems(found)) return showProblems(found);

    try {
      if (group === null) {
        pendingId.current ??= newId();
        await createGroup.mutateAsync(groupCreateBody(next, pendingId.current));
      } else {
        const changes = groupChanges(next, initial);
        if (Object.keys(changes).length > 0) {
          await updateGroup.mutateAsync({ id: group.id, changes });
        }
      }
    } catch (error) {
      // The server found something our check didn't: show it on the field too.
      if (error instanceof ApiError && error.code === 'validation_failed' && error.errors.length) {
        return showProblems(groupProblemsFromErrors(error.errors));
      }
      // The id is already used by a row we can't see (with UUIDv7, practically
      // never): make a new one for the next try.
      if (error instanceof ApiError && error.code === 'conflict') pendingId.current = undefined;
      return showFailure(error);
    }
    await router.navigate({ to: '/groups' });
  }

  /** Deletes the group, with every class in it, then goes back to Groups. */
  async function remove() {
    if (group === null || busy || !online) return;
    reset();
    try {
      await deleteGroup.mutateAsync(group.id);
    } catch (error) {
      return showFailure(error);
    }
    await router.navigate({ to: '/groups' });
  }

  return (
    <form noValidate onSubmit={save} className="flex flex-col gap-5">
      <FormBanner
        ref={banner}
        failure={failure === null ? null : describeSaveError(failure, GROUP_GONE)}
        other={problems.other}
      />

      <Field id="group-name" label={GROUP_LABELS.name} hint={HINTS.name} error={errors.name}>
        <input
          id="group-name"
          ref={register('name')}
          value={values.name}
          onChange={(e) => set('name', e.target.value)}
          autoComplete="off"
          className={inputClass}
          {...describedBy('group-name', { hint: HINTS.name, error: errors.name })}
        />
      </Field>

      <ColorSwatches
        id="group-color"
        label={GROUP_LABELS.colorToken}
        value={values.colorToken}
        onChange={(colorToken) => set('colorToken', colorToken)}
        error={errors.colorToken}
        checkedRef={register('colorToken')}
      />

      <Checkbox
        id="group-attendance"
        label="Count attendance"
        hint={HINTS.attendance}
        checked={values.attendance}
        onChange={(attendance) =>
          setValues((v) => ({
            ...v,
            attendance,
            // A new group that isn't for classes (Health) doesn't stop for holidays either.
            observesHolidays: group === null ? attendance : v.observesHolidays,
          }))
        }
      />
      <Checkbox
        id="group-holidays"
        label="Observe holidays"
        hint={HINTS.holidays}
        checked={values.observesHolidays}
        onChange={(observesHolidays) => setValues((v) => ({ ...v, observesHolidays }))}
      />

      <Field
        id="group-until-date"
        label={GROUP_LABELS.untilDate}
        hint={HINTS.untilDate}
        error={errors.untilDate}
        warning={hiddenByTyped ?? ''}
      >
        <input
          id="group-until-date"
          ref={register('untilDate')}
          type="date"
          value={values.untilDate}
          onChange={(e) => set('untilDate', e.target.value)}
          className={inputClass}
          {...describedBy('group-until-date', {
            hint: HINTS.untilDate,
            error: errors.untilDate,
            warning: hiddenByTyped,
          })}
        />
      </Field>

      <SaveRow
        saving={saving && !archiving}
        disabled={busy || !online}
        offline={!online}
        cancelTo="groups"
      />

      {group !== null && (
        <section aria-label="Next semester" className={belowSaveRow}>
          <Link
            to="/groups/$groupId/next"
            params={{ groupId: group.id }}
            className={`${quietButton} ${neutralTone} block text-center`}
          >
            Start next semester…
          </Link>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Copies the group and its classes into a new one that begins on a day you pick.
          </p>
        </section>
      )}

      {archiveOn !== undefined && (
        <ArchiveSection
          what="group"
          day={archiveOn}
          hiddenWarning={hiddenByArchive}
          onArchive={() => void archive(archiveOn)}
          archiving={archiving}
          disabled={busy || !online}
          offline={!online}
        />
      )}

      {group !== null && (
        <DeleteSection
          what="group"
          name={group.name}
          hasHistory={hasHistory}
          onDelete={() => void remove()}
          deleting={deleteGroup.isPending}
          onArchive={archiveOn === undefined ? undefined : () => void archive(archiveOn)}
          disabled={busy || !online}
          offline={!online}
          today={today}
        />
      )}
    </form>
  );
}

function Checkbox({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div>
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-indigo-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          aria-describedby={`${id}-hint`}
        />
        <span className="font-medium">{label}</span>
      </label>
      <p id={`${id}-hint`} className="mt-1 pl-8 text-sm text-slate-500 dark:text-slate-400">
        {hint}
      </p>
    </div>
  );
}
