import type { Profile, Project, Task } from '@tasks/core';
import { describe, expect, it } from 'vitest';
import { isPanelShown, panelLists, savePanelShown } from './panel.ts';

const NOW = Date.parse('2026-10-12T10:00:00Z');
const profile = { tzid: 'UTC', dayBoundary: '00:00' } as Profile;
const task = (title: string, projectId: string | null, closedAt: string | null = null): Task => ({
  id: title,
  ref: 1,
  projectId,
  title,
  notes: null,
  dueDate: null,
  estimateMinutes: null,
  checklist: [],
  status: closedAt === null ? 'open' : 'done',
  closedAt,
});
const project = (id: string, archivedAt: string | null = null): Project => ({
  id,
  name: id,
  colorToken: 'teal',
  archivedAt,
  taskCounts: { open: 0, done: 0 },
});

describe('panelLists', () => {
  it('has Misc first, then the active projects with something to show', () => {
    const lists = panelLists(
      [
        task('Fire the kiln', 'Pottery'),
        task('Buy a notebook', null),
        task('Oil the chain', 'Bike', '2026-10-12T09:00:00Z'),
        task('Old one', null, '2026-10-10T09:00:00Z'),
        task('Older one', 'Garden', '2026-10-10T09:00:00Z'),
        task('Put away', 'Skates'),
      ],
      [
        project('Pottery'),
        project('Bike'),
        project('Garden'),
        project('Skates', '2026-10-01T00:00:00Z'),
      ],
      profile,
      NOW,
    );
    expect(
      lists.map((list) => [list.project?.name ?? 'Misc', list.tasks.map((t) => t.title)]),
    ).toEqual([
      ['Misc', ['Buy a notebook']],
      ['Pottery', ['Fire the kiln']],
      ['Bike', ['Oil the chain']],
    ]);
  });

  it('keeps Misc when there is nothing at all', () => {
    expect(panelLists([], [], profile, NOW)).toEqual([{ project: null, tasks: [] }]);
  });
});

describe('whether the panel is shown', () => {
  it('is remembered', () => {
    const saved = new Map<string, string>();
    const store = () => ({
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => void saved.set(key, value),
    });
    expect(isPanelShown(store)).toBe(true);
    savePanelShown(store, false);
    expect(isPanelShown(store)).toBe(false);
    savePanelShown(store, true);
    expect(isPanelShown(store)).toBe(true);
  });

  it('copes with a browser that has storage switched off', () => {
    const store = () => {
      throw new Error('SecurityError');
    };
    expect(isPanelShown(store)).toBe(true);
    expect(() => savePanelShown(store, false)).not.toThrow();
  });
});
