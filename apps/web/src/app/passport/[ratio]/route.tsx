import { ImageResponse } from 'next/og';
import { PassportCard } from '@/components/consumer/passport/PassportCard';
import { PASSPORT_PRINT_SCALE } from '@/components/consumer/passport/definitions/layout';
import type {
  HistoryResponse,
  UserProfileResponse,
} from '@concert-crawl/types';
import { auth } from '@/lib/auth';
import { fetchHistory } from '@/lib/history';
import { loadShareFonts } from '@/lib/share/fonts';
import {
  isPassportRatio,
  PASSPORT_CACHE_CONTROL,
  PASSPORT_DIMENSIONS,
  PASSPORT_VARY,
  passportYear,
  resolvePassportTheme,
} from '@/lib/passport/passport-request';
import {
  matchesEtag,
  passportCacheKey,
  passportEtag,
  forgetPassportRender,
  renderOnce,
} from '@/lib/passport/render-cache';
import { renderStampImages } from '@/lib/passport/stamp-images';
import { toAttendedShows } from '@/lib/passport/select-shows';
import { fetchMe } from '@/lib/users';

// The passport PNG.
//
// Unlike the poster this is personal data, so it runs WITH a session and is
// deliberately absent from `isAlwaysPublic`: there is no crawler-visible
// variant of somebody's year in shows, and a URL that renders one without a
// cookie is the whole feature's failure mode.
//
// It runs on the Node runtime rather than the edge. The poster is on the edge
// because it is CDN-cached for a day; a `private` card is cached by nobody but
// the requesting browser, so the edge buys nothing here and Clerk session
// resolution stays on the better-trodden path.

// Pinned, not inferred: the sibling poster route pins `edge`, and a default
// that drifted would move Clerk session resolution without anything failing.
export const runtime = 'nodejs';

interface PassportRouteContext {
  params: Promise<{ ratio: string }>;
}

const problem = (status: number, message: string): Response =>
  new Response(message, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });

/**
 * Fonts come from our own origin: `next/font/google` output is unreachable
 * from a route handler and satori bundles no system fonts. A non-200 throws
 * rather than falling back — a card in a font nobody chose is worse than a 502.
 */
const originFontLoader = (request: Request) => async (assetPath: string) => {
  const url = new URL(assetPath, request.url);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.arrayBuffer();
};

/** A photo that has not come back by now is left out; the initial draws instead. */
const PHOTO_TIMEOUT_MS = 3000;
/** Larger than any avatar Clerk serves; a bigger body is not a photo we want to inline. */
const PHOTO_MAX_BYTES = 2_000_000;
const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

/**
 * The profile photo inlined as a data URI, or null. Satori fetches a remote
 * `<img>` itself with no timeout, and one slow avatar host would hold the whole
 * render, so the bytes come here, bounded, and the card gets them inline. Any
 * failure is a card with the initial avatar, never a failed card.
 */
const photoDataUri = async (url: string): Promise<string | null> => {
  try {
    // Only https, and no redirect: the URL is Clerk's own image host, and a
    // redirect would send this server somewhere nobody chose.
    if (new URL(url).protocol !== 'https:') return null;
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS),
    });
    const type = response.headers.get('content-type')?.split(';')[0]?.trim();
    if (!response.ok || type === undefined || !PHOTO_TYPES.includes(type)) {
      return null;
    }
    const length = Number(response.headers.get('content-length'));
    if (Number.isFinite(length) && length > PHOTO_MAX_BYTES) return null;
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > PHOTO_MAX_BYTES) return null;
    return `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
  } catch (err) {
    console.error('[passport card] photo fetch failed', { err });
    return null;
  }
};

export const GET = async (
  request: Request,
  context: PassportRouteContext,
): Promise<Response> => {
  const { ratio } = await context.params;
  // Rejected before the session lookup and the two API calls: an unknown ratio
  // is unanswerable regardless of who is asking.
  if (!isPassportRatio(ratio)) {
    return problem(400, 'unknown ratio');
  }

  const { getToken } = await auth();
  const token = await getToken();
  if (token === null) {
    return problem(401, 'sign in to render your passport');
  }

  let profile: UserProfileResponse;
  let history: HistoryResponse;
  try {
    [profile, history] = await Promise.all([
      fetchMe(token),
      fetchHistory(token),
    ]);
  } catch (err) {
    console.error('[passport card] data fetch failed', { err });
    return problem(502, 'passport data unavailable');
  }

  const { theme, tokens } = resolvePassportTheme({
    theme: new URL(request.url).searchParams.get('theme') ?? undefined,
    profileTheme: profile.theme,
  });

  const shows = toAttendedShows(history.past);
  const year = passportYear();
  const key = passportCacheKey({
    userId: profile.id,
    ratio,
    handle: profile.handle,
    avatarColor: profile.avatarColor,
    photoUrl: profile.photoUrl,
    theme,
    year,
    tokens,
    shows,
  });
  const etag = passportEtag(key);
  const headers = {
    'Cache-Control': PASSPORT_CACHE_CONTROL,
    Vary: PASSPORT_VARY,
    ETag: etag,
  };

  // The browser already holds this exact card: nothing to render or send.
  if (matchesEtag(request.headers.get('If-None-Match'), etag)) {
    return new Response(null, { status: 304, headers });
  }

  // The cache owns the render: fonts and satori run only on a miss, and once
  // for requests that arrive for the same card together. A failure is never
  // stored.
  // A photo that was due but did not come back leaves the initial drawn. That
  // card is served once, never kept or ETagged: a slow moment must not stand
  // in for the real card.
  let photoMissed = false;
  try {
    const png = await renderOnce(key, async () => {
      const [fonts, photo] = await Promise.all([
        loadShareFonts(originFontLoader(request)),
        profile.photoUrl === null
          ? Promise.resolve(null)
          : photoDataUri(profile.photoUrl),
      ]);
      photoMissed = profile.photoUrl !== null && photo === null;
      const stampImages = await renderStampImages(shows, theme, fonts);
      return new ImageResponse(
        <PassportCard
          stampImages={stampImages}
          scale={PASSPORT_PRINT_SCALE}
          shows={shows}
          tokens={tokens}
          theme={theme}
          handle={profile.handle}
          avatarColor={profile.avatarColor}
          photo={photo}
          year={year}
        />,
        { ...PASSPORT_DIMENSIONS[ratio], fonts },
      ).arrayBuffer();
    });
    if (photoMissed) {
      forgetPassportRender(key);
      return new Response(png, {
        headers: {
          'Cache-Control': 'no-store',
          Vary: PASSPORT_VARY,
          'Content-Type': 'image/png',
        },
      });
    }
    return new Response(png, {
      headers: { ...headers, 'Content-Type': 'image/png' },
    });
  } catch (err) {
    console.error('[passport card] render failed', { err });
    return problem(502, 'passport render failed');
  }
};
