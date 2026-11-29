'use client';

import { useState } from 'react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import type { ReactNode } from 'react';

const copy = ADMIN_COPY.health.grid;

/**
 * `03/g6-venue-groups`: venues an admin took down sit last as one collapsed
 * dashed row with a count. They aren't crawled, so they are never failing.
 * Show lists them as plain names that open the venue's Runs tab.
 */
export const HiddenRow = ({
  count,
  children,
}: {
  count: number;
  children: ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  return (
    <div data-testid="venue-grid-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          width: '100%',
          padding: '10px 12px',
          textAlign: 'left',
          cursor: 'pointer',
          borderRadius: 10,
          border: '1px dashed var(--border-strong)',
          background: 'none',
          color: 'var(--fg-muted)',
          fontSize: 13,
        }}
      >
        <span
          style={{
            fontFamily: "'JetBrains Mono', monospace",
            fontSize: 9.5,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            color: 'var(--fg-subtle)',
          }}
        >
          {copy.hiddenLabel}
        </span>
        <span>
          {copy.hiddenSummary(count)} ·{' '}
          {open ? copy.hiddenHide : copy.hiddenShow}
        </span>
      </button>
      {open && (
        <div
          className="health-cells"
          data-group="hidden"
          style={{ marginTop: 6 }}
        >
          {children}
        </div>
      )}
    </div>
  );
};
