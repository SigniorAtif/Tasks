import { describe, expect, it } from 'vitest';
import { ApiError, NetworkError } from '../lib/api.ts';
import { projectContents, restoreProblem } from './trash.ts';

describe('restoreProblem', () => {
  it('says what to do about a name that is taken', () => {
    const error = new ApiError({
      status: 422,
      code: 'validation_failed',
      title: 'Invalid',
      detail: 'Some fields are missing or invalid.',
      errors: [{ path: 'name', message: 'is already used by another project' }],
    });
    expect(restoreProblem('Pottery', error)).toBe(
      'Another project is called “Pottery” now. Rename that one, then restore this.',
    );
  });

  it('says why, for anything else', () => {
    expect(restoreProblem('Pottery', new NetworkError())).toMatch(
      /^Couldn't restore “Pottery”. Couldn't reach/,
    );
  });
});

it('counts what a project brings back', () => {
  expect([0, 1, 2].map((taskCount) => projectContents({ taskCount }))).toEqual([
    'Project with no tasks',
    'Project with 1 task',
    'Project with 2 tasks',
  ]);
});
