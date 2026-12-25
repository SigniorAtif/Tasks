import { QueryClient } from '@tanstack/react-query';
import type { Project } from '@tasks/core';
import { describe, expect, it } from 'vitest';
import { projectsQuery } from '../lib/queries.ts';
import { putProject } from './project-changes.ts';
import {
  checkProjectForm,
  projectChanges,
  projectProblemsFromErrors,
  projectValues,
} from './project-form.ts';
import { progressLabel, projectSections } from './project-list.ts';

const pottery: Project = {
  id: 'p1',
  name: 'Pottery',
  colorToken: 'teal',
  archivedAt: null,
  taskCounts: { open: 3, done: 2 },
};

describe('the project form', () => {
  it('sends only what changed', () => {
    const initial = projectValues(pottery);
    expect(projectChanges(initial, initial)).toEqual({});
    expect(projectChanges({ ...initial, name: 'Clay' }, initial)).toEqual({ name: 'Clay' });
    expect(projectChanges({ ...initial, colorToken: 'red' }, initial)).toEqual({
      colorToken: 'red',
    });
  });

  it('asks for a name', () => {
    expect(checkProjectForm(projectValues(null)).fields.name).toBe('Name must not be empty');
    expect(checkProjectForm(projectValues(pottery)).fields).toEqual({});
  });

  it("puts the server's answer about a taken name on the name", () => {
    const errors = [{ path: 'name', message: 'is already used by another project' }];
    expect(projectProblemsFromErrors(errors).fields).toEqual({
      name: 'Name is already used by another project',
    });
  });
});

describe('a saved project', () => {
  it('is in the list at once, though no screen is showing the list', () => {
    const queryClient = new QueryClient();
    const names = () =>
      queryClient.getQueryData(projectsQuery.queryKey)?.projects.map((project) => project.name);
    queryClient.setQueryData(projectsQuery.queryKey, { projects: [pottery] });
    putProject(queryClient, { ...pottery, id: 'p2', name: 'Bike' });
    expect(names()).toEqual(['Pottery', 'Bike']);
    putProject(queryClient, { ...pottery, name: 'Clay' });
    expect(names()).toEqual(['Clay', 'Bike']);
  });
});

describe('the list of projects', () => {
  it('keeps the archived ones apart, both in the order they came', () => {
    const old = { ...pottery, id: 'p2', archivedAt: '2026-10-01T00:00:00Z' };
    const bike = { ...pottery, id: 'p3', name: 'Bike' };
    expect(projectSections([pottery, old, bike])).toEqual({
      active: [pottery, bike],
      archived: [old],
    });
  });

  it('says how far a project is', () => {
    expect(progressLabel(pottery)).toBe('2 of 5 done');
    expect(progressLabel(pottery, 1)).toBe('2 of 5 done · 1 not saved');
    expect(progressLabel({ ...pottery, taskCounts: { open: 0, done: 0 } })).toBe('No tasks yet');
  });
});
