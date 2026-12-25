// The task sheet's data and rules, apart from how it's drawn (TaskSheet.tsx). Like the other
// forms, it keeps what was typed as plain strings, '' for an empty box.

import {
  formatEstimate,
  type Project,
  parseEstimate,
  type Task,
  type UpdateTask,
  updateTaskSchema,
} from '@tasks/core';
import type { FieldError } from '../lib/api.ts';
import {
  fieldSentence,
  firstProblem,
  type Problems,
  problemsFor,
  schemaErrors,
} from '../lib/form-problems.ts';

export interface TaskFormValues {
  title: string;
  /** `''` = Misc. */
  projectId: string;
  dueDate: string;
  /** As typed: `30m`, `1h30m`. */
  estimate: string;
  notes: string;
}

/** In screen order. */
const FIELD_ORDER = ['title', 'projectId', 'dueDate', 'estimate', 'notes'] as const;
export type TaskField = (typeof FIELD_ORDER)[number];

/** The labels on screen, also used to start error messages. */
export const TASK_LABELS: Record<TaskField, string> = {
  title: 'Title',
  projectId: 'Project',
  dueDate: 'Due day',
  estimate: 'Estimate',
  notes: 'Notes',
};

export const taskValues = (task: Task): TaskFormValues => ({
  title: task.title,
  projectId: task.projectId ?? '',
  dueDate: task.dueDate ?? '',
  estimate: task.estimateMinutes === null ? '' : formatEstimate(task.estimateMinutes),
  notes: task.notes ?? '',
});

/** Whether there's anything that closing the sheet would lose. */
export const isEdited = (values: TaskFormValues, initial: TaskFormValues): boolean =>
  FIELD_ORDER.some((field) => values[field] !== initial[field]);

/**
 * `PATCH /api/v1/tasks/:id`: only the fields that differ from what the sheet opened with, so
 * a change made on another device in the meantime isn't overwritten.
 */
export function taskChanges(values: TaskFormValues, initial: TaskFormValues): UpdateTask {
  const changes: UpdateTask = {};
  if (values.title !== initial.title) changes.title = values.title.trim();
  if (values.projectId !== initial.projectId) changes.projectId = values.projectId || null;
  if (values.dueDate !== initial.dueDate) changes.dueDate = values.dueDate || null;
  if (values.estimate !== initial.estimate)
    changes.estimateMinutes = parseEstimate(values.estimate);
  if (values.notes !== initial.notes) changes.notes = values.notes || null;
  return changes;
}

/** Turns `{ path, message }` pairs (the server's 422, or our own check) into `Problems`. */
export const taskProblemsFromErrors = (errors: readonly FieldError[]): Problems<TaskField> =>
  problemsFor(errors, {
    paths: {
      title: 'title',
      projectId: 'projectId',
      dueDate: 'dueDate',
      estimateMinutes: 'estimate',
      notes: 'notes',
    },
    sentence: (field, message) => fieldSentence(TASK_LABELS[field], message),
  });

/**
 * What's wrong with the changes, by the API's own schema. Two things it can't see: an estimate
 * that isn't one, and a day typed halfway (`dueDateUnfinished`), which the browser hands over
 * as empty. Both would otherwise clear the field without a word.
 */
export function checkTaskForm(
  values: TaskFormValues,
  initial: TaskFormValues,
  dueDateUnfinished: boolean,
): Problems<TaskField> {
  const errors = schemaErrors(updateTaskSchema, taskChanges(values, initial));
  if (dueDateUnfinished) errors.unshift({ path: 'dueDate', message: 'must be a whole date' });
  if (values.estimate.trim() !== '' && parseEstimate(values.estimate) === null) {
    errors.unshift({ path: 'estimateMinutes', message: 'must look like 30m, 2h or 1h30m' });
  }
  return taskProblemsFromErrors(errors);
}

/** The first field with a problem: the one to move the focus to. */
export const firstTaskProblem = (problems: Problems<TaskField>) =>
  firstProblem(problems, FIELD_ORDER);

/** The projects to choose from: the active ones, and the task's own if that's archived. */
export const projectChoices = (projects: readonly Project[], current: string): Project[] =>
  projects.filter((project) => project.archivedAt === null || project.id === current);
