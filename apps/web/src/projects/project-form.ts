// The project form's data and rules, apart from how it's drawn (ProjectForm.tsx).

import {
  type ColorToken,
  type CreateProject,
  DEFAULT_COLOR_TOKEN,
  type Project,
  type UpdateProject,
  updateProjectSchema,
} from '@tasks/core';
import type { FieldError } from '../lib/api.ts';
import {
  fieldSentence,
  firstProblem,
  type Problems,
  problemsFor,
  schemaErrors,
} from '../lib/form-problems.ts';

export interface ProjectFormValues {
  name: string;
  colorToken: ColorToken;
}

/** In screen order. */
const FIELD_ORDER = ['name', 'colorToken'] as const;
export type ProjectField = (typeof FIELD_ORDER)[number];

/** The labels on screen, also used to start error messages: "Name must not be empty". */
export const PROJECT_LABELS: Record<ProjectField, string> = { name: 'Name', colorToken: 'Colour' };

/** The form filled in from a project, or blank for a new one. */
export const projectValues = (project: Project | null): ProjectFormValues => ({
  name: project?.name ?? '',
  colorToken: project?.colorToken ?? DEFAULT_COLOR_TOKEN,
});

/** `POST /api/v1/projects`. */
export const projectCreateBody = (values: ProjectFormValues, id: string): CreateProject => ({
  id,
  ...values,
});

/** `PATCH /api/v1/projects/:id`: only what differs from what the form started with. */
export function projectChanges(
  values: ProjectFormValues,
  initial: ProjectFormValues,
): UpdateProject {
  const changes: UpdateProject = {};
  if (values.name !== initial.name) changes.name = values.name;
  if (values.colorToken !== initial.colorToken) changes.colorToken = values.colorToken;
  return changes;
}

/** Turns `{ path, message }` pairs (the server's 422, or our own check) into `Problems`. */
export const projectProblemsFromErrors = (errors: readonly FieldError[]): Problems<ProjectField> =>
  problemsFor(errors, {
    paths: { name: 'name', colorToken: 'colorToken' },
    sentence: (field, message) => fieldSentence(PROJECT_LABELS[field], message),
  });

/** Every field, checked by the API's own schema. */
export const checkProjectForm = (values: ProjectFormValues): Problems<ProjectField> =>
  projectProblemsFromErrors(schemaErrors(updateProjectSchema, values));

/** The first field with a problem: the one to move the focus to. */
export const firstProjectProblem = (problems: Problems<ProjectField>) =>
  firstProblem(problems, FIELD_ORDER);
