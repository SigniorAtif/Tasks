import { Link } from '@tanstack/react-router';

export type Section = 'calendar' | 'tasks';

const SECTIONS = [
  {
    section: 'calendar',
    to: '/',
    label: 'Calendar',
    icon: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
  },
  {
    section: 'tasks',
    to: '/tasks',
    label: 'Tasks',
    icon: 'm3 7 2 2 4-4M3 17l2 2 4-4M13 6h8M13 12h8M13 18h8',
  },
] as const;

/**
 * The app's sections (D-079): tabs along the bottom on a phone, a rail on the left from
 * 1024 px. `current` can be a section whose own screen isn't open, such as Tasks on the
 * screen of one project.
 */
export function SectionTabs({ current }: { current: Section }) {
  return (
    <nav
      aria-label="Sections"
      className="flex shrink-0 border-t border-slate-200 lg:w-20 lg:flex-col lg:gap-1 lg:border-t-0 lg:border-r lg:p-2 dark:border-slate-800"
    >
      {SECTIONS.map(({ section, to, label, icon }) => (
        <Link
          key={section}
          to={to}
          aria-current={section === current ? 'page' : undefined}
          className="flex h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600 aria-[current=page]:text-indigo-700 lg:flex-none dark:text-slate-400 dark:hover:bg-slate-800 dark:aria-[current=page]:text-indigo-400"
        >
          <svg
            viewBox="0 0 24 24"
            className="size-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d={icon} />
          </svg>
          {label}
        </Link>
      ))}
    </nav>
  );
}
