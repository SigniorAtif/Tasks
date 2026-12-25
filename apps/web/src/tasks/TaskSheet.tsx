import { useQuery } from '@tanstack/react-query';
import { MAX_TASK_TITLE, type Task, type TaskStatus, taskRef } from '@tasks/core';
import { useRef, useState } from 'react';
import {
  belowSaveRow,
  dangerTone,
  describedBy,
  Field,
  FormBanner,
  inputClass,
  neutralTone,
  OFFLINE_NOTE_ID,
  quietButton,
  SaveRow,
} from '../components/form-controls.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { ApiError, describeError, describeSaveError } from '../lib/api.ts';
import { hasProblems } from '../lib/form-problems.ts';
import { newId } from '../lib/mutations.ts';
import { projectsQuery, tasksQuery } from '../lib/queries.ts';
import { useFormProblems } from '../lib/use-form-problems.ts';
import { Checklist, hasDrafts, NO_DRAFTS } from './Checklist.tsx';
import type { ChecklistChange } from './checklist.ts';
import { useDeleteTask, useUpdateTask } from './task-changes.ts';
import {
  checkTaskForm,
  firstTaskProblem,
  isEdited,
  projectChoices,
  TASK_LABELS,
  type TaskField,
  taskChanges,
  taskProblemsFromErrors,
  taskValues,
} from './task-form.ts';

/**
 * One task in full. It stays open until the server has the changes, so what was typed is
 * still there if saving fails.
 */
export function TaskSheet({
  task,
  offline,
  onClose,
  onDropped,
  onDeleted,
}: {
  /** As it was when the sheet opened: a refetch must not change what's being typed. */
  task: Task;
  offline: boolean;
  onClose: () => void;
  /** It was dropped: offer Undo. */
  onDropped: (saved: Task) => void;
  /** It was deleted: offer Undo. */
  onDeleted: () => void;
}) {
  const [initial] = useState(() => taskValues(task));
  const [values, setValues] = useState(initial);
  /** The user tried to close the sheet with something unsaved in it. */
  const [leaving, setLeaving] = useState<{ halfDay: boolean } | null>(null);
  const projects = useQuery(projectsQuery);
  const dueDate = useRef<HTMLInputElement>(null);
  const { problems, failure, banner, register, reset, clearProblem, showProblems, showFailure } =
    useFormProblems<TaskField>(firstTaskProblem);
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const busy = updateTask.isPending || deleteTask.isPending;

  // The checklist saves as you go, so it's shown as it is now and not as it was at the start.
  const tasks = useQuery(tasksQuery);
  const { checklist } = tasks.data?.tasks.find(({ id }) => id === task.id) ?? task;
  const changeChecklist = useUpdateTask();
  const [drafts, setDrafts] = useState(NO_DRAFTS);
  const [checklistError, setChecklistError] = useState<string | null>(null);
  const [saving, setSaving] = useState(0);
  const disabled = busy || offline;
  const errors = problems.fields;
  const open = task.status === 'open';

  /** A day typed halfway: the input's value is empty, but there's something in it. */
  const dueDateUnfinished = () => dueDate.current?.validity.badInput ?? false;

  function set<K extends TaskField>(key: K, value: string) {
    setValues((v) => ({ ...v, [key]: value }));
    setLeaving(null);
    clearProblem(key);
  }

  /** Saves the form, with a new status if given. Answers with the saved task, or `null`. */
  async function save(status?: TaskStatus): Promise<Task | null> {
    if (disabled) return null;
    reset();
    const found = checkTaskForm(values, initial, dueDateUnfinished());
    if (hasProblems(found)) {
      showProblems(found);
      return null;
    }
    if (!(await saveDrafts({ withNew: true }))) return null;
    const changes = { ...taskChanges(values, initial), ...(status && { status }) };
    try {
      if (Object.keys(changes).length === 0) return task;
      return await updateTask.mutateAsync({ task, changes });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'validation_failed' && error.errors.length) {
        showProblems(taskProblemsFromErrors(error.errors));
      } else {
        showFailure(error);
      }
      return null;
    }
  }

  /** Saves one change to the checklist. `false` if that failed; the sheet then says why. */
  async function saveItem(change: ChecklistChange): Promise<boolean> {
    setSaving((n) => n + 1);
    try {
      await changeChecklist.mutateAsync({ task, changes: {}, checklist: change });
      setChecklistError(null);
      return true;
    } catch (error) {
      setChecklistError(`The checklist wasn't saved. ${describeError(error).message}`);
      return false;
    } finally {
      setSaving((n) => n - 1);
    }
  }

  /**
   * Saves what was typed in the checklist. What fails goes back in its box, unless something
   * else was typed there in the meantime.
   */
  async function saveDrafts({ withNew }: { withNew: boolean }): Promise<boolean> {
    if (offline) return !hasDrafts(drafts);
    const { added, renamed } = drafts;
    setDrafts((now) => (withNew ? NO_DRAFTS : { ...now, renamed: {} }));
    const saves = Object.entries(renamed).map(async ([id, typed]) => {
      const text = typed.trim();
      const item = checklist.find((candidate) => candidate.id === id);
      // Emptied or unchanged: it keeps its old text. Removing has its own button.
      if (item === undefined || text === '' || text === item.text) return true;
      const saved = await saveItem({ type: 'edit', id, text });
      if (!saved) setDrafts((now) => ({ ...now, renamed: { [id]: typed, ...now.renamed } }));
      return saved;
    });
    const text = added.trim();
    if (withNew && text !== '') {
      saves.push(
        saveItem({ type: 'add', id: newId(), text }).then((saved) => {
          if (!saved) setDrafts((now) => (now.added === '' ? { ...now, added } : now));
          return saved;
        }),
      );
    }
    return (await Promise.all(saves)).every(Boolean);
  }

  async function remove(close: () => void) {
    if (disabled) return;
    reset();
    try {
      await deleteTask.mutateAsync(task);
    } catch (error) {
      return showFailure(error);
    }
    close();
    onDeleted();
  }

  const unsaved = saving > 0 || hasDrafts(drafts) || isEdited(values, initial);

  return (
    <Sheet
      title={task.title}
      about={
        <p>
          {taskRef(task)}
          {task.status === 'done' && ' · Done'}
          {task.status === 'dropped' && ' · Dropped'}
        </p>
      }
      onClose={onClose}
      mayClose={() => {
        const halfDay = dueDateUnfinished();
        const lossless = !busy && !unsaved && !halfDay;
        setLeaving(lossless ? null : { halfDay });
        return lossless;
      }}
    >
      {(close) => (
        <form
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            if (await save()) close();
          }}
          className="flex flex-col gap-4"
        >
          <FormBanner
            ref={banner}
            failure={
              failure === null
                ? null
                : describeSaveError(failure, "This task doesn't exist any more")
            }
            other={problems.other}
          />
          <Field id="task-title" label={TASK_LABELS.title} error={errors.title}>
            <input
              id="task-title"
              ref={register('title')}
              value={values.title}
              onChange={(e) => set('title', e.target.value)}
              maxLength={MAX_TASK_TITLE}
              autoComplete="off"
              className={inputClass}
              {...describedBy('task-title', { error: errors.title })}
            />
          </Field>
          <Field id="task-project" label={TASK_LABELS.projectId} error={errors.projectId}>
            <select
              id="task-project"
              ref={register('projectId')}
              value={values.projectId}
              onChange={(e) => set('projectId', e.target.value)}
              className={inputClass}
              {...describedBy('task-project', { error: errors.projectId })}
            >
              <option value="">Misc</option>
              {projectChoices(projects.data?.projects ?? [], initial.projectId).map((project) => (
                <option key={project.id} value={project.id}>
                  {project.archivedAt === null ? project.name : `${project.name} (archived)`}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="task-due" label={TASK_LABELS.dueDate} error={errors.dueDate}>
              <input
                id="task-due"
                type="date"
                ref={(element) => {
                  dueDate.current = element;
                  register('dueDate')(element);
                }}
                value={values.dueDate}
                onChange={(e) => set('dueDate', e.target.value)}
                className={inputClass}
                {...describedBy('task-due', { error: errors.dueDate })}
              />
            </Field>
            <Field id="task-estimate" label={TASK_LABELS.estimate} error={errors.estimate}>
              <input
                id="task-estimate"
                ref={register('estimate')}
                value={values.estimate}
                onChange={(e) => set('estimate', e.target.value)}
                placeholder="1h30m"
                autoComplete="off"
                autoCapitalize="off"
                className={inputClass}
                {...describedBy('task-estimate', { error: errors.estimate })}
              />
            </Field>
          </div>
          <Field id="task-notes" label={TASK_LABELS.notes} error={errors.notes}>
            <textarea
              id="task-notes"
              ref={register('notes')}
              rows={3}
              value={values.notes}
              onChange={(e) => set('notes', e.target.value)}
              className={`${inputClass} field-sizing-content max-h-60`}
              {...describedBy('task-notes', { error: errors.notes })}
            />
          </Field>
          <Checklist
            items={checklist}
            drafts={drafts}
            onDrafts={(change) => {
              setDrafts(change);
              setLeaving(null);
            }}
            onChange={(change) => void saveItem(change)}
            onSaveDrafts={(what) => void saveDrafts(what)}
            error={checklistError}
            offline={offline}
          />
          <div role="status">
            {leaving !== null && !busy && (unsaved || leaving.halfDay) && (
              <p className="flex items-center justify-between gap-3 text-sm">
                {saving > 0 ? 'Still saving the checklist.' : "Your changes aren't saved."}
                <button
                  type="button"
                  onClick={close}
                  className={`${quietButton} ${neutralTone} shrink-0`}
                >
                  Discard them
                </button>
              </p>
            )}
          </div>
          <SaveRow saving={updateTask.isPending} disabled={disabled} offline={offline} />
          <div className={`${belowSaveRow} grid grid-cols-2 gap-3`}>
            <button
              type="button"
              onClick={async () => {
                const saved = await save(open ? 'dropped' : 'open');
                if (saved === null) return;
                close();
                if (open) onDropped(saved);
              }}
              disabled={disabled}
              aria-describedby={offline ? OFFLINE_NOTE_ID : undefined}
              className={`${quietButton} ${neutralTone}`}
            >
              {open ? 'Drop' : 'Reopen'}
            </button>
            <button
              type="button"
              onClick={() => void remove(close)}
              disabled={disabled}
              aria-describedby={offline ? OFFLINE_NOTE_ID : undefined}
              className={`${quietButton} ${dangerTone}`}
            >
              {deleteTask.isPending ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
