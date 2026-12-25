// The look of a list whose rows open a form: the groups, and the classes in one.
// The <Link> itself stays with each list, so its route stays type-checked.

export const rowsClass =
  'divide-y divide-slate-200 overflow-hidden rounded-xl ring-1 ring-slate-200 dark:divide-slate-800 dark:ring-slate-800';

export const rowLinkClass =
  'flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600 dark:hover:bg-slate-800';

/** What a row says: a colour dot, a title, and a line under it (none when it's empty). */
export function RowBody({
  color,
  title,
  summary,
  muted = false,
}: {
  /** A CSS colour (`groupColor`). */
  color: string;
  title: string;
  summary: string;
  muted?: boolean;
}) {
  return (
    <>
      <span
        aria-hidden="true"
        style={{ backgroundColor: color }}
        className={`size-4 shrink-0 rounded-full ${muted ? 'opacity-50' : ''}`}
      />
      <span className="min-w-0 flex-1">
        <span
          className={`block truncate font-medium ${muted ? 'text-slate-600 dark:text-slate-400' : ''}`}
        >
          {title}
        </span>
        {summary !== '' && (
          <span className="block text-sm text-slate-600 dark:text-slate-400">{summary}</span>
        )}
      </span>
      <span aria-hidden="true" className="text-slate-400">
        ›
      </span>
    </>
  );
}
