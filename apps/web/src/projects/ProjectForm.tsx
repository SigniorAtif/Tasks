import { useRouter } from '@tanstack/react-router';
import type { Project, UpdateProject } from '@tasks/core';
import { useRef, useState } from 'react';
import {
  belowSaveRow,
  ColorSwatches,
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
import { type BackTo, backTarget } from '../components/ScreenFrame.tsx';
import { useToast } from '../components/toast-context.ts';
import { ApiError, describeSaveError } from '../lib/api.ts';
import { hasProblems } from '../lib/form-problems.ts';
import { newId } from '../lib/mutations.ts';
import { useFormProblems } from '../lib/use-form-problems.ts';
import { useSyncStatus } from '../lib/use-sync-status.ts';
import { restoreProblem } from '../tasks/trash.ts';
import {
  useCreateProject,
  useDeleteProject,
  useRestoreProject,
  useUpdateProject,
} from './project-changes.ts';
import {
  checkProjectForm,
  firstProjectProblem,
  PROJECT_LABELS,
  type ProjectField,
  projectChanges,
  projectCreateBody,
  projectProblemsFromErrors,
  projectValues,
} from './project-form.ts';

/**
 * The form to make a project (`project` is `null`) or change one: name and colour, with
 * Archive or Bring back below the Save row.
 */
export function ProjectForm({ project }: { project: Project | null }) {
  const router = useRouter();
  const online = useSyncStatus().state !== 'offline';
  const [initial] = useState(() => projectValues(project));
  const [values, setValues] = useState(initial);
  const { problems, failure, banner, register, reset, clearProblem, showProblems, showFailure } =
    useFormProblems<ProjectField>(firstProjectProblem);
  // Kept across tries, so Save again can't make a second project (D-042).
  const pendingId = useRef<string | undefined>(undefined);
  const createProject = useCreateProject();
  const updateProject = useUpdateProject();
  const deleteProject = useDeleteProject();
  const restoreProject = useRestoreProject();
  const toast = useToast();
  const busy = createProject.isPending || updateProject.isPending || deleteProject.isPending;
  const errors = problems.fields;
  const archived = project !== null && project.archivedAt !== null;

  function set<K extends ProjectField>(key: K, value: (typeof values)[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    clearProblem(key);
  }

  /** Checks and saves the form, with `extra` if given, then goes to the project. */
  async function submit(extra: UpdateProject = {}) {
    if (busy || !online) return;
    reset();
    const found = checkProjectForm(values);
    if (hasProblems(found)) return showProblems(found);

    let id = project?.id;
    try {
      if (id === undefined) {
        pendingId.current ??= newId();
        id = pendingId.current;
        await createProject.mutateAsync(projectCreateBody(values, id));
      } else {
        const changes = { ...projectChanges(values, initial), ...extra };
        if (Object.keys(changes).length > 0) await updateProject.mutateAsync({ id, changes });
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === 'validation_failed' && error.errors.length) {
        return showProblems(projectProblemsFromErrors(error.errors));
      }
      if (error instanceof ApiError && error.code === 'conflict') pendingId.current = undefined;
      return showFailure(error);
    }
    // An archived one is out of the way: back to the ones that aren't.
    const next: BackTo = extra.archived ? 'tasks' : { projectId: id };
    await router.navigate({ ...backTarget(next), replace: true });
  }

  async function remove({ id, name }: Project) {
    if (busy || !online) return;
    reset();
    try {
      await deleteProject.mutateAsync(id);
    } catch (error) {
      return showFailure(error);
    }
    await router.navigate({ ...backTarget('tasks'), replace: true });
    deleteProject.forget(id);
    const undo = () =>
      restoreProject
        .mutateAsync(id)
        .catch((error: unknown) => toast({ text: restoreProblem(name, error) }));
    toast({
      text: `Deleted: ${name} and its tasks`,
      action: { label: 'Undo', onClick: () => void undo() },
    });
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      className="flex flex-col gap-5"
    >
      <FormBanner
        ref={banner}
        failure={
          failure === null
            ? null
            : describeSaveError(failure, "This project doesn't exist any more")
        }
        other={problems.other}
      />
      <Field id="project-name" label={PROJECT_LABELS.name} error={errors.name}>
        <input
          id="project-name"
          ref={register('name')}
          value={values.name}
          onChange={(e) => set('name', e.target.value)}
          autoComplete="off"
          className={inputClass}
          {...describedBy('project-name', { error: errors.name })}
        />
      </Field>
      <ColorSwatches
        id="project-color"
        label={PROJECT_LABELS.colorToken}
        value={values.colorToken}
        onChange={(colorToken) => set('colorToken', colorToken)}
        error={errors.colorToken}
        checkedRef={register('colorToken')}
      />
      <SaveRow
        saving={createProject.isPending || updateProject.isPending}
        disabled={busy || !online}
        offline={!online}
        cancelTo={project === null ? 'tasks' : { projectId: project.id }}
      />
      {project !== null && (
        <section
          aria-label={archived ? 'Bring back or delete' : 'Archive or delete'}
          className={belowSaveRow}
        >
          <button
            type="button"
            onClick={() => void submit({ archived: !archived })}
            disabled={busy || !online}
            aria-describedby={
              online ? 'project-archive-note' : `project-archive-note ${OFFLINE_NOTE_ID}`
            }
            className={`${quietButton} ${neutralTone} w-full`}
          >
            {archived ? 'Bring this project back' : 'Archive this project'}
          </button>
          <p id="project-archive-note" className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            {archived
              ? 'It goes back among your projects, with its tasks as they are.'
              : 'It moves out of sight with its tasks as they are. You can bring it back.'}
          </p>
          <button
            type="button"
            onClick={() => void remove(project)}
            disabled={busy || !online}
            aria-describedby={online ? undefined : OFFLINE_NOTE_ID}
            className={`${quietButton} ${dangerTone} mt-4 w-full`}
          >
            {deleteProject.isPending ? 'Deleting…' : 'Delete this project and its tasks'}
          </button>
        </section>
      )}
    </form>
  );
}
