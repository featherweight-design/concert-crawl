// apps/api/src/lib/spotify-app-client.ts
//
// App-token ("client credentials") Spotify client for artist identity
// matching (#1115, plan PR-C Task 7).
//
// This is a DIFFERENT grant from apps/api/src/lib/spotify.ts, which is
// user-scoped: there, access tokens come from Clerk and we never hold client
// credentials. Artist search (`GET /search?type=artist`) and artist images
// are not user-scoped, so they need an app token minted from
// SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET.
//
// Dormant by design: when either env var is unset, `getAppToken()` returns
// null and `createSpotifyAppClient()` returns null, so every caller no-ops
// without touching the network. That path is covered by tests in
// spotify-app-client.test.ts ("with credentials unset") — the feature must go
// quiet rather than crash until the credentials are provisioned.
//
// The error taxonomy is reused from ./spotify.js so callers handle one set of
// failures. Every response crosses a system boundary and is Zod-validated —
// no `as` casts.
import { z } from 'zod';
import { apiLogger } from './logger.js';
import { httpUrl } from './url-schema.js';
import {
  fetchWithTimeout,
  MAX_RETRY_AFTER_MS,
  parseRetryAfterMs,
  SpotifyApiError,
  SpotifyAuthError,
  SpotifyRateLimitError,
} from './spotify.js';

const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';

/**
 * Refresh this many ms before the token's stated expiry. A request in flight
 * when the token flips must not 401, so the cached token is treated as stale
 * one minute early.
 */
const TOKEN_EXPIRY_SKEW_MS = 60_000;

/** Candidates per search. The matcher only accepts exact canonical hits, so a
 * deep page adds nothing — it just widens the ambiguity surface. */
const SEARCH_LIMIT = 10;

const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
});

// Both URLs below reach a browser — the image as an `src`, the profile link as
// an `href` — so they get the scheme guard rather than a bare non-empty string.
// `.catch()` degrades a bad value to null instead of failing the whole
// candidate: an unrenderable link is not a reason to hide an artist from the
// match queue.
const artistImageSchema = z.object({ url: httpUrl() }).nullable().catch(null);

const searchArtistSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  images: z.array(artistImageSchema).nullish(),
  // Carried for the admin candidate picker (#1345), which needs enough to tell
  // two identically-named artists apart. The matcher ignores it.
  genres: z.array(z.string()).nullish(),
  external_urls: z.object({ spotify: httpUrl() }).nullable().catch(null),
});

const searchResponseSchema = z.object({
  artists: z.object({ items: z.array(searchArtistSchema) }),
});

// `GET /artists/{id}` returns a full artist object, carrying the `genres`
// that `/search`'s simplified objects omit.
//
// One id per request rather than the `GET /artists?ids=` batch. Spotify's
// February 2026 developer-access change cut Development Mode client IDs down
// to a smaller endpoint set, and the batch endpoint did not survive it — in
// prod it 403s while `/search` on the very same app token succeeds. The
// single-artist lookup did survive.
//
// ⚠️ `popularity` is deliberately absent, here and everywhere downstream. The
// same February 2026 change removed it (and `followers`) from the artist
// object outright, so no endpoint returns it any more and no retry recovers
// it. `genres` survives the schema but is marked deprecated and comes back
// `[]` for every artist we have tried, including major ones — it stays only
// because it costs nothing extra on a call we already make.
const artistDetailResponseSchema = z.object({
  id: z.string().min(1),
  // Optional: a missing name must never cost the photo refresh.
  name: z.string().nullish(),
  genres: z.array(z.string()).nullish(),
  images: z.array(artistImageSchema).nullish(),
});

/**
 * What Spotify says about one artist id: its photo, for the 30-day cache rule,
 * and the act's own spelling of its name, carried by the same response.
 */
export type ArtistPhotoLookup =
  | { found: false }
  | { found: true; imageUrl: string | null; name: string | null };

/** The fields a full artist object adds over a search result. */
export interface ArtistDetail {
  genres: string[];
}

export interface SpotifyArtistCandidate {
  id: string;
  name: string;
  images: { url: string }[];
  genres: string[];
  spotifyUrl: string | null;
}

/** The matcher's only dependency on Spotify — injected so artist-match.ts
 * stays a pure function of its inputs. */
export type SpotifySearch = (
  query: string,
) => Promise<SpotifyArtistCandidate[]>;

export interface SpotifyAppClientOptions {
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  now?: () => number;
}

export interface SpotifyAppClient {
  searchArtists: SpotifySearch;
  /**
   * Genres by artist id, for ids already in hand. `/search` returns simplified
   * artist objects carrying none, so the admin candidate picker (#1345)
   * hydrates them rather than reading a field that is always absent.
   * Deliberately NOT folded into `searchArtists`: the batch matcher calls that
   * on every row and reads no genres, so doing so would multiply its app-token
   * spend for nothing.
   *
   * Costs one call per id — see `artistDetailResponseSchema` for why the batch
   * endpoint is unavailable. Only the picker calls this, at human pace.
   */
  fetchArtistDetails(artistIds: string[]): Promise<Map<string, ArtistDetail>>;
  /**
   * The current photo of one artist, by id. `found: false` only when Spotify
   * says the id does not exist (404); every other failure throws, so a
   * rate limit or an auth blip can never read as "gone" and wipe a photo.
   * One call per id, the same spend as the name search it replaces.
   */
  fetchArtistPhoto(artistId: string): Promise<ArtistPhotoLookup>;
  /** Total HTTP calls issued, token mint included — for cost bookkeeping. */
  getCallCount(): number;
}

interface CachedToken {
  token: string;
  /** Epoch ms after which the cached token must be re-minted. */
  expiresAtMs: number;
}

// Process-lifetime cache. The match job is a short-lived process handling a
// batch, so one mint per run is the norm.
let cachedToken: CachedToken | null = null;

// Counts token mints that actually hit the network, so a client built on a
// cached token doesn't claim an HTTP call it never made.
let tokenMintCount = 0;

/** Test seam — drops the in-process token cache. */
export const resetAppTokenCache = (): void => {
  cachedToken = null;
};

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const readCredentials = (): {
  clientId: string;
  clientSecret: string;
} | null => {
  const parsed = z
    .object({
      SPOTIFY_CLIENT_ID: z.string().min(1),
      SPOTIFY_CLIENT_SECRET: z.string().min(1),
    })
    .safeParse(process.env);
  if (!parsed.success) return null;
  return {
    clientId: parsed.data.SPOTIFY_CLIENT_ID,
    clientSecret: parsed.data.SPOTIFY_CLIENT_SECRET,
  };
};

/** True when both app-token credentials are present. Callers use this to log
 * "skipped, unconfigured" rather than "failed". */
export const hasSpotifyAppCredentials = (): boolean =>
  readCredentials() !== null;

/**
 * Mint (or reuse) a client-credentials app token.
 *
 * Returns `null` when SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET are unset —
 * the dormant path. Throws SpotifyAuthError when the credentials exist but
 * Spotify rejects them, because that is a real misconfiguration.
 */
export const getAppToken = async (
  options: SpotifyAppClientOptions = {},
): Promise<string | null> => {
  const credentials = readCredentials();
  if (credentials === null) return null;

  const fetchFn = options.fetchFn ?? fetch;
  const now = options.now ?? Date.now;

  if (cachedToken !== null && now() < cachedToken.expiresAtMs) {
    return cachedToken.token;
  }

  const basic = Buffer.from(
    `${credentials.clientId}:${credentials.clientSecret}`,
  ).toString('base64');

  const response = await fetchWithTimeout(fetchFn, SPOTIFY_TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });

  if (
    response.status === 400 ||
    response.status === 401 ||
    response.status === 403
  ) {
    throw new SpotifyAuthError(
      `Spotify rejected the client credentials (${response.status})`,
    );
  }

  if (!response.ok) {
    throw new SpotifyApiError(
      `Spotify token request failed (${response.status})`,
      response.status,
    );
  }

  const body: unknown = await response.json();
  const parsed = tokenResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new SpotifyApiError(
      'Spotify returned an unexpected token response shape',
      200,
    );
  }

  tokenMintCount += 1;
  cachedToken = {
    token: parsed.data.access_token,
    expiresAtMs: now() + parsed.data.expires_in * 1000 - TOKEN_EXPIRY_SKEW_MS,
  };
  return cachedToken.token;
};

/**
 * Build an app-token Spotify client, or `null` when the credentials are
 * unset. A null return is the "PR-C not provisioned" state and callers must
 * treat it as "skip", never as an error.
 */
export const createSpotifyAppClient = async (
  options: SpotifyAppClientOptions = {},
): Promise<SpotifyAppClient | null> => {
  const mintsBefore = tokenMintCount;
  const token = await getAppToken(options);
  if (token === null) return null;

  const fetchFn = options.fetchFn ?? fetch;
  const sleepFn = options.sleepFn ?? defaultSleep;
  // 1 when this call minted a fresh token, 0 when it reused a cached one.
  let callCount = tokenMintCount - mintsBefore;

  const requestJson = async (
    path: string,
    retried = false,
  ): Promise<unknown> => {
    callCount += 1;
    const response = await fetchWithTimeout(
      fetchFn,
      `${SPOTIFY_API_BASE}${path}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    if (response.status === 401 || response.status === 403) {
      throw new SpotifyAuthError(
        `Spotify rejected the app token (${response.status}) for ${path}`,
      );
    }

    if (response.status === 429) {
      if (retried) {
        // Re-read Retry-After rather than reporting the wait we already slept:
        // a second 429 usually carries a longer cooldown than the first, and
        // the current one is what an operator needs to plan around.
        throw new SpotifyRateLimitError(
          `Spotify rate limit persisted after retry for ${path}, now asking for ${Math.ceil(parseRetryAfterMs(response.headers.get('Retry-After')) / 1000)}s`,
        );
      }
      const waitMs = parseRetryAfterMs(response.headers.get('Retry-After'));
      if (waitMs > MAX_RETRY_AFTER_MS) {
        throw new SpotifyRateLimitError(
          // Ceil, not round: a 60_001ms wait must not print as "60s cooldown,
          // over the 60s ceiling".
          `Spotify asked for a ${Math.ceil(waitMs / 1000)}s cooldown for ${path}, over the ${MAX_RETRY_AFTER_MS / 1000}s ceiling`,
        );
      }
      await sleepFn(waitMs);
      return requestJson(path, true);
    }

    if (!response.ok) {
      throw new SpotifyApiError(
        `Spotify request failed (${response.status}) for ${path}`,
        response.status,
      );
    }

    const body: unknown = await response.json();
    return body;
  };

  const searchArtists: SpotifySearch = async (query) => {
    const path = `/search?q=${encodeURIComponent(query)}&type=artist&limit=${SEARCH_LIMIT}`;
    const body = await requestJson(path);
    const parsed = searchResponseSchema.safeParse(body);
    if (!parsed.success) {
      throw new SpotifyApiError(
        `Spotify returned an unexpected search response shape for ${path}`,
        200,
      );
    }
    return parsed.data.artists.items.map((item) => ({
      id: item.id,
      name: item.name,
      images: (item.images ?? []).filter((image) => image !== null),
      genres: item.genres ?? [],
      spotifyUrl: item.external_urls?.spotify ?? null,
    }));
  };

  const fetchArtistDetails = async (
    artistIds: string[],
  ): Promise<Map<string, ArtistDetail>> => {
    const detailsById = new Map<string, ArtistDetail>();

    // Serial, not `Promise.all`: a burst of parallel requests is what trips
    // Spotify's rate limiter, and `requestJson`'s 429 retry sleeps the whole
    // client. The picker waits on ten quick calls once, at human pace.
    for (const artistId of artistIds) {
      let body: unknown;
      try {
        body = await requestJson(`/artists/${encodeURIComponent(artistId)}`);
      } catch (err) {
        // One id Spotify cannot resolve must not cost the other nine their
        // hydration. Omitting it leaves the candidate's genres null, which the
        // caller already treats as "not hydrated" and will retry on a later
        // open. Only a per-id failure is swallowed: auth, rate-limit and 5xx
        // errors are systemic, so they propagate and abort the whole run.
        if (err instanceof SpotifyApiError && err.status < 500) {
          apiLogger.warn(
            { err, artistId },
            'Spotify could not resolve an artist id — leaving its details unhydrated',
          );
          continue;
        }
        throw err;
      }

      const parsed = artistDetailResponseSchema.safeParse(body);
      if (!parsed.success) {
        throw new SpotifyApiError(
          'Spotify returned an unexpected artist response shape',
          200,
        );
      }

      detailsById.set(parsed.data.id, { genres: parsed.data.genres ?? [] });
    }
    return detailsById;
  };

  const fetchArtistPhoto = async (
    artistId: string,
  ): Promise<ArtistPhotoLookup> => {
    let body: unknown;
    try {
      body = await requestJson(`/artists/${encodeURIComponent(artistId)}`);
    } catch (err) {
      if (err instanceof SpotifyApiError && err.status === 404) {
        return { found: false };
      }
      throw err;
    }
    const parsed = artistDetailResponseSchema.safeParse(body);
    if (!parsed.success) {
      throw new SpotifyApiError(
        'Spotify returned an unexpected artist response shape',
        200,
      );
    }
    const first = (parsed.data.images ?? []).find((image) => image !== null);
    return {
      found: true,
      imageUrl: first?.url ?? null,
      name: parsed.data.name ?? null,
    };
  };

  return {
    searchArtists,
    fetchArtistDetails,
    fetchArtistPhoto,
    getCallCount: () => callCount,
  };
};
