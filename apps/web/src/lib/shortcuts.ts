// Single-key shortcuts, like `]`. They must never get in the way of typing.

import { useEffect, useRef } from 'react';

/** The parts of a KeyboardEvent the check needs, so a test can make one. */
interface KeyPress {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  repeat: boolean;
  defaultPrevented: boolean;
  /** On some keyboards `]` is AltGr+9, which also sets `ctrlKey` and `altKey`. */
  getModifierState(key: 'AltGraph'): boolean;
}

/**
 * Whether this press means the shortcut: the key alone, once, and not while the user is
 * `typing` or a sheet is open (`covered`).
 */
export function isShortcut(
  press: KeyPress,
  key: string,
  { typing, covered }: { typing: boolean; covered: boolean },
): boolean {
  if (press.key !== key || press.repeat || press.defaultPrevented || typing || covered)
    return false;
  return !press.metaKey && (press.getModifierState('AltGraph') || !(press.ctrlKey || press.altKey));
}

const TYPING = 'input, textarea, select, [contenteditable]';

/** Runs `onPress` when the key is pressed anywhere on the screen. `null` switches it off. */
export function useShortcut(key: string, onPress: (() => void) | null): void {
  const latest = useRef(onPress);
  useEffect(() => {
    latest.current = onPress;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const { target } = event;
      const state = {
        typing: target instanceof Element && target.closest(TYPING) !== null,
        covered: document.querySelector('dialog[open]') !== null,
      };
      if (latest.current === null || !isShortcut(event, key, state)) return;
      event.preventDefault();
      latest.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [key]);
}
