import { cn } from '@/lib/utils';
import type { EventSeries } from '@concert-crawl/types';
import { GenreDot } from './GenreDot';
import { RepeatMark } from './event-row/RepeatMark';
import { EVENT_ROW_COPY } from './event-row/definitions/copy';

interface GenreChipsProps {
  genres: string[] | null;
  className?: string;
  maxChips?: number;
  /**
   * The night's recurring series, drawn first and ahead of every genre, in the
   * genre chip's own look with the repeat mark where the dot sits. Informational
   * text, never a link: there is no series page to land on.
   */
  series?: EventSeries | null;
}

/**
 * Neutral genre chips (B+ rule 2): a surface fill, a muted label and a
 * hairline, with the genre's color only in the dot. A filled, colored chip
 * always means a status or a price, never a genre.
 */
export function GenreChips({
  genres,
  className,
  maxChips,
  series = null,
}: GenreChipsProps) {
  if ((!genres || genres.length === 0) && series === null) return null;

  const chips =
    maxChips != null
      ? (genres ?? []).slice(0, Math.max(1, maxChips))
      : (genres ?? []);
  const weekdayLabel =
    series?.weekday == null
      ? null
      : EVENT_ROW_COPY.meta.seriesWeekday(series.weekday);

  return (
    <div className={cn('flex flex-wrap gap-1', className)}>
      {series !== null && (
        <span
          data-testid="series-chip"
          className="inline-flex items-center rounded-[5px] border border-border bg-surface-2 text-fg-muted"
          style={{
            gap: 5,
            padding: '2px 7px 2px 6px',
            fontFamily: 'var(--font-mono)',
            fontSize: 9.5,
            fontWeight: 700,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            lineHeight: 1.5,
          }}
        >
          <RepeatMark />
          <span className="ph-no-capture sr-only">
            {EVENT_ROW_COPY.a11y.series(weekdayLabel)}
          </span>
          <span aria-hidden>
            {weekdayLabel === null
              ? EVENT_ROW_COPY.meta.series
              : EVENT_ROW_COPY.meta.seriesStage(weekdayLabel)}
          </span>
        </span>
      )}
      {chips.map((tag) => (
        <span
          key={tag}
          data-testid="genre-chip"
          className="inline-flex items-center rounded-[5px] border border-border bg-surface-2 text-fg-muted"
          style={{
            gap: 5,
            padding: '2px 7px 2px 6px',
            fontFamily: 'var(--font-mono)',
            fontSize: 9.5,
            fontWeight: 700,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            lineHeight: 1.5,
          }}
        >
          <GenreDot genre={tag} />
          <span>{tag}</span>
        </span>
      ))}
    </div>
  );
}
