'use client';

import { useEffect, useRef } from 'react';
import { RefreshCw } from 'lucide-react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { AdminButton } from '@/components/admin/primitives';
import type { RunningCrawl } from './batch-data';
import { minutesLeft } from './batch-rules';

const COPY = ADMIN_COPY.crawlRuns;
const RUNNING = COPY.running;

/**
 * The Crawl all under way (`07/crawl-all-running`): what it is on, how far it
 * is, and Stop. Once stopped it says so until the venue it was on finishes.
 * The phone takes the same card; the line wraps.
 */
export const RunningCrawlBanner = ({
  crawl,
  usualMs,
  stopping,
  onStop,
}: {
  crawl: RunningCrawl;
  usualMs: number | null;
  /** The Stop is on its way. */
  stopping: boolean;
  onStop: () => void;
}) => {
  const stopped = crawl.skipped > 0;
  // Stop goes once it has worked, so the keyboard stays on the banner.
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    if (stopped && document.activeElement === document.body) {
      card.current?.focus({ preventScroll: true });
    }
  }, [stopped]);
  const left = minutesLeft(crawl, usualMs);
  const line = stopped
    ? RUNNING.lastVenue(crawl.venueName)
    : COPY.parts([
        ...(crawl.venueName === null ? [] : [RUNNING.now(crawl.venueName)]),
        ...(left === null ? [] : [RUNNING.left(left)]),
        RUNNING.leave,
      ]);
  return (
    <section
      ref={card}
      tabIndex={-1}
      aria-label={RUNNING.label}
      data-testid="running-crawl"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        outline: 'none',
        padding: '14px 18px',
        borderRadius: 14,
        border: '1px solid color-mix(in srgb, var(--signal) 35%, transparent)',
        background: 'color-mix(in srgb, var(--signal) 6%, transparent)',
      }}
    >
      <RefreshCw
        size={18}
        strokeWidth={1.8}
        color="var(--signal)"
        style={{ flex: 'none' }}
        aria-hidden
      />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--fg)' }}>
          {!stopped && RUNNING.title(crawl.done, crawl.total)}
          {/* Read out when Stop lands, not on every venue. */}
          <span role="status">
            {stopped && RUNNING.stoppingTitle(crawl.skipped)}
          </span>
        </div>
        <div
          role="progressbar"
          aria-label={RUNNING.progress}
          aria-valuemin={0}
          aria-valuemax={crawl.total}
          aria-valuenow={crawl.done}
          style={{
            height: 6,
            marginTop: 8,
            borderRadius: 3,
            background: 'var(--border)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: `${crawl.total === 0 ? 0 : (crawl.done / crawl.total) * 100}%`,
              height: '100%',
              background:
                'linear-gradient(90deg, var(--signal), var(--cta-end))',
            }}
          />
        </div>
        <div style={{ marginTop: 6, fontSize: 12, color: 'var(--fg-muted)' }}>
          {line}
        </div>
      </div>
      {crawl.waiting > 0 && (
        <AdminButton
          type="button"
          variant="outline"
          aria-label={RUNNING.stopLabel}
          disabled={stopping}
          onClick={onStop}
          style={{
            height: 30,
            padding: '0 12px',
            borderRadius: 9,
            fontSize: 12.5,
            fontWeight: 600,
            background: 'var(--surface-2)',
            color: 'var(--fg)',
          }}
        >
          {stopping ? RUNNING.stopping : RUNNING.stop}
        </AdminButton>
      )}
    </section>
  );
};
