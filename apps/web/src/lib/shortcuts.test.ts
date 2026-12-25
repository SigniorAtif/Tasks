import { describe, expect, it } from 'vitest';
import { isShortcut, takesText } from './shortcuts.ts';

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

describe('takesText', () => {
  it('is true where a letter would be typed', () => {
    expect(takesText({ tagName: 'INPUT', type: 'text' })).toBe(true);
    expect(takesText({ tagName: 'INPUT', type: 'date' })).toBe(true);
    expect(takesText({ tagName: 'TEXTAREA' })).toBe(true);
    expect(takesText({ tagName: 'SELECT' })).toBe(true);
    expect(takesText({ tagName: 'DIV', isContentEditable: true })).toBe(true);
  });

  it('is false on a box that was just ticked, and on a button', () => {
    expect(takesText({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
    expect(takesText({ tagName: 'BUTTON', type: 'button' })).toBe(false);
  });
});
