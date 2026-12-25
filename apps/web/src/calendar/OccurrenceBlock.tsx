import type { IanaZone, Occurrence } from '@tasks/core';
import { cssVars } from './css-vars.ts';
import { blockDescription, ghostDescription, statusLabel, timeRangeLabel } from './model/format.ts';
import type { Positioned } from './model/layout.ts';
import { groupColor } from './model/palette.ts';
import type { GridGroup } from './TimeGrid.tsx';

/** Below this height a block puts its title and time on one line. */
const SHORT_BLOCK_PX = 40;

/** One line of text in a block (time-grid.css: 1rem line height), and its top and bottom padding. */
const LINE_PX = 16;
const PADDING_PX = 4;

/**
 * One occurrence's piece on one day, as a button: tap or press Enter to open
 * it. Where it sits and how it looks are data attributes and CSS variables
 * read by time-grid.css; this component only decides the words, and draws the
 * "waiting" mark while a change to it hasn't reached the server.
 */
export function OccurrenceBlock({
  block,
  zone,
  group,
  waiting,
  pxPerMin,
  onOpen,
}: {
  block: Positioned;
  zone: IanaZone;
  group: GridGroup | undefined;
  waiting: boolean;
  pxPerMin: number;
  onOpen: ((occurrence: Occurrence) => void) | undefined;
}) {
  const { occ } = block;
  const cancelled = occ.status === 'cancelled';
  const heightPx = drawnHeight(block, pxPerMin);
  const short = heightPx < SHORT_BLOCK_PX;
  const described = blockDescription(occ, zone, group?.name);
  const description = waiting ? `${described}, waiting to sync` : described;
  const status = statusLabel(occ);
  // The room and the note come last: each shows only if it fits whole, not half cut off.
  // With one line left they share it.
  const lines = Math.floor((heightPx - PADDING_PX) / LINE_PX) - (status === null ? 2 : 3);
  const showLocation = occ.location !== null && occ.location !== '' && lines >= 1;
  const showNote = occ.notePreview !== null && lines >= 1;
  const shareLine = showLocation && showNote && lines === 1;

  return (
    <button
      type="button"
      className="tg-block"
      data-layer={block.layer}
      data-status={occ.status}
      // A cancellation with no reason (a group without attendance) looks "not held".
      data-reason={cancelled ? (occ.cancelReason ?? 'not_held') : undefined}
      data-short={short || undefined}
      data-waiting={waiting || undefined}
      data-over-cancelled={block.overCancelled || undefined}
      data-cut-before={block.continuesBefore || undefined}
      data-cut-after={block.continuesAfter || undefined}
      style={placeOf(block, group)}
      // The visible words can be a short code ("DS"); the label says it all.
      aria-label={description}
      title={description}
      onClick={() => onOpen?.(occ)}
    >
      {/* Most important first: a block too short for everything cuts off the
          bottom lines, and the room matters least (it's in the label too). */}
      <span className="tg-title">{occ.title}</span>
      <span className="tg-meta">
        {timeRangeLabel(Date.parse(occ.start), Date.parse(occ.end), zone)}
      </span>
      {status !== null && <span className={cancelled ? 'tg-pill' : 'tg-tag'}>{status}</span>}
      {showLocation && !shareLine && <span className="tg-meta">{occ.location}</span>}
      {showNote && (
        <span className="tg-meta tg-note">
          {shareLine && `${occ.location} · `}
          {occ.notePreview}
        </span>
      )}
      {/* A dot: there's a note. The block's label reads it out. */}
      {occ.notePreview !== null && <span aria-hidden="true" className="tg-note-dot" />}
      {waiting && (
        <span className="tg-waiting">
          {/* A clock: still on its way. The block's label says it in words. */}
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
        </span>
      )}
    </button>
  );
}

/**
 * The mark a moved occurrence leaves at its old slot: a dashed outline with the title and
 * "Moved away", never the look of a class. Tap it to put the class back.
 */
export function GhostBlock({
  block,
  zone,
  group,
  pxPerMin,
  onOpen,
}: {
  block: Positioned;
  zone: IanaZone;
  group: GridGroup | undefined;
  pxPerMin: number;
  onOpen: ((occurrence: Occurrence) => void) | undefined;
}) {
  const { occ } = block;
  const description = ghostDescription(occ, zone);
  return (
    <button
      type="button"
      className="tg-block"
      data-layer={block.layer}
      data-ghost
      data-short={drawnHeight(block, pxPerMin) < SHORT_BLOCK_PX || undefined}
      data-cut-before={block.continuesBefore || undefined}
      data-cut-after={block.continuesAfter || undefined}
      style={placeOf(block, group)}
      aria-label={description}
      title={description}
      onClick={() => onOpen?.(occ)}
    >
      <span className="tg-meta">{occ.title}</span>
      <span className="tg-tag">Moved away</span>
    </button>
  );
}

/** A block's height, as time-grid.css computes it (less a 2 px gap below). */
const drawnHeight = (block: Positioned, pxPerMin: number) =>
  (block.endMin - block.startMin) * pxPerMin - 2;

/** Where a block sits and its colour, for time-grid.css. */
const placeOf = (block: Positioned, group: GridGroup | undefined) =>
  cssVars({
    '--start': block.startMin,
    '--len': block.endMin - block.startMin,
    '--col': block.col,
    '--cols': block.cols,
    '--span': block.span,
    '--c': groupColor(group?.colorToken ?? block.occ.colorToken),
  });
