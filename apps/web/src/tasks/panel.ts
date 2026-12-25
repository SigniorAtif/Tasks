// The open tasks beside the week (TaskPanel.tsx draws them): which lists, and whether it's hidden.

import type { Profile, Project, Task } from '@tasks/core';
import { useState } from 'react';
import { projectSections } from '../projects/project-list.ts';
import { taskSections, tasksIn } from './task-list.ts';

export interface PanelList {
  /** `null` = Misc. */
  project: Project | null;
  tasks: Task[];
}

/**
 * Misc, then each active project that has something to show: an open task, or one closed today,
 * which stays struck through for the day as on the Tasks screen.
 */
export function panelLists(
  tasks: readonly Task[],
  projects: readonly Project[],
  profile: Profile,
  now: number,
): PanelList[] {
  const shownIn = (projectId: string | null) =>
    taskSections(tasksIn(tasks, projectId), profile, now).shown;
  return [
    { project: null, tasks: shownIn(null) },
    ...projectSections(projects)
      .active.map((project) => ({ project, tasks: shownIn(project.id) }))
      .filter((list) => list.tasks.length > 0),
  ];
}

const KEY = 'tasks-panel';
type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Shown unless it was hidden on this device. */
export function isPanelShown(store: () => Store): boolean {
  try {
    return store().getItem(KEY) !== 'hidden';
  } catch {
    // Storage switched off in the browser.
    return true;
  }
}

export function savePanelShown(store: () => Store, shown: boolean): void {
  try {
    store().setItem(KEY, shown ? 'shown' : 'hidden');
  } catch {
    // Then it lasts until the next reload.
  }
}

/** Whether the panel is shown, kept on this device, and the switch for it. */
export function usePanelShown(): [shown: boolean, toggle: () => void] {
  const store = () => localStorage;
  const [shown, setShown] = useState(() => isPanelShown(store));
  const toggle = () => {
    savePanelShown(store, !shown);
    setShown(!shown);
  };
  return [shown, toggle];
}
