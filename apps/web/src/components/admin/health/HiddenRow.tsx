'use client';

import { useId, useState } from 'react';
import { ChevronRight, ChevronUp } from 'lucide-react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import type { ReactNode } from 'react';

const copy = ADMIN_COPY.health.grid;

/**
 * `03/g6-venue-groups` and addendum 7, item 2: venues an admin took down sit
 * last, in one dashed box, with a count. They aren't crawled, so they are never
 * failing. The header is the toggle, at the right end whether open or shut; the
 * list opens in place and starts shut on every load. Under 720 the summary
 * drops to its own line.
 */
export const HiddenRow = ({
  count,
  children,
}: {
  count: number;
  children: ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const Chevron = open ? ChevronUp : ChevronRight;
  return (
    <div
      data-testid="venue-grid-hidden"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        padding: open ? '8px 10px 10px' : '8px 10px',
        borderRadius: 9,
        border: '1px dashed var(--border-strong)',
        color: 'var(--fg-muted)',
        fontSize: 12.5,
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
        className="health-hidden-head"
        style={{
          width: '100%',
          padding: 0,
          textAlign: 'left',
          cursor: 'pointer',
          border: 'none',
          background: 'none',
          color: 'inherit',
          font: 'inherit',
        }}
      >
        <span
          style={{
            fontFamily: "'JetBrains Mono', monospace",
            fontSize: 9.5,
            fontWeight: 600,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            color: 'var(--fg-subtle)',
          }}
        >
          {copy.hiddenLabel}
        </span>
        <span className="health-hidden-summary">
          {copy.hiddenSummary(count)}
        </span>
        <span
          className="health-hidden-toggle"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            fontWeight: 600,
          }}
        >
          {open ? copy.hiddenHide : copy.hiddenShow}
          <Chevron size={11} aria-hidden="true" />
        </span>
      </button>
      {open && (
        <>
          <div id={listId} className="health-cells" data-group="hidden">
            {children}
          </div>
          <p
            style={{
              margin: 0,
              fontSize: 11.5,
              lineHeight: 1.4,
              color: 'var(--fg-subtle)',
            }}
          >
            {copy.hiddenNote}
          </p>
        </>
      )}
    </div>
  );
};
