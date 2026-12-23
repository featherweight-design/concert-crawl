'use client';

// The History stat hero (#70), from
// design_handoff_concert_history/history-screens.jsx:216-259, with the desktop
// "since <Month Year>" line from history-routes.jsx:500-520 folded in as a
// responsive detail rather than a second component.
//
// Tiles HIDE when their value is null — a Supporter whose rows carry no genre
// shouldn't see a "top genre — " tile. Nights/venues/artists are always
// numbers, so they always render.

import type { HistoryStats } from '@concert-crawl/types';
import { HISTORY_COPY } from './definitions/copy';
import {
  MY_SHOWS_GRADIENT,
  MY_SHOWS_HEADER_RULE_STYLE,
} from './definitions/constants';

const COPY = HISTORY_COPY.header;

// Of six columns: a phone draws thirds, and Top venue spans two of them
// (`concerts-stats-320`). When Top genre holds a word a third cannot fit below
// 414px ("alternative"), the two share that row in halves instead.
const LONG_GENRE_WORD = 8;

const hasLongWord = (value: string): boolean =>
  value.split(/[\s-]+/).some((word) => word.length >= LONG_GENRE_WORD);

const spanClassFor = (key: string, halves: boolean): string => {
  const half = halves ? 'max-[413px]:col-span-3' : '';
  if (key === 'topGenre') return `col-span-2 ${half}`;
  if (key === 'topVenue') return `col-span-4 lg:max-w-[300px] ${half}`;
  return 'col-span-2';
};

// dt precedes dd in the DOM because HTML requires that order inside a <dl>
// wrapper div; flex-col-reverse puts the big number back on top visually.
const StatTile = ({
  value,
  label,
  gradient,
  spanClass,
}: {
  value: string;
  label: string;
  gradient: boolean;
  spanClass: string;
}) => (
  <div
    className={`flex min-w-0 flex-col-reverse gap-0.5 ${spanClass}`}
    data-stat-gradient={gradient || undefined}
  >
    <dt
      className="truncate"
      style={{
        fontFamily: 'var(--font-mono)',
        fontSize: 10,
        fontWeight: 700,
        letterSpacing: '0.14em',
        textTransform: 'uppercase',
        color: 'var(--fg-subtle)',
      }}
    >
      {label}
    </dt>
    <dd
      // A long venue wraps onto a second line in its third on a phone, as the
      // boards draw "Mission Ballroom", rather than cutting to "Larim…".
      // The values are 22px on the phone and 30px from lg up
      // (`concerts-stats`).
      className="truncate text-[22px] max-lg:whitespace-normal lg:text-[30px]"
      style={{
        fontFamily: 'var(--font-ui)',
        fontWeight: 900,
        letterSpacing: '-0.025em',
        fontVariantNumeric: 'tabular-nums',
        lineHeight: 1,
        color: gradient ? 'transparent' : 'var(--fg)',
        margin: 0,
        ...(gradient && {
          backgroundImage: MY_SHOWS_GRADIENT,
          WebkitBackgroundClip: 'text',
          backgroundClip: 'text',
        }),
      }}
    >
      {value}
    </dd>
  </div>
);

interface Tile {
  key: string;
  value: string;
  label: string;
  /** B+ "My shows": only Top venue keeps a gradient. */
  gradient: boolean;
}

// Kept as a pure function so the null-hiding rule is testable independently of
// the render tree.
export const historyTilesFor = (stats: HistoryStats): Tile[] => {
  const tiles: Tile[] = [
    {
      key: 'nights',
      value: String(stats.nights),
      label:
        stats.nights === 1
          ? COPY.stats.nightsSingular
          : COPY.stats.nightsPlural,
      gradient: false,
    },
    {
      key: 'venues',
      value: String(stats.venues),
      label:
        stats.venues === 1
          ? COPY.stats.venuesSingular
          : COPY.stats.venuesPlural,
      gradient: false,
    },
    {
      key: 'artists',
      value: String(stats.artists),
      label:
        stats.artists === 1
          ? COPY.stats.artistsSingular
          : COPY.stats.artistsPlural,
      gradient: false,
    },
  ];

  if (stats.topGenre !== null) {
    tiles.push({
      key: 'topGenre',
      value: stats.topGenre,
      label: COPY.stats.topGenre,
      gradient: false,
    });
  }
  if (stats.topVenue !== null) {
    tiles.push({
      key: 'topVenue',
      value: stats.topVenue,
      label: COPY.stats.topVenue,
      gradient: true,
    });
  }
  return tiles;
};

// `first` is a YYYY-MM-DD event-local date; parsed at local midnight so the
// month never slides backwards a day.
const sinceLabelFor = (first: string | null): string | null => {
  if (first === null) return null;
  const parsed = new Date(`${first}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  return COPY.since(
    parsed.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
  );
};

export const HistoryHeader = ({ stats }: { stats: HistoryStats }) => {
  const tiles = historyTilesFor(stats);
  const since = sinceLabelFor(stats.first);
  const halves = stats.topGenre !== null && hasLongWord(stats.topGenre);

  return (
    <header
      data-testid="history-header"
      className="mb-5 border-b border-transparent pb-4 lg:mb-6 lg:pb-5"
      style={MY_SHOWS_HEADER_RULE_STYLE}
    >
      {/* The tier chip that used to sit opposite the eyebrow is gone — this
          page only renders for a plan that already unlocked it. */}
      <div className="mb-3">
        <p
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: 10,
            fontWeight: 700,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            color: 'var(--fg-subtle)',
            margin: 0,
          }}
        >
          {COPY.range}
        </p>
      </div>

      {/* A phone sets Nights, Venues and Artists in thirds, then Top genre and
          Top venue (spanning two) under them; desktop draws the five in one
          row. A missing stat gets no tile, so a missing pair drops row two
          (`concerts-stats-missing`). */}
      <dl className="m-0 grid grid-cols-6 items-start gap-x-4 gap-y-4 lg:flex lg:flex-wrap lg:items-center lg:gap-x-8">
        {tiles.map((tile) => (
          <StatTile
            key={tile.key}
            value={tile.value}
            label={tile.label}
            gradient={tile.gradient}
            spanClass={spanClassFor(tile.key, halves)}
          />
        ))}
      </dl>

      {since !== null && (
        <p
          className="mt-3"
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: 10.5,
            fontWeight: 500,
            letterSpacing: '0.04em',
            color: 'var(--fg-subtle)',
            margin: '12px 0 0',
          }}
        >
          {since}
        </p>
      )}
    </header>
  );
};
