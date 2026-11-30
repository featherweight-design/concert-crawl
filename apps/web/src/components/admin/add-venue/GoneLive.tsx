'use client';

/**
 * Add a venue, after Go live (`05/gone-live`, `phone-addendum` gone-live). The
 * rail and footer are gone: the venue is live and the work is done. Under
 * decision 4 option A the first crawl is what puts shows on the site, so the
 * board's "N shows are on the site now" reads as that crawl.
 */

import type { CSSProperties } from 'react';
import Link from 'next/link';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import {
  AdminButton,
  adminButtonVariantStyle,
} from '@/components/admin/primitives';

const GONE = ADMIN_COPY.addVenue.gone;

const GUIDE_LINE = {
  published: GONE.guidePublished,
  draft: GONE.guideDraft,
  failed: GONE.guideFailed,
} as const;

// The 16px status mark: a check when the guide went live, a warning "!" when
// it stayed a draft, a danger "!" when publishing failed.
const MARK = {
  published: { color: 'var(--success)', glyph: '✓' },
  draft: { color: 'var(--warning)', glyph: '!' },
  failed: { color: 'var(--danger)', glyph: '!' },
} as const;

const linkStyle = (
  variant: 'gradient' | 'outline',
  phone: boolean,
): CSSProperties => ({
  ...adminButtonVariantStyle(variant),
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  height: phone ? 46 : 38,
  padding: '0 18px',
  borderRadius: 9,
  fontSize: phone ? 15 : 13.5,
  fontWeight: 600,
  fontFamily: "'Inter', sans-serif",
  textDecoration: 'none',
  whiteSpace: 'nowrap',
});

export const GoneLive = ({
  phone,
  id,
  name,
  slug,
  crawlQueued,
  guide,
  onAddAnother,
}: {
  phone: boolean;
  id: string;
  name: string;
  slug: string;
  crawlQueued: boolean | null;
  guide: 'published' | 'draft' | 'failed' | null;
  onAddAnother: () => void;
}) => (
  <div
    data-testid="add-venue-gone-live"
    style={{
      display: 'flex',
      flexDirection: 'column',
      gap: 14,
      maxWidth: 560,
      margin: phone ? '0' : '48px auto',
      padding: phone ? '24px 0' : 0,
    }}
  >
    <h1 style={{ margin: 0, fontSize: phone ? 22 : 26, fontWeight: 800 }}>
      {GONE.title(name)}
    </h1>
    <p style={{ margin: 0, fontSize: 14, color: 'var(--fg-muted)' }}>
      {crawlQueued === null
        ? GONE.crawlUnknown
        : crawlQueued
          ? GONE.crawlQueued
          : GONE.crawlNotQueued}
    </p>
    {guide !== null && (
      <p
        data-testid="add-venue-gone-guide"
        style={{
          margin: 0,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: phone ? 'flex-start' : 'center',
          gap: 8,
          fontSize: 13.5,
          lineHeight: 1.45,
          color: 'var(--fg)',
        }}
      >
        <span
          aria-hidden="true"
          data-testid="add-venue-gone-guide-mark"
          style={{
            width: 16,
            height: 16,
            marginTop: 2,
            flex: 'none',
            borderRadius: '50%',
            background: MARK[guide].color,
            color: 'var(--bg)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            font: '800 11px Inter, sans-serif',
            lineHeight: 1,
          }}
        >
          {MARK[guide].glyph}
        </span>
        <span>
          {GUIDE_LINE[guide]}
          {guide !== 'published' && (
            <>
              {' '}
              <Link
                href={`/admin/venues/${id}?tab=guide`}
                data-testid="add-venue-gone-guide-open"
                style={{
                  color: 'var(--accent)',
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  textDecoration: 'none',
                }}
              >
                {GONE.guideOpen}
              </Link>
            </>
          )}
        </span>
      </p>
    )}
    <div
      style={{
        display: 'flex',
        flexDirection: phone ? 'column' : 'row',
        gap: 8,
      }}
    >
      <Link
        href={`/admin/venues/${id}`}
        data-testid="add-venue-open-venue"
        style={linkStyle('gradient', phone)}
      >
        {GONE.open}
      </Link>
      <Link
        href={`/v/${slug}`}
        data-testid="add-venue-see-as-fan"
        style={linkStyle('outline', phone)}
      >
        {GONE.fan}
      </Link>
      <AdminButton
        variant="ghost"
        onClick={onAddAnother}
        data-testid="add-venue-add-another"
      >
        {GONE.another}
      </AdminButton>
    </div>
    <p style={{ margin: 0, fontSize: 13, color: 'var(--fg-muted)' }}>
      {GONE.waiting(guide)}
    </p>
  </div>
);
