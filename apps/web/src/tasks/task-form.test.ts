import type { Project, Task } from '@tasks/core';
import { describe, expect, it } from 'vitest';
import {
  checkTaskForm,
  isEdited,
  projectChoices,
  taskChanges,
  taskProblemsFromErrors,
  taskValues,
} from './task-form.ts';

const task: Task = {
  id: 't1',
  ref: 1,
  projectId: 'p1',
  title: 'Pick a glaze',
  notes: 'Blue or green',
  dueDate: '2027-01-08',
  estimateMinutes: 90,
  checklist: [],
  status: 'open',
  closedAt: null,
};
const initial = taskValues(task);

describe('taskChanges', () => {
  it('sends nothing when nothing changed', () => {
    expect(taskChanges(initial, initial)).toEqual({});
    expect(isEdited(initial, initial)).toBe(false);
  });

  it('clears a field that was emptied', () => {
    const emptied = { title: initial.title, projectId: '', dueDate: '', estimate: '', notes: '' };
    expect(taskChanges(emptied, initial)).toEqual({
      projectId: null,
      dueDate: null,
      estimateMinutes: null,
      notes: null,
    });
    expect(isEdited(emptied, initial)).toBe(true);
  });

  it('sends only what changed', () => {
    expect(taskChanges({ ...initial, estimate: '2h' }, initial)).toEqual({ estimateMinutes: 120 });
  });
});

describe('checkTaskForm', () => {
  const problems = (values: Partial<typeof initial>, unfinished = false) =>
    checkTaskForm({ ...initial, ...values }, initial, unfinished).fields;

  it('has nothing to say about a good form', () => {
    expect(problems({ title: 'Buy clay', dueDate: '', estimate: ' 45 ' })).toEqual({});
  });

  it('never clears an estimate or a day it could not read', () => {
    expect(problems({ estimate: 'soon' })).toEqual({
      estimate: 'Estimate must look like 30m, 2h or 1h30m',
    });
    expect(problems({ dueDate: '' }, true)).toEqual({ dueDate: 'Due day must be a whole date' });
  });

  it('asks for a title', () => {
    expect(problems({ title: ' ' })).toEqual({ title: 'Title must not be empty' });
  });

  it("puts the server's answer on the field", () => {
    const errors = [{ path: 'projectId', message: 'must be one of your projects' }];
    expect(taskProblemsFromErrors(errors).fields).toEqual({
      projectId: 'Project must be one of your projects',
    });
  });
});

it('offers the active projects, and the one the task is in', () => {
  const project = (id: string, archivedAt: string | null): Project => ({
    id,
    name: id,
    colorToken: 'teal',
    archivedAt,
    taskCounts: { open: 0, done: 0 },
  });
  const all = [
    project('p1', '2026-10-01T00:00:00Z'),
    project('p2', null),
    project('p3', '2026-10-01T00:00:00Z'),
  ];
  expect(projectChoices(all, 'p1').map((p) => p.id)).toEqual(['p1', 'p2']);
  expect(projectChoices(all, '').map((p) => p.id)).toEqual(['p2']);
});
