'use client';

import { useId } from 'react';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { VenueTile } from '@/components/consumer/venue-glyph';
import {
  MISSING_SHOW_LINK_MAX,
  mountainToday,
  type MissingShowErrors,
  type MissingShowFields as Fields,
} from '@/lib/missing-show';
import { useVenuePicks } from '@/lib/queries/use-venue-picks';
import { MAX_MISSING_SHOW_ARTIST_LENGTH } from '@concert-crawl/types';
import { FieldError, fieldLabelStyle, fieldStyle } from './feedback-parts';

const COPY = CONSUMER_COPY.feedback.modal.missingShow;

export interface MissingShowRefs {
  venue: React.RefObject<HTMLButtonElement | null>;
  artist: React.RefObject<HTMLInputElement | null>;
  date: React.RefObject<HTMLInputElement | null>;
  link: React.RefObject<HTMLInputElement | null>;
}

interface MissingShowFieldsProps {
  isMobile: boolean;
  disabled: boolean;
  fields: Fields;
  errors: MissingShowErrors;
  /** The server's word on the date or venue, shown until the fan edits it. */
  onChange: (next: Partial<Fields>) => void;
  onPickVenue: () => void;
  refs: MissingShowRefs;
}

/**
 * Missing a show?'s four fields: the venue (picked on its own step), who is
 * playing, the date and an optional link. The link is stored for an admin and
 * never fetched.
 */
export function MissingShowFields({
  isMobile,
  disabled,
  fields,
  errors,
  onChange,
  onPickVenue,
  refs,
}: MissingShowFieldsProps) {
  const ids = useId();
  const { data } = useVenuePicks(fields.venueId !== null);
  const venue = data?.find((row) => row.id === fields.venueId) ?? null;
  const box = {
    ...fieldStyle(isMobile, disabled),
    height: 44,
    padding: '0 12px',
  };
  const boxFor = (invalid: boolean) => ({
    ...box,
    border: `1px solid ${invalid ? 'var(--danger)' : 'var(--border-strong)'}`,
  });

  const dateError = errors.date
    ? errors.date === 'past'
      ? COPY.errors.datePast
      : COPY.errors.date
    : null;

  return (
    <>
      <div>
        <div style={fieldLabelStyle}>{COPY.venueLabel}</div>
        <button
          ref={refs.venue}
          type="button"
          disabled={disabled}
          onClick={onPickVenue}
          aria-describedby={errors.venue ? `${ids}-venue-error` : undefined}
          style={{
            all: 'unset',
            cursor: disabled ? 'default' : 'pointer',
            boxSizing: 'border-box',
            width: '100%',
            minHeight: 56,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '6px 12px',
            borderRadius: 12,
            background: 'var(--surface-2)',
            border: `1px solid ${errors.venue ? 'var(--danger)' : 'var(--border-strong)'}`,
          }}
        >
          {venue ? (
            <>
              <VenueTile
                slug={venue.slug}
                glyphSvg={venue.glyphSvg}
                name={venue.name}
                size={34}
              />
              <span style={{ display: 'grid', minWidth: 0, flex: 1 }}>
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
              <span
                style={{
                  fontFamily: 'var(--font-ui)',
                  fontWeight: 700,
                  fontSize: 14,
                  color: 'var(--signal)',
                }}
              >
                {COPY.venueChange}
              </span>
            </>
          ) : (
            <span
              style={{
                fontFamily: 'var(--font-ui)',
                fontSize: isMobile ? 16 : 14,
                color: 'var(--fg-subtle)',
              }}
            >
              {COPY.venueChoose}
            </span>
          )}
        </button>
        {errors.venue && (
          <FieldError id={`${ids}-venue-error`}>{COPY.errors.venue}</FieldError>
        )}
      </div>

      <div>
        <label htmlFor={`${ids}-artist`} style={fieldLabelStyle}>
          {COPY.artistLabel}
        </label>
        <input
          ref={refs.artist}
          data-testid="missing-show-artist"
          id={`${ids}-artist`}
          className="fb-textarea"
          type="text"
          value={fields.artist}
          onChange={(ev) => onChange({ artist: ev.target.value })}
          disabled={disabled}
          maxLength={MAX_MISSING_SHOW_ARTIST_LENGTH}
          placeholder={COPY.artistPlaceholder}
          aria-invalid={errors.artist ? true : undefined}
          aria-describedby={errors.artist ? `${ids}-artist-error` : undefined}
          style={boxFor(!!errors.artist)}
        />
        {errors.artist && (
          <FieldError id={`${ids}-artist-error`}>
            {COPY.errors.artist}
          </FieldError>
        )}
      </div>

      <div>
        <label htmlFor={`${ids}-date`} style={fieldLabelStyle}>
          {COPY.dateLabel}
        </label>
        <input
          ref={refs.date}
          data-testid="missing-show-date"
          id={`${ids}-date`}
          className="fb-textarea"
          type="date"
          value={fields.date}
          min={mountainToday()}
          onChange={(ev) => onChange({ date: ev.target.value })}
          disabled={disabled}
          aria-invalid={dateError ? true : undefined}
          aria-describedby={dateError ? `${ids}-date-error` : undefined}
          style={boxFor(!!dateError)}
        />
        {dateError && (
          <FieldError id={`${ids}-date-error`}>{dateError}</FieldError>
        )}
      </div>

      <div>
        <label htmlFor={`${ids}-link`} style={fieldLabelStyle}>
          {COPY.linkLabel}
        </label>
        <input
          ref={refs.link}
          data-testid="missing-show-link"
          id={`${ids}-link`}
          className="fb-textarea"
          type="text"
          inputMode="url"
          autoComplete="off"
          value={fields.link}
          onChange={(ev) => onChange({ link: ev.target.value })}
          disabled={disabled}
          maxLength={MISSING_SHOW_LINK_MAX}
          placeholder={COPY.linkPlaceholder}
          aria-invalid={errors.link ? true : undefined}
          aria-describedby={
            errors.link ? `${ids}-link-error` : `${ids}-link-hint`
          }
          style={boxFor(!!errors.link)}
        />
        {errors.link ? (
          <FieldError id={`${ids}-link-error`}>{COPY.errors.link}</FieldError>
        ) : (
          <div
            id={`${ids}-link-hint`}
            style={{
              marginTop: 6,
              fontFamily: 'var(--font-ui)',
              fontSize: 12.5,
              color: 'var(--fg-subtle)',
            }}
          >
            {COPY.linkHint}
          </div>
        )}
      </div>
    </>
  );
}
