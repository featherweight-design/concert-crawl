import type { AttendedShow } from '@/lib/passport/stats';

/**
 * The share image's stamp page (addendum 8, 03): how many nights draw, in what
 * grid, at what size, on the 1080 design. Oldest night first, so the page
 * reads like a booklet being filled in.
 */

/** The share card's own tilts, by slot, repeating every ten (Hugh, 2026-11-12). */
export const SHARE_TILTS = [-8, 6, 4, -5, 7, -4, -7, 5, 3, -6] as const;

export const shareTilt = (slot: number): number =>
  SHARE_TILTS[slot % SHARE_TILTS.length] ?? 0;

/** Past this many nights the page draws the newest few and a "+N" stamp. */
const FULL_PAGE_NIGHTS = 20;
/** The nights drawn on a full page, leaving the 20th slot to the "+N" stamp. */
const DRAWN_ON_FULL_PAGE = 19;

interface FillRow {
  /** The largest night count this row serves. */
  upTo: number;
  cols: number;
  stamp: number;
}

const FILL_ROWS: readonly FillRow[] = [
  { upTo: 1, cols: 1, stamp: 400 },
  { upTo: 2, cols: 2, stamp: 330 },
  { upTo: 4, cols: 2, stamp: 250 },
  { upTo: 6, cols: 3, stamp: 236 },
  { upTo: 9, cols: 3, stamp: 182 },
  { upTo: 12, cols: 4, stamp: 172 },
  { upTo: 16, cols: 4, stamp: 136 },
  { upTo: FULL_PAGE_NIGHTS, cols: 5, stamp: 132 },
];

/** The 21-and-over fill: the 17 to 20 grid and size. */
const OVERFLOW_FILL: FillRow = { upTo: Infinity, cols: 5, stamp: 132 };

export interface ShareStampPage {
  cols: number;
  /** The stamp's diameter on the 1080 design. */
  stamp: number;
  /** Rows of stamps, oldest first; each row is centred on its own. */
  rows: ShareStampSlot[][];
}

export type ShareStampSlot =
  | { kind: 'night'; show: AttendedShow; tilt: number }
  /** The dashed "+N MORE NIGHTS" stamp that closes a full page. */
  | { kind: 'more'; count: number };

/**
 * `shows` arrive newest first, as `toAttendedShows` leaves them. A page of up
 * to 20 draws them all; a longer history draws the newest 19, oldest first,
 * then the "+N" stamp, where N counts every night the page leaves out.
 */
export const shareStampPage = (
  shows: readonly AttendedShow[],
): ShareStampPage => {
  const total = shows.length;
  const fill = FILL_ROWS.find((row) => total <= row.upTo) ?? OVERFLOW_FILL;
  const overflows = total > FULL_PAGE_NIGHTS;
  const drawn = overflows ? shows.slice(0, DRAWN_ON_FULL_PAGE) : shows;

  const slots: ShareStampSlot[] = [...drawn].reverse().map((show, slot) => ({
    kind: 'night',
    show,
    tilt: shareTilt(slot),
  }));
  if (overflows) {
    slots.push({ kind: 'more', count: total - DRAWN_ON_FULL_PAGE });
  }

  const rows: ShareStampSlot[][] = [];
  for (let start = 0; start < slots.length; start += fill.cols) {
    rows.push(slots.slice(start, start + fill.cols));
  }
  return { cols: fill.cols, stamp: fill.stamp, rows };
};
