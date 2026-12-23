'use client';

import type { CSSProperties } from 'react';
import { ExternalLink } from 'lucide-react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { VenueStatus } from '@/components/admin/primitives/VenueStatus';
import { venueTabHref } from '@/lib/admin/venue-tabs';
import { formatISODate } from '@/lib/time';
import { quietBarsOf, quietCauseText, type QuietBar } from '../needs-you-rules';
import type { PanelProps } from './panel-props';
import {
  AnswerButtons,
  ChipRow,
  LinkButton,
  Prose,
  Section,
} from './panel-parts';

const PANEL = ADMIN_COPY.needsYou.panel;
const COPY = PANEL.venue.quiet;

const AXIS: CSSProperties = {
  fontFamily: "'JetBrains Mono', monospace",
  fontSize: 9.5,
  fontWeight: 500,
  letterSpacing: '0.14em',
  textTransform: 'uppercase',
  color: 'var(--fg-subtle)',
};

/** The chart's box, and its tallest and shortest bars, as drawn. */
const CHART_HEIGHT = 68;
const TALLEST = 59;
const SHORTEST = 5;

const barHeight = (shows: number | null, most: number): number =>
  shows === null || most === 0
    ? SHORTEST
    : Math.max(SHORTEST, Math.round((shows / most) * TALLEST));

const barColor = ({ shows, low }: QuietBar): string => {
  if (shows === null) return 'var(--border)';
  return `color-mix(in srgb, var(--${low ? 'warning' : 'signal'}) 75%, transparent)`;
};

const RunBars = ({ bars }: { bars: QuietBar[] }) => {
  const most = Math.max(0, ...bars.map((bar) => bar.shows ?? 0));
  return (
    <Section label={PANEL.lastRuns}>
      <div
        data-testid="quiet-runs"
        style={{ display: 'flex', gap: 4, alignItems: 'flex-end' }}
      >
        {bars.map((bar, index) => (
          <div
            key={`${bar.day}-${index}`}
            role="img"
            aria-label={COPY.bar(bar.day, bar.shows, bar.low)}
            data-low={bar.low || undefined}
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              alignItems: 'flex-end',
              height: CHART_HEIGHT,
            }}
          >
            <div
              style={{
                width: '100%',
                height: barHeight(bar.shows, most),
                borderRadius: '3px 3px 0 0',
                background: barColor(bar),
              }}
            />
          </div>
        ))}
      </div>
      <div
        aria-hidden
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          gap: 8,
          marginTop: 6,
        }}
      >
        <span style={AXIS}>{bars[0]?.day}</span>
        <span style={AXIS}>{COPY.perRun}</span>
        <span style={AXIS}>{bars.length > 1 ? bars.at(-1)?.day : null}</span>
      </div>
    </Section>
  );
};

const monthName = (index: number): string =>
  formatISODate(
    `2026-${String(index + 1).padStart(2, '0')}-01T12:00:00Z`,
    'UTC',
    {
      month: 'long',
    },
  );

const Months = ({ months }: { months: number[] }) => (
  <Section label={COPY.byMonth}>
    <div data-testid="quiet-months" style={{ display: 'flex', gap: 3 }}>
      {months.map((shows, index) => (
        <div
          key={monthName(index)}
          role="img"
          aria-label={COPY.monthLabel(monthName(index), shows)}
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 5,
          }}
        >
          <div
            style={{
              width: '100%',
              height: 10,
              borderRadius: 3,
              background:
                shows > 0
                  ? 'color-mix(in srgb, var(--success) 60%, transparent)'
                  : 'var(--border)',
            }}
          />
          <span style={{ ...AXIS, letterSpacing: 0 }}>
            {COPY.months[index]}
          </span>
        </div>
      ))}
    </div>
  </Section>
);

/** Fewer shows than usual (`02/needs-you-desktop`, the open Fiddler's Green). */
export const VenueQuietPanel = ({ row, today, busy, onAnswer }: PanelProps) => {
  const { quiet } = row;
  const bars = quietBarsOf(row);
  const until = quiet?.offSeasonUntil ?? null;
  return (
    <>
      {row.venueLive !== null && (
        <ChipRow>
          <VenueStatus
            venue={{
              active: row.venueLive,
              crawlPausedAt: row.pausedAt,
              crawlPauseReason: row.pauseReason,
              blockedAt: row.blockedAt,
              consecutiveFailures: row.consecutiveFailures,
              robotsTxtAllowed: row.robotsTxtAllowed ?? true,
            }}
          />
        </ChipRow>
      )}
      {quiet && (
        <Section label={PANEL.likelyCause}>
          <Prose>{quietCauseText(quiet, today)}</Prose>
        </Section>
      )}
      {bars.length > 0 && <RunBars bars={bars} />}
      {quiet?.monthsLastYear && <Months months={quiet.monthsLastYear} />}
      <AnswerButtons
        row={row}
        busy={busy}
        note={
          until === null
            ? COPY.note
            : COPY.offSeasonNote(
                formatISODate(`${until}T12:00:00Z`, 'UTC', {
                  month: 'short',
                  day: 'numeric',
                }),
              )
        }
        extra={
          row.venueId ? (
            <LinkButton
              href={venueTabHref(row.venueId, 'source')}
              testId="check-source"
              icon={<ExternalLink size={14} aria-hidden />}
            >
              {PANEL.venue.checkSource}
            </LinkButton>
          ) : null
        }
        extraLast
        onAnswer={onAnswer}
      />
    </>
  );
};
