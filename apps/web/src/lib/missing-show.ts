import {
  MAX_MISSING_SHOW_ARTIST_LENGTH,
  type MissingShowPayload,
} from '@concert-crawl/types';

/** The form's fields as the fan has them. The venue is an id from our list. */
export interface MissingShowFields {
  venueId: string | null;
  artist: string;
  /** `YYYY-MM-DD`, or empty until picked. */
  date: string;
  link: string;
}

export const EMPTY_MISSING_SHOW: MissingShowFields = {
  venueId: null,
  artist: '',
  date: '',
  link: '',
};

export type MissingShowErrors = Partial<
  Record<'venue' | 'artist' | 'date' | 'link', 'required' | 'past' | 'invalid'>
>;

export const MISSING_SHOW_LINK_MAX = 2048;

const MOUNTAIN = 'America/Denver';

/** Today's calendar day in Mountain Time, the zone shows are listed in. */
export const mountainToday = (now: Date = new Date()): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: MOUNTAIN,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const pick = (type: string): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${pick('year')}-${pick('month')}-${pick('day')}`;
};

/**
 * A link the fan typed. A bare host ("dice.fm/event/x") gets https:// since
 * that is how it is typed on a phone. Only http and https pass. The link is
 * stored, never fetched.
 */
export const normalizeLink = (raw: string): string | null => {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  if (withScheme.length > MISSING_SHOW_LINK_MAX) return null;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (!url.hostname.includes('.')) return null;
    return withScheme;
  } catch {
    return null;
  }
};

export const validateMissingShow = (
  fields: MissingShowFields,
  today: string = mountainToday(),
): MissingShowErrors => {
  const errors: MissingShowErrors = {};
  if (!fields.venueId) errors.venue = 'required';
  if (!fields.artist.trim()) errors.artist = 'required';
  if (!fields.date) errors.date = 'required';
  else if (fields.date < today) errors.date = 'past';
  if (fields.link.trim() && normalizeLink(fields.link) === null) {
    errors.link = 'invalid';
  }
  return errors;
};

/** The order focus moves in: the first invalid field on screen. */
export const FIRST_INVALID_ORDER = ['venue', 'artist', 'date', 'link'] as const;

/** Null while any field is invalid. */
export const buildMissingShowPayload = (
  fields: MissingShowFields,
): MissingShowPayload | null => {
  if (!fields.venueId) return null;
  const link = normalizeLink(fields.link);
  return {
    venueId: fields.venueId,
    artist: fields.artist.trim().slice(0, MAX_MISSING_SHOW_ARTIST_LENGTH),
    eventDate: fields.date,
    ...(link ? { link } : {}),
  };
};
