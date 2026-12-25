import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { SyncBadge } from './SyncBadge.tsx';

/**
 * Where a screen's back link (and a form's Cancel, Save and Delete) goes. One group or project
 * is given by its id.
 */
export type BackTo =
  | 'calendar'
  | 'groups'
  | 'days-off'
  | 'tasks'
  | { groupId: string }
  | { projectId: string };

/** The screens a class can be opened from. */
export type ClassBackTo = Exclude<BackTo, 'tasks' | { projectId: string }>;

const LABELS = {
  calendar: { label: 'Calendar', long: 'Back to the calendar' },
  groups: { label: 'Groups', long: 'Back to Groups' },
  'days-off': { label: 'Days off', long: 'Back to Days off' },
  tasks: { label: 'Tasks', long: 'Back to Tasks' },
  group: { label: 'Group', long: 'Back to the group' },
  project: { label: 'Project', long: 'Back to the project' },
};

function labelsOf(back: BackTo) {
  if (typeof back === 'string') return LABELS[back];
  return 'groupId' in back ? LABELS.group : LABELS.project;
}

/** A `ClassBackTo` as a link's `?from=`: a group's id, `groups`, or nothing for the calendar. */
export function fromParam(back: ClassBackTo): string | undefined {
  if (back === 'calendar') return undefined;
  return typeof back === 'string' ? back : back.groupId;
}

/** What `fromParam` wrote, read back. */
export function backFrom(from: string | undefined): ClassBackTo {
  if (from === undefined) return 'calendar';
  return from === 'groups' || from === 'days-off' ? from : { groupId: from };
}

/** The target as the router's `navigate` and `Link` take it. */
export function backTarget(back: BackTo) {
  if (back === 'calendar') return { to: '/' } as const;
  if (back === 'groups') return { to: '/groups' } as const;
  if (back === 'days-off') return { to: '/days-off' } as const;
  if (back === 'tasks') return { to: '/tasks' } as const;
  if ('projectId' in back) {
    return { to: '/projects/$projectId', params: { projectId: back.projectId } } as const;
  }
  return { to: '/groups/$groupId', params: { groupId: back.groupId } } as const;
}

const backLinkClass =
  'inline-flex items-center gap-1 rounded-lg py-1 pr-2 text-sm font-medium text-indigo-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:text-indigo-400';

/**
 * The frame around the screens off the calendar (a class, the groups, a
 * group, a project's form): a way back, the sync badge, a title, and an optional action beside it.
 */
export function ScreenFrame({
  title,
  back,
  action,
  children,
}: {
  title: string;
  back: BackTo;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="flex flex-1 flex-col gap-5">
      <header className="flex flex-col gap-2">
        <div className="flex min-h-8 items-center justify-between gap-3">
          <Link {...backTarget(back)} className={backLinkClass}>
            <span aria-hidden="true">←</span> {labelsOf(back).label}
          </Link>
          <SyncBadge />
        </div>
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {action}
        </div>
      </header>
      {children}
    </main>
  );
}

/** A link to a row that isn't there: deleted, or a link from someone else. */
export function GoneScreen({ title, back }: { title: string; back: BackTo }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="text-slate-600 dark:text-slate-400">
        It may have been deleted, here or on another device.
      </p>
      <Link
        {...backTarget(back)}
        className="font-medium text-indigo-600 underline dark:text-indigo-400"
      >
        {labelsOf(back).long}
      </Link>
    </main>
  );
}
