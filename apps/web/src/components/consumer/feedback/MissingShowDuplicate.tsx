'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { EventDetailResponse } from '@concert-crawl/types';
import { Check } from 'lucide-react';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { EventRow, fromEventWithVenue } from '@/components/consumer/event-row';
import { publicApiClient } from '@/lib/api';

const COPY = CONSUMER_COPY.feedback.modal.missingShow.duplicate;

interface MissingShowDuplicateProps {
  eventId: string;
  venueName: string;
  /** "No, it's a different show": sends the report anyway, flagged. */
  onDifferent: () => void;
  /** Taking the show from here closes the sheet. */
  onOpen: () => void;
}

/**
 * Replaces Sent when the server finds a listed show at that venue that night
 * with a close artist match. Nothing is stored yet; the fan confirms it is the
 * same show or sends their note anyway.
 */
export function MissingShowDuplicate({
  eventId,
  venueName,
  onDifferent,
  onOpen,
}: MissingShowDuplicateProps) {
  const { data, isError } = useQuery({
    queryKey: ['missing-show-duplicate', eventId],
    queryFn: () =>
      publicApiClient.get<EventDetailResponse>(`/v1/events/${eventId}`),
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontFamily: 'var(--font-mono)',
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: '0.16em',
            textTransform: 'uppercase',
            color: 'var(--success)',
          }}
        >
          <Check size={14} aria-hidden="true" />
          {COPY.eyebrow}
        </div>
        <h2
          style={{
            margin: '8px 0 0',
            fontFamily: 'var(--font-ui)',
            fontWeight: 800,
            fontSize: 21,
            color: 'var(--fg)',
          }}
        >
          {COPY.heading}
        </h2>
        <p
          style={{
            margin: '10px 0 0',
            fontFamily: 'var(--font-ui)',
            fontSize: 14.5,
            color: 'var(--fg-muted)',
          }}
        >
          {COPY.question(venueName)}
        </p>
      </div>

      {data ? (
        <EventRow show={fromEventWithVenue(data)} surface="browse" />
      ) : isError ? (
        <p
          style={{
            margin: 0,
            fontFamily: 'var(--font-ui)',
            fontSize: 13.5,
            color: 'var(--fg-muted)',
          }}
        >
          {COPY.loadError}
        </p>
      ) : (
        <div
          aria-hidden="true"
          style={{
            height: 96,
            borderRadius: 14,
            background: 'var(--surface-2)',
            opacity: 0.6,
          }}
        />
      )}

      <Link
        href={`/events/${eventId}`}
        onClick={onOpen}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: 46,
          boxSizing: 'border-box',
          textDecoration: 'none',
          background: 'linear-gradient(135deg, var(--signal), var(--cta-end))',
          color: 'var(--fg-on-accent)',
          borderRadius: 9,
          fontFamily: 'var(--font-ui)',
          fontWeight: 700,
          fontSize: 15,
        }}
      >
        {COPY.open}
      </Link>

      <div style={{ textAlign: 'center' }}>
        <button
          type="button"
          onClick={onDifferent}
          style={{
            all: 'unset',
            cursor: 'pointer',
            minHeight: 44,
            display: 'inline-flex',
            alignItems: 'center',
            fontFamily: 'var(--font-ui)',
            fontWeight: 600,
            fontSize: 15,
            color: 'var(--fg-muted)',
            borderBottom: '1px dashed var(--border-strong)',
          }}
        >
          {COPY.different}
        </button>
        <div
          style={{
            marginTop: 6,
            fontFamily: 'var(--font-ui)',
            fontSize: 13,
            color: 'var(--fg-subtle)',
          }}
        >
          {COPY.differentNote}
        </div>
      </div>
    </div>
  );
}
