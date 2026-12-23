'use client';

import { useId, useMemo, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { VenueTile } from '@/components/consumer/venue-glyph';
import { useVenuePicks } from '@/lib/queries/use-venue-picks';
import { fieldStyle } from './feedback-parts';

const COPY = CONSUMER_COPY.feedback.modal.missingShow.picker;

interface VenuePickerStepProps {
  isMobile: boolean;
  onPick: (venueId: string) => void;
  onBack: () => void;
  /** Leaves the step for Suggest a venue, the way out for an unlisted venue. */
  onSuggest: () => void;
}

/**
 * The venue step of Missing a show?: a search over the venues we check, as the
 * venue filter's list reads, with Suggest a venue as the way out for one we do
 * not. It replaces the sheet's body, so a pick returns to the form.
 */
export function VenuePickerStep({
  isMobile,
  onPick,
  onBack,
  onSuggest,
}: VenuePickerStepProps) {
  const [query, setQuery] = useState('');
  const { data, isError, isPending, refetch } = useVenuePicks(true);
  const searchId = useId();

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (data ?? [])
      .filter((venue) => venue.active)
      .filter(
        (venue) =>
          !needle ||
          venue.name.toLowerCase().includes(needle) ||
          venue.city.toLowerCase().includes(needle),
      );
  }, [data, query]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button
          type="button"
          onClick={onBack}
          aria-label={COPY.back}
          style={{
            all: 'unset',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 44,
            height: 44,
            color: 'var(--fg-muted)',
          }}
        >
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <h2
          style={{
            margin: 0,
            fontFamily: 'var(--font-ui)',
            fontWeight: 800,
            fontSize: 19,
            color: 'var(--fg)',
          }}
        >
          {COPY.title}
        </h2>
      </div>

      <input
        id={searchId}
        className="fb-textarea"
        type="search"
        autoFocus
        value={query}
        onChange={(ev) => setQuery(ev.target.value)}
        aria-label={COPY.searchLabel}
        placeholder={COPY.searchLabel}
        style={{
          ...fieldStyle(isMobile, false),
          height: 44,
          padding: '0 12px',
        }}
      />

      {isPending ? (
        <div aria-hidden="true" style={{ display: 'grid', gap: 10 }}>
          {[0, 1, 2, 3].map((row) => (
            <div
              key={row}
              style={{
                height: 52,
                borderRadius: 10,
                background: 'var(--surface-2)',
                opacity: 0.6,
              }}
            />
          ))}
        </div>
      ) : isError ? (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            fontFamily: 'var(--font-ui)',
            fontSize: 13.5,
            color: 'var(--fg-muted)',
          }}
        >
          <span>{COPY.loadError}</span>
          <button
            type="button"
            onClick={() => void refetch()}
            style={{
              all: 'unset',
              cursor: 'pointer',
              minHeight: 44,
              display: 'inline-flex',
              alignItems: 'center',
              color: 'var(--signal)',
              fontWeight: 700,
            }}
          >
            {COPY.retry}
          </button>
        </div>
      ) : rows.length === 0 ? (
        <p
          style={{
            margin: 0,
            fontFamily: 'var(--font-ui)',
            fontSize: 13.5,
            color: 'var(--fg-muted)',
          }}
        >
          {COPY.empty}
        </p>
      ) : (
        <ul
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            maxHeight: 'min(46vh, 360px)',
            overflowY: 'auto',
          }}
        >
          {rows.map((venue) => (
            <li
              key={venue.id}
              style={{ borderBottom: '1px solid var(--border)' }}
            >
              <button
                type="button"
                data-testid="venue-pick-row"
                onClick={() => onPick(venue.id)}
                style={{
                  all: 'unset',
                  cursor: 'pointer',
                  boxSizing: 'border-box',
                  width: '100%',
                  minHeight: 56,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: '6px 0',
                }}
              >
                <VenueTile
                  slug={venue.slug}
                  glyphSvg={venue.glyphSvg}
                  name={venue.name}
                  size={36}
                />
                <span style={{ display: 'grid', minWidth: 0 }}>
                  <span
                    style={{
                      fontFamily: 'var(--font-ui)',
                      fontWeight: 700,
                      fontSize: 15,
                      color: 'var(--fg)',
                    }}
                  >
                    {venue.name}
                  </span>
                  <span
                    style={{
                      fontFamily: 'var(--font-ui)',
                      fontSize: 13,
                      color: 'var(--fg-muted)',
                    }}
                  >
                    {venue.city}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <p
        style={{
          margin: 0,
          fontFamily: 'var(--font-ui)',
          fontSize: 13.5,
          color: 'var(--fg-muted)',
        }}
      >
        {COPY.suggestLead}
        <button
          type="button"
          onClick={onSuggest}
          style={{
            all: 'unset',
            cursor: 'pointer',
            color: 'var(--signal)',
            fontWeight: 700,
          }}
        >
          {COPY.suggestLink}
        </button>
        {COPY.suggestTail}
      </p>
    </div>
  );
}
