import type { Task } from '@tasks/core';
import { describe, expect, it } from 'vitest';
import type { ChecklistChange } from './checklist.ts';
import { createChecklistSaver, hasUnsaved } from './checklist-saver.ts';

const items = [
  { id: 'a', text: 'Load it' },
  { id: 'b', text: 'Wait' },
];

/** A saver whose changes wait until the test answers them, oldest first. */
function setUp() {
  const sent: ChecklistChange[] = [];
  const waiting: { resolve: (task: Task) => void; reject: (error: Error) => void }[] = [];
  let ids = 0;
  const saver = createChecklistSaver({
    send: (change) =>
      new Promise((resolve, reject) => {
        sent.push(change);
        waiting.push({ resolve, reject });
      }),
    describe: (error) => (error as Error).message,
    newId: () => `new-${++ids}`,
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  return {
    saver,
    sent,
    accept: () => {
      waiting.shift()?.resolve({} as Task);
      return settle();
    },
    refuse: () => {
      waiting.shift()?.reject(new Error('No answer'));
      return settle();
    },
  };
}

describe('a changed text', () => {
  it('counts as unsaved until the server has it', async () => {
    const { saver, sent, accept } = setUp();
    saver.typeText('b', ' Wait a day ');
    expect(hasUnsaved(saver.get(), items)).toBe(true);
    saver.saveTexts(items);
    expect(sent).toEqual([{ type: 'edit', id: 'b', text: 'Wait a day' }]);
    expect(hasUnsaved(saver.get(), items)).toBe(true);
    await accept();
    expect(hasUnsaved(saver.get(), items)).toBe(false);
  });

  it('is still there after a failure, and settled says so', async () => {
    const { saver, sent, refuse, accept } = setUp();
    saver.typeText('b', 'Wait a day');
    saver.saveTexts(items);
    // Save, pressed right after: leaving the box already sent it, and it isn't sent twice.
    saver.saveAll(items);
    expect(sent).toHaveLength(1);
    const settled = saver.settled();
    await refuse();
    expect(await settled).toBe(false);
    expect(saver.get()).toMatchObject({ renamed: { b: 'Wait a day' }, error: 'No answer' });
    saver.saveAll(items);
    await accept();
    expect(saver.get()).toMatchObject({ renamed: {}, error: null });
  });

  it('keeps what was typed while it was on its way', async () => {
    const { saver, accept } = setUp();
    saver.typeText('b', 'Wait a day');
    saver.saveTexts(items);
    saver.typeText('b', 'Wait two days');
    await accept();
    expect(saver.get().renamed).toEqual({ b: 'Wait two days' });
  });

  it('goes back to the old one when it was emptied', () => {
    const { saver, sent } = setUp();
    saver.typeText('b', ' ');
    saver.saveTexts(items);
    expect(sent).toEqual([]);
    expect(saver.get().renamed).toEqual({});
  });

  it("doesn't hold up closing once its item is gone", () => {
    const { saver } = setUp();
    saver.typeText('gone', 'Something');
    expect(hasUnsaved(saver.get(), items)).toBe(false);
  });
});

describe('a new item', () => {
  it('empties the box at once, and is sent again with the same id', async () => {
    const { saver, sent, accept, refuse } = setUp();
    saver.typeNew('Open it');
    saver.saveAll(items);
    expect(saver.get().added).toBe('');
    saver.typeNew('Clean up');
    await refuse();
    expect(saver.get()).toMatchObject({
      added: 'Clean up',
      failed: [{ id: 'new-1', text: 'Open it' }],
    });

    saver.saveAll(items);
    expect(sent.slice(1)).toEqual([
      { type: 'add', id: 'new-1', text: 'Open it' },
      { type: 'add', id: 'new-2', text: 'Clean up' },
    ]);
    await accept();
    await accept();
    expect(hasUnsaved(saver.get(), items)).toBe(false);
  });

  it('can be discarded', async () => {
    const { saver, refuse } = setUp();
    saver.typeNew('Open it');
    saver.saveAll(items);
    await refuse();
    saver.discard('new-1');
    expect(hasUnsaved(saver.get(), items)).toBe(false);
  });
});

describe('several at once', () => {
  it("a success doesn't hide the failure before it", async () => {
    const { saver, accept, refuse } = setUp();
    saver.typeText('a', 'Load the kiln');
    saver.typeNew('Open it');
    saver.saveAll(items);
    const settled = saver.settled();
    await refuse();
    await accept();
    expect(await settled).toBe(false);
    expect(saver.get().error).toBe('No answer');
  });

  it('settled waits for a tick too', async () => {
    const { saver, accept } = setUp();
    saver.change({ type: 'edit', id: 'a', done: true });
    let done = false;
    const settled = saver.settled().then(() => {
      done = true;
    });
    expect(done).toBe(false);
    await accept();
    await settled;
    expect(done).toBe(true);
  });
});
