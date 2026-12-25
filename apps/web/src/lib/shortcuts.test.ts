import { describe, expect, it } from 'vitest';
import { isShortcut } from './shortcuts.ts';

const press = (over: Partial<KeyboardEvent> = {}, altGraph = false) => ({
  key: ']',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  repeat: false,
  defaultPrevented: false,
  ...over,
  getModifierState: () => altGraph,
});
const free = { typing: false, covered: false };

describe('isShortcut', () => {
  it('is the key alone', () => {
    expect(isShortcut(press(), ']', free)).toBe(true);
    expect(isShortcut(press({ key: '[' }), ']', free)).toBe(false);
    for (const held of ['ctrlKey', 'metaKey', 'altKey', 'repeat', 'defaultPrevented']) {
      expect(isShortcut(press({ [held]: true }), ']', free)).toBe(false);
    }
  });

  it('works on a keyboard where the key needs AltGr', () => {
    expect(isShortcut(press({ ctrlKey: true, altKey: true }, true), ']', free)).toBe(true);
  });

  it('stays out of the way while typing and behind a sheet', () => {
    expect(isShortcut(press(), ']', { typing: true, covered: false })).toBe(false);
    expect(isShortcut(press(), ']', { typing: false, covered: true })).toBe(false);
  });
});
