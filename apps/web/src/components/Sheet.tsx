// A sheet over the calendar: a native <dialog> opened with showModal(), so the browser
// keeps focus inside it, Escape closes it, and what's behind can't be tapped. index.css
// makes it a bottom sheet on a phone and a dialog in the middle of the screen from 768 px.

import { type ReactNode, type RefObject, useEffect, useId, useRef } from 'react';

export function Sheet({
  title,
  about,
  onClose,
  mayClose = () => true,
  children,
}: {
  title: string;
  /** The small lines under the title. */
  about: ReactNode;
  /** The sheet closed: by its button, Escape, a tap outside it, or `close`. */
  onClose: () => void;
  /**
   * Asked when the user closes it by its button, Escape or a tap outside. `false` keeps it
   * open: a form with something unsaved in it says so instead. It may call `close` later.
   */
  mayClose?: (close: () => void) => boolean;
  /** The body. It gets `close`, which closes the sheet without asking `mayClose`. */
  children: (close: () => void) => ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const close = () => dialog.current?.close();
  const leave = () => {
    if (mayClose(close)) close();
  };
  useModal(dialog);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      // Escape is handled here because Chrome lets a second one through whatever `onCancel`
      // says. Other requests to close (Android's Back) still come as `cancel`.
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        leave();
      }}
      onCancel={(event) => {
        if (!mayClose(close)) event.preventDefault();
      }}
      // A tap on the dimmed backdrop lands on the <dialog> itself; its content covers the rest.
      onClick={(event) => {
        if (event.target === event.currentTarget) leave();
      }}
      className="occurrence-sheet bg-white text-slate-900 shadow-xl backdrop:bg-slate-950/40 dark:bg-slate-900 dark:text-slate-100"
    >
      <div className="flex flex-col gap-4 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <header className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-lg font-semibold">
              {title}
            </h2>
            <div className="text-sm text-slate-600 dark:text-slate-400">{about}</div>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={leave}
            className="-mt-1 -mr-1 grid size-9 shrink-0 place-items-center rounded-lg hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:hover:bg-slate-800"
          >
            <svg
              viewBox="0 0 24 24"
              className="size-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </header>
        {children(close)}
      </div>
    </dialog>
  );
}

function useModal(dialog: RefObject<HTMLDialogElement | null>) {
  useEffect(() => {
    const sheet = dialog.current;
    if (sheet === null) return;
    if (!sheet.open) sheet.showModal();
  }, [dialog]);
}
