import type { ChecklistItem } from '@tasks/core';
import { describe, expect, it } from 'vitest';
import { ApiError, NetworkError } from '../lib/api.ts';
import { changedChecklist, checklistProblem, checklistProgress } from './checklist.ts';

const items: ChecklistItem[] = [
  { id: 'a', text: 'Load the kiln', done: true },
  { id: 'b', text: 'Set the cone', done: false },
];
const lines = (list: readonly ChecklistItem[]) =>
  list.map(({ text, done }) => `${done ? 'x' : '-'} ${text}`);

describe('changedChecklist', () => {
  it('adds at the end, not ticked', () => {
    const added = changedChecklist(items, { type: 'add', id: 'c', text: 'Wait' });
    expect(lines(added)).toEqual(['x Load the kiln', '- Set the cone', '- Wait']);
  });

  it('changes only what was given', () => {
    const ticked = changedChecklist(items, { type: 'edit', id: 'b', done: true });
    expect(lines(ticked)).toEqual(['x Load the kiln', 'x Set the cone']);
    const renamed = changedChecklist(items, { type: 'edit', id: 'a', text: 'Load it' });
    expect(lines(renamed)).toEqual(['x Load it', '- Set the cone']);
    const unticked = changedChecklist(items, { type: 'edit', id: 'a', done: false });
    expect(lines(unticked)).toEqual(['- Load the kiln', '- Set the cone']);
  });

  it('removes one', () => {
    expect(lines(changedChecklist(items, { type: 'remove', id: 'a' }))).toEqual(['- Set the cone']);
  });
});

it('says how many are ticked', () => {
  expect(checklistProgress([])).toBeNull();
  expect(checklistProgress(items)).toBe('1 of 2 ticked');
});

describe('checklistProblem', () => {
  it("gives the server's own reason when it refused", () => {
    const error = new ApiError({
      status: 422,
      code: 'validation_failed',
      title: 'Invalid',
      errors: [{ path: 'text', message: 'a checklist holds up to 100 items' }],
    });
    expect(checklistProblem(error)).toBe('Not saved: a checklist holds up to 100 items.');
  });

  it('says what else went wrong', () => {
    expect(checklistProblem(new NetworkError())).toMatch(/^Not saved: couldn't reach the server/);
  });
});
