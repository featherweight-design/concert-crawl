/**
 * The Artists admin's calls (redesign 4c), from the browser with the Clerk
 * token. Every payload is checked with a type guard before it's used (the web
 * app carries no Zod), so a shape drift fails into Couldn't load rather than
 * drawing bad rows.
 */

import { adminFetch } from '@/lib/api';

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const BASE = '/v1/admin/artists';

export type MatchStatus =
  | 'unmatched'
  | 'matched'
  | 'ambiguous'
  | 'no_match'
  | 'not_an_artist'
  | 'series';

export type ArtistTab = 'to_check' | 'matched' | 'series' | 'not_an_artist';

/** To check's show-date chips: next 60 days, after that, or no show. */
export type ShowWindow = 'soon' | 'later' | 'none';

/** One Spotify artist the match job saw for the row. */
export interface ArtistCandidate {
  id: string;
  name: string;
  imageUrl: string | null;
  genres: string[] | null;
}

/** A search result: a candidate, and whether its name matches the row's. */
export interface SearchCandidate extends ArtistCandidate {
  isExactMatch: boolean;
}

/**
 * A recurring night's upcoming run at one venue: what a Series row shows, and
 * what a To check row's "Looks like a series" suggestion is built from. The
 * API sends it for a Series row and for a suggestion, never for anything else.
 */
export interface ArtistSeries {
  venueName: string;
  /** ISO weekday (1 Monday to 7 Sunday) every night shares, else null. */
  weekday: number | null;
  nights: number;
  /** The next night, a calendar date in Denver. */
  nextDate: string;
}

export interface AdminArtistRow {
  id: string;
  name: string;
  spotifyArtistId: string | null;
  matchStatus: MatchStatus;
  photoUrl: string | null;
  autoMatchedAt: string | null;
  /** When a person set the name, so the name repair leaves it; else null. */
  nameLockedAt: string | null;
  openReportCount: number;
  /**
   * The open reports among `openReportCount` that say the photo is wrong.
   * Null means unknown (an API older than the field), so the UI falls back to
   * the phone wording and the total count rather than claiming zero.
   */
  wrongPhotoReportCount: number | null;
  upcomingCount: number;
  watchingCount: number;
  nextShow: { date: string; venueName: string | null } | null;
  /** Null unless a Series row or a suggestion; absent from an older API. */
  series: ArtistSeries | null;
  /** To check only; the API sends null on the other tabs and on a search. */
  candidates: ArtistCandidate[] | null;
}

export interface ArtistCounts {
  to_check: number;
  to_check_soon: number;
  to_check_later: number;
  to_check_none: number;
  matched: number;
  series: number;
  not_an_artist: number;
}

const MATCH_STATUSES: readonly string[] = [
  'unmatched',
  'matched',
  'ambiguous',
  'no_match',
  'not_an_artist',
  'series',
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
const isText = (value: unknown): value is string => typeof value === 'string';
const isTextOrNull = (value: unknown): value is string | null =>
  value === null || typeof value === 'string';
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const isNonNegativeInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;
const isMatchStatus = (value: unknown): value is MatchStatus =>
  isText(value) && MATCH_STATUSES.includes(value);

const isCandidate = (value: unknown): value is ArtistCandidate =>
  isRecord(value) &&
  isText(value['id']) &&
  isText(value['name']) &&
  isTextOrNull(value['imageUrl']) &&
  (value['genres'] === null ||
    (Array.isArray(value['genres']) && value['genres'].every(isText)));

const isNextShow = (value: unknown): value is AdminArtistRow['nextShow'] =>
  value === null ||
  (isRecord(value) &&
    isText(value['date']) &&
    isTextOrNull(value['venueName']));

const isSeries = (value: unknown): value is ArtistSeries =>
  isRecord(value) &&
  isText(value['venueName']) &&
  (value['weekday'] === null || isNonNegativeInteger(value['weekday'])) &&
  isNonNegativeInteger(value['nights']) &&
  isText(value['nextDate']);

const isCandidateList = (value: unknown): value is ArtistCandidate[] =>
  Array.isArray(value) && value.every(isCandidate);

/**
 * One list row, checked on its own: a malformed row is dropped and a
 * malformed candidate snapshot is blanked, so one bad row never fails the
 * page.
 */
export const parseArtistRow = (value: unknown): AdminArtistRow | null => {
  if (
    !isRecord(value) ||
    !isText(value['id']) ||
    !isText(value['name']) ||
    !isTextOrNull(value['spotifyArtistId']) ||
    !isMatchStatus(value['matchStatus']) ||
    !isTextOrNull(value['photoUrl']) ||
    !isTextOrNull(value['autoMatchedAt']) ||
    !isCount(value['openReportCount']) ||
    // Absent is allowed (read as null, unknown): web can deploy before the API
    // that adds it, and a missing count must not empty the list. Present, it
    // must be a count.
    (value['wrongPhotoReportCount'] !== undefined &&
      !isNonNegativeInteger(value['wrongPhotoReportCount'])) ||
    !isCount(value['upcomingCount']) ||
    !isCount(value['watchingCount']) ||
    !isNextShow(value['nextShow'])
  ) {
    return null;
  }
  const candidates = value['candidates'];
  return {
    id: value['id'],
    name: value['name'],
    spotifyArtistId: value['spotifyArtistId'],
    matchStatus: value['matchStatus'],
    photoUrl: value['photoUrl'],
    autoMatchedAt: value['autoMatchedAt'],
    // Absent is allowed: web can deploy before the API that adds it.
    nameLockedAt: isText(value['nameLockedAt']) ? value['nameLockedAt'] : null,
    openReportCount: value['openReportCount'],
    wrongPhotoReportCount: isNonNegativeInteger(value['wrongPhotoReportCount'])
      ? value['wrongPhotoReportCount']
      : null,
    upcomingCount: value['upcomingCount'],
    watchingCount: value['watchingCount'],
    nextShow: value['nextShow'],
    // Absent is allowed: web can deploy before the API that adds it.
    series: isSeries(value['series']) ? value['series'] : null,
    candidates: isCandidateList(candidates) ? candidates : null,
  };
};

/** The display name and its lock, as the server holds them after a save. */
export type SavedName = Pick<AdminArtistRow, 'name' | 'nameLockedAt'>;

const savedName = (body: Record<string, unknown>): SavedName => {
  const data = body['data'];
  if (
    !isRecord(data) ||
    !isText(data['name']) ||
    !isTextOrNull(data['nameLockedAt'])
  ) {
    throw new ShapeError('name');
  }
  return { name: data['name'], nameLockedAt: data['nameLockedAt'] };
};

/** Why a fan reported the match (the report form's four answers). */
export type ReportReason =
  'different_artist' | 'wrong_photo' | 'not_an_artist' | 'other';

const REPORT_REASONS: readonly string[] = [
  'different_artist',
  'wrong_photo',
  'not_an_artist',
  'other',
];

/** One open wrong-artist report: the evidence Looks right would dismiss. */
export interface ArtistReport {
  id: string;
  reason: ReportReason;
  note: string | null;
  suggestedSpotifyArtistId: string | null;
  createdAt: string;
}

const isReport = (value: unknown): value is ArtistReport =>
  isRecord(value) &&
  isText(value['id']) &&
  isText(value['reason']) &&
  REPORT_REASONS.includes(value['reason']) &&
  isTextOrNull(value['note']) &&
  isTextOrNull(value['suggestedSpotifyArtistId']) &&
  isText(value['createdAt']);

const COUNT_KEYS: ReadonlyArray<Exclude<keyof ArtistCounts, 'series'>> = [
  'to_check',
  'to_check_soon',
  'to_check_later',
  'to_check_none',
  'matched',
  'not_an_artist',
];

/** `series` is read apart: a web deploy may reach an API that predates it. */
const isArtistCounts = (
  value: unknown,
): value is Omit<ArtistCounts, 'series'> =>
  isRecord(value) && COUNT_KEYS.every((key) => isCount(value[key]));

/** A payload that isn't the route's documented shape. Never shown as text. */
class ShapeError extends Error {}

/** The row changed under the page (a 409): reload, don't retry. */
export class StaleRowError extends Error {
  constructor(
    /**
     * Which guard refused the write: the row's status moved off the one the
     * page loaded (`expectedStatus`), or the automatic pick moved
     * (`confirmAutoMatch`), or the name did (`expectedName`). All reload; the reason is for the log.
     */
    readonly reason: 'status' | 'auto_match' | 'name' | 'unknown',
  ) {
    super(`stale row (${reason})`);
  }
}

/** The PATCH routes' 409 messages (`artist-match-update.ts`, `/:id/name`). */
// A Map, not an object literal: an error string such as "toString" must not
// find an inherited property.
const STALE_REASONS = new Map<string, StaleRowError['reason']>([
  ['The artist has changed since it was loaded', 'status'],
  ['The auto-match has changed since it was loaded', 'auto_match'],
  ['The name has changed since it was loaded', 'name'],
]);

/** Which guard a 409 body names; anything else is `unknown`. */
export const staleReason = (body: unknown): StaleRowError['reason'] => {
  const error = isRecord(body) ? body['error'] : null;
  return (isText(error) ? STALE_REASONS.get(error) : undefined) ?? 'unknown';
};

export type GetToken = () => Promise<string | null>;

const request = async (
  getToken: GetToken,
  path: string,
  init?: { method: 'PATCH'; body: unknown },
): Promise<Record<string, unknown>> => {
  const token = await getToken();
  if (!token) throw new ShapeError('no token');
  const auth = { Authorization: `Bearer ${token}` };
  const res = await adminFetch(
    `${API_BASE}${path}`,
    init
      ? {
          method: init.method,
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify(init.body),
        }
      : { headers: auth },
  );
  if (res.status === 409) {
    const conflict: unknown = await res.json().catch(() => null);
    throw new StaleRowError(staleReason(conflict));
  }
  const body: unknown = await res.json().catch((err: unknown) => {
    console.error('[admin artists] unreadable response', path, err);
    return null;
  });
  if (!res.ok || !isRecord(body) || body['success'] !== true) {
    throw new ShapeError(`status ${res.status}`);
  }
  return body;
};

export const PAGE_SIZE = 100;

/** The PATCH bodies the To check row sends (see the route's comments). */
export type ArtistWrite =
  /** Use a candidate; its photo saves a match-job cycle. */
  | { kind: 'use'; spotifyArtistId: string; photoUrl: string | null }
  /** Keep the automatic pick, if the server still holds it. */
  | { kind: 'confirm'; spotifyArtistId: string }
  /** Re-save the current match: closes its reports as dismissed. */
  | { kind: 'keep'; spotifyArtistId: string }
  | { kind: 'not_an_artist' }
  /** A recurring night: no artist page, its shows stay listed. */
  | { kind: 'series' }
  /** Back to To check; the same write un-hides its page. */
  | { kind: 'its_an_artist' };

const writeBody = (write: ArtistWrite) => {
  switch (write.kind) {
    case 'use':
      return {
        spotifyArtistId: write.spotifyArtistId,
        photoUrl: write.photoUrl,
      };
    case 'confirm':
      return { spotifyArtistId: write.spotifyArtistId, confirmAutoMatch: true };
    case 'keep':
      return { spotifyArtistId: write.spotifyArtistId };
    case 'not_an_artist':
      return { spotifyArtistId: null, matchStatus: 'not_an_artist' };
    case 'series':
      return { spotifyArtistId: null, matchStatus: 'series' };
    case 'its_an_artist':
      return { spotifyArtistId: null, matchStatus: 'unmatched' };
  }
};

export const artistsApi = (getToken: GetToken) => ({
  list: async (params: {
    tab: ArtistTab;
    window?: ShowWindow;
    search: string;
    offset: number;
  }): Promise<{
    rows: AdminArtistRow[];
    total: number;
    /** How many rows the page returned, malformed ones included. */
    raw: number;
  }> => {
    const query = new URLSearchParams({
      limit: String(PAGE_SIZE),
      offset: String(params.offset),
      // Past-only artists count too: "No show" lists nothing otherwise, and
      // the tab counts read the same way.
      upcoming: 'false',
      // The server ignores status and window on a search.
      ...(params.search === ''
        ? {
            status: params.tab,
            ...(params.window ? { window: params.window } : {}),
          }
        : { search: params.search }),
    });
    const body = await request(getToken, `${BASE}?${query.toString()}`);
    const data = body['data'];
    const total = body['total'];
    if (!Array.isArray(data) || !isCount(total))
      throw new ShapeError('artists');
    const rows = data
      .map(parseArtistRow)
      .filter((row): row is AdminArtistRow => row !== null);
    if (rows.length < data.length) {
      console.error(
        '[admin artists] dropped malformed rows',
        data.length - rows.length,
      );
    }
    return { rows, total, raw: data.length };
  },
  /** The open reports on one artist, oldest first. */
  reports: async (id: string): Promise<ArtistReport[]> => {
    const body = await request(
      getToken,
      `${BASE}/${encodeURIComponent(id)}/reports`,
    );
    const data = body['data'];
    const reports = isRecord(data) ? data['reports'] : null;
    if (!Array.isArray(reports)) throw new ShapeError('reports');
    return reports.filter(isReport);
  },
  /**
   * The Spotify artists for one row. With no query it reads the match job's
   * saved snapshot (cache-first on the server); a query searches Spotify
   * live, which spends quota, so the panel sends one only on submit.
   */
  candidates: async (
    id: string,
    query?: string,
  ): Promise<SearchCandidate[]> => {
    const params = query ? `?${new URLSearchParams({ query }).toString()}` : '';
    const body = await request(
      getToken,
      `${BASE}/${encodeURIComponent(id)}/candidates${params}`,
    );
    const data = body['data'];
    if (!Array.isArray(data)) throw new ShapeError('candidates');
    return data.flatMap((value: unknown) =>
      isCandidate(value) && isRecord(value)
        ? [
            {
              id: value.id,
              name: value.name,
              imageUrl: value.imageUrl,
              genres: value.genres,
              // Absent on an older API: then unknown, so not exact.
              isExactMatch: value['isExactMatch'] === true,
            },
          ]
        : [],
    );
  },
  counts: async (): Promise<ArtistCounts> => {
    const body = await request(getToken, `${BASE}/counts?upcoming=false`);
    const data = body['data'];
    if (!isArtistCounts(data)) throw new ShapeError('counts');
    const series = isRecord(body['data']) ? body['data']['series'] : undefined;
    return { ...data, series: isCount(series) ? series : 0 };
  },
  /**
   * `expectedStatus` is the status the row was loaded with (#266): the write
   * lands only if the row's match status still has that value, else the
   * route answers 409 and the page reloads. It pins the status only, not the
   * Spotify identity: another tab repointing a matched row to a different
   * artist (matched to matched) still passes the guard. Pinning the identity
   * needs its own API field.
   */
  write: async (
    id: string,
    write: ArtistWrite,
    expectedStatus: MatchStatus,
  ): Promise<void> => {
    await request(getToken, `${BASE}/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { ...writeBody(write), expectedStatus },
    });
  },
  /**
   * Set the display name. The server locks it in the same write, and answers
   * 409 if the name is no longer `expectedName`, the one the page showed.
   */
  saveName: async (
    id: string,
    name: string,
    expectedName: string,
  ): Promise<SavedName> =>
    savedName(
      await request(getToken, `${BASE}/${encodeURIComponent(id)}/name`, {
        method: 'PATCH',
        body: { name, expectedName },
      }),
    ),
  /** Release the lock; the name stays until a repair run rewrites it. */
  unlockName: async (id: string): Promise<SavedName> =>
    savedName(
      await request(getToken, `${BASE}/${encodeURIComponent(id)}/name`, {
        method: 'PATCH',
        body: { nameLocked: false },
      }),
    ),
});

export type ArtistsApi = ReturnType<typeof artistsApi>;
