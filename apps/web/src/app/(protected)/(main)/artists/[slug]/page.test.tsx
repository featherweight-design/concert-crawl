// @vitest-environment jsdom

import React from 'react';
import type { ArtistDetailResponse } from '@concert-crawl/types';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api';
import { ARTIST_COPY } from '@/components/consumer/artist-page/definitions/copy';

// Mocks are declared before the page import so the module under test resolves
// them.

const mockGetToken = vi.fn<() => Promise<string | null>>();
vi.mock('@/lib/auth', () => ({
  auth: async () => ({ getToken: mockGetToken }),
}));

const mockGet = vi.fn();
const mockPublicGet = vi.fn();
// The class is declared inside the factory because vi.mock is hoisted above
// every module-scope binding in this file.
vi.mock('@/lib/api', () => ({
  ApiError: class MockApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
  apiClient: { get: (...args: unknown[]) => mockGet(...args) },
  publicApiClient: { get: (...args: unknown[]) => mockPublicGet(...args) },
}));

const mockNotFound = vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});
const mockRedirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT ${url}`);
});
vi.mock('next/navigation', () => ({
  notFound: () => mockNotFound(),
  redirect: (url: string) => mockRedirect(url),
  // BackChip renders inside the page tree and reaches for the router.
  useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
  usePathname: () => '/artists/nightjar-choir',
  useSearchParams: () => new URLSearchParams(),
}));

// The follow control and the Watch eye both reach for Clerk; the player asks
// the provider which plate colour to hand Spotify. This test is about the
// page's data path and document outline, not either of those.
vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: async () => null, isSignedIn: false }),
}));

vi.mock('@/theme', () => ({
  useTheme: () => ({ theme: 'electric', setTheme: () => undefined }),
}));

vi.mock('@/lib/queries/use-plan-state', () => ({
  usePlanState: () => ({ data: undefined }),
}));

// The page server-renders the past list; the pill's mutation needs a query
// client these page-shape tests do not mount.
vi.mock('@/components/consumer/went-pill/WentPill', () => ({
  WentPill: () => <button data-testid="went-stub" type="button" />,
}));

vi.mock('@/components/consumer/watch-show-button/WatchShowButton', () => ({
  WatchShowButton: () => <button data-testid="watch-stub" type="button" />,
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import ArtistPage from './page';

const NAME = 'Nightjar Choir';

const payload = (
  overrides: Partial<ArtistDetailResponse> = {},
): ArtistDetailResponse => ({
  artist: {
    name: NAME,
    slug: 'nightjar-choir',
    spotifyArtistId: null,
    photoUrl: null,
  },
  shows: [
    {
      eventId: 'event-1',
      iso: '2026-09-04',
      venue: 'Larimer Lounge',
      venueSlug: 'larimer-lounge',
      city: 'Denver',
      showTime: '20:00',
      price: 18,
      tourName: null,
      genres: [],
      imageUrl: null,
      status: 'upcoming',
    },
  ],
  past: [
    {
      eventId: 'event-0',
      iso: '2026-05-09',
      venue: 'Globe Hall',
      venueSlug: 'globe-hall',
      city: 'Denver',
      attending: null,
    },
  ],
  pastHasMore: false,
  history: { count: 2, venues: ['Larimer Lounge', 'Globe Hall'] },
  following: false,
  myOpenReport: null,
  match: null,
  ...overrides,
});

const params = Promise.resolve({ slug: 'nightjar-choir' });

beforeEach(() => {
  mockGetToken.mockReset();
  mockGet.mockReset();
  mockPublicGet.mockReset();
  mockNotFound.mockClear();
  mockRedirect.mockClear();
  mockGetToken.mockResolvedValue(null);
});

describe('ArtistPage', () => {
  it('renders for a signed-out visitor without ever using the token client (#794)', async () => {
    mockPublicGet.mockResolvedValue(payload());

    const html = renderToString(await ArtistPage({ params }));

    expect(mockPublicGet).toHaveBeenCalledWith('/v1/artists/nightjar-choir');
    expect(mockGet).not.toHaveBeenCalled();
    expect(html).toContain(NAME);
  });

  it('uses the authenticated client when a session exists', async () => {
    mockGetToken.mockResolvedValue('tok_123');
    mockGet.mockResolvedValue(payload());

    await ArtistPage({ params });

    expect(mockGet).toHaveBeenCalledWith(
      '/v1/artists/nightjar-choir',
      'tok_123',
    );
    expect(mockPublicGet).not.toHaveBeenCalled();
  });

  // addendum-3 README 25: "Show older" re-renders with the next 50 nights.
  it('asks the API for the window in ?past and links to the next one', async () => {
    mockPublicGet.mockResolvedValue(payload({ pastHasMore: true }));

    const html = renderToString(
      await ArtistPage({
        params,
        searchParams: Promise.resolve({ past: '100' }),
      }),
    );

    expect(mockPublicGet).toHaveBeenCalledWith(
      '/v1/artists/nightjar-choir?pastLimit=100',
    );
    expect(html).toContain('href="?past=150"');
  });

  it('ignores a ?past that is not a whole step inside the bounds', async () => {
    mockPublicGet.mockResolvedValue(payload());

    await ArtistPage({
      params,
      searchParams: Promise.resolve({ past: '77' }),
    });

    expect(mockPublicGet).toHaveBeenCalledWith('/v1/artists/nightjar-choir');
  });

  it('calls notFound() on an unknown slug', async () => {
    mockPublicGet.mockRejectedValue(new ApiError(404, 'no such artist'));

    await expect(ArtistPage({ params })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mockNotFound).toHaveBeenCalled();
  });

  it('sends an old Series URL to its next night', async () => {
    mockPublicGet.mockImplementation(async (path: string) => {
      if (path === '/v1/artists/nightjar-choir/next-night') {
        return { eventId: 'evt-next' };
      }
      throw new ApiError(404, 'no such artist');
    });

    await expect(ArtistPage({ params })).rejects.toThrow(
      'NEXT_REDIRECT /events/evt-next',
    );
    expect(mockRedirect).toHaveBeenCalledWith('/events/evt-next');
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it('falls back to not found when the next-night lookup fails', async () => {
    mockPublicGet.mockImplementation(async (path: string) => {
      throw new ApiError(
        path.endsWith('/next-night') ? 500 : 404,
        'no such artist',
      );
    });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(ArtistPage({ params })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mockRedirect).not.toHaveBeenCalled();
    quiet.mockRestore();
  });

  it('re-throws a server failure instead of claiming the artist does not exist', async () => {
    mockPublicGet.mockRejectedValue(new ApiError(500, 'upstream exploded'));

    await expect(ArtistPage({ params })).rejects.toThrow('upstream exploded');
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it('labels the landmark and ships exactly one h1', async () => {
    mockPublicGet.mockResolvedValue(payload());

    const html = renderToString(await ArtistPage({ params }));
    const dom = new DOMParser().parseFromString(html, 'text/html');

    expect(dom.querySelector('main')?.getAttribute('aria-label')).toBe(
      ARTIST_COPY.pageAria(NAME),
    );
    expect(dom.querySelectorAll('h1')).toHaveLength(1);
    expect(dom.querySelector('h1')?.textContent).toBe(NAME);
  });

  it('puts one h2 on each section, upcoming before previously', async () => {
    mockPublicGet.mockResolvedValue(payload());

    const html = renderToString(await ArtistPage({ params }));
    const dom = new DOMParser().parseFromString(html, 'text/html');
    const heads = Array.from(dom.querySelectorAll('h2')).map(
      (node) => node.textContent,
    );

    expect(heads).toHaveLength(2);
    expect(heads[0]).toBe(ARTIST_COPY.upcomingTitle);
    expect(heads[1]).toBe(ARTIST_COPY.pastTitle);
  });

  it('keeps the previously list on the page when there is nothing upcoming', async () => {
    // The order rule is state-dependent: with no shows the EMPTY upcoming
    // block leads — it keeps its "Upcoming" head, because the section still
    // exists, it is simply empty — and the past list still renders below it.
    mockPublicGet.mockResolvedValue(payload({ shows: [] }));

    const html = renderToString(await ArtistPage({ params }));
    const dom = new DOMParser().parseFromString(html, 'text/html');
    const heads = Array.from(dom.querySelectorAll('h2')).map(
      (node) => node.textContent,
    );

    expect(heads).toEqual([ARTIST_COPY.upcomingTitle, ARTIST_COPY.pastTitle]);
  });

  describe('artist info (the About block, the Commons photo)', () => {
    const info = {
      image: null,
      facts: {
        mbid: 'mbid-1',
        type: 'Group',
        area: 'Denver',
        disambiguation: null,
        links: { musicbrainz: 'https://musicbrainz.org/artist/mbid-1' },
      },
      summary: null,
    };
    const noShows = payload({ shows: [], past: [] });

    it('reads the info route for an act with nothing upcoming and draws About', async () => {
      mockPublicGet.mockImplementation(async (path: string) =>
        path.endsWith('/info') ? info : noShows,
      );

      const html = renderToString(await ArtistPage({ params }));

      expect(mockPublicGet).toHaveBeenCalledWith(
        '/v1/artists/nightjar-choir/info',
      );
      expect(html).toContain(ARTIST_COPY.about.title);
    });

    it('never reads it for an act with upcoming shows', async () => {
      mockPublicGet.mockResolvedValue(payload());

      await ArtistPage({ params });

      expect(mockPublicGet).not.toHaveBeenCalledWith(
        '/v1/artists/nightjar-choir/info',
      );
    });

    it('renders the page without About when the info route fails', async () => {
      mockPublicGet.mockImplementation(async (path: string) => {
        if (path.endsWith('/info')) throw new ApiError(503, 'wikimedia down');
        return noShows;
      });

      const html = renderToString(await ArtistPage({ params }));

      expect(html).toContain(NAME);
      expect(html).not.toContain(ARTIST_COPY.about.title);
      expect(mockNotFound).not.toHaveBeenCalled();
    });
  });
});
