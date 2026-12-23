// @vitest-environment jsdom

import React from 'react';
import type { ArtistPastShow } from '@concert-crawl/types';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Each row's pill reaches for the router and the attendance mutation.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/artists/nightjar-choir',
}));
vi.mock('@/lib/queries/use-attending-toggle', () => ({
  useAttendingToggle: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

import { CRAWL_SINCE } from './definitions/constants';
import { ARTIST_COPY } from './definitions/copy';
import { PastShows } from './PastShows';

afterEach(cleanup);

const past = (iso: string, venue: string): ArtistPastShow => ({
  eventId: `${venue}-${iso}`,
  iso,
  venue,
  venueSlug: venue.toLowerCase(),
  city: 'Denver',
  attending: null,
});

describe('PastShows', () => {
  it('renders nothing when we have no record', () => {
    const { container } = render(
      <PastShows name="Cassette Sunday" past={[]} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('lists each show with no price and no setlist', () => {
    const { container, getByText } = render(
      <PastShows
        name="Nightjar Choir"
        past={[
          past('2026-06-21', 'Larimer Lounge'),
          past('2026-05-09', 'Globe Hall'),
        ]}
      />,
    );
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(getByText('Larimer Lounge')).toBeTruthy();
    expect(container.textContent).not.toContain('$');
  });

  it("draws a venue's own icon on its row", () => {
    const { container } = render(
      <PastShows
        name="Nightjar Choir"
        past={[
          {
            ...past('2026-06-21', 'New Room'),
            venueGlyphSvg: '<svg viewBox="0 0 24 24"><path d="M2 2h20"/></svg>',
          },
        ]}
      />,
    );
    expect(
      container.querySelector('[data-venue-tile="custom"]'),
    ).not.toBeNull();
  });

  it('opens the event from the row, with the pill outside the link', () => {
    const { container, getAllByTestId } = render(
      <PastShows
        name="Nightjar Choir"
        past={[past('2026-06-21', 'Larimer Lounge')]}
      />,
    );
    const link = getAllByTestId('past-show-link')[0];
    expect(link?.getAttribute('href')).toBe(
      '/events/Larimer Lounge-2026-06-21',
    );
    expect(link?.getAttribute('aria-label')).toBe(
      'Larimer Lounge, Jun 21, 2026',
    );
    expect(container.querySelectorAll('a')).toHaveLength(1);
    expect(link?.querySelector('button')).toBeNull();
    expect(link?.contains(getAllByTestId('went-pill')[0] ?? null)).toBe(false);
  });

  it('says out loud where the record stops', () => {
    const { getByText } = render(
      <PastShows
        name="Nightjar Choir"
        past={[past('2026-06-21', 'Larimer Lounge')]}
      />,
    );
    expect(getByText(ARTIST_COPY.pastNote(CRAWL_SINCE))).toBeTruthy();
  });

  it('labels the section and heads it with a real h2', () => {
    const { container } = render(
      <PastShows
        name="Nightjar Choir"
        past={[past('2026-06-21', 'Larimer Lounge')]}
      />,
    );
    expect(container.querySelector('section')?.getAttribute('aria-label')).toBe(
      ARTIST_COPY.pastListAria('Nightjar Choir'),
    );
    expect(container.querySelector('h2')?.textContent).toBe(
      ARTIST_COPY.pastTitle,
    );
  });

  it('counts the rows in the section head, the way Upcoming does', () => {
    const { getByText, rerender } = render(
      <PastShows
        name="Nightjar Choir"
        past={[
          past('2026-06-21', 'Larimer Lounge'),
          past('2026-05-09', 'Globe Hall'),
        ]}
      />,
    );
    expect(getByText(ARTIST_COPY.showCount(2))).toBeTruthy();

    rerender(
      <PastShows
        name="Nightjar Choir"
        past={[past('2026-06-21', 'Larimer Lounge')]}
      />,
    );
    expect(getByText(ARTIST_COPY.showCount(1))).toBeTruthy();
  });

  // addendum-3 README 25: past the window, a "Show older" row loads the next.
  it('offers Show older only when there is a next window to ask for', () => {
    const rows = [past('2026-06-21', 'Larimer Lounge')];
    const { queryByTestId, rerender } = render(
      <PastShows name="Nightjar Choir" past={rows} />,
    );
    expect(queryByTestId('past-show-older')).toBeNull();

    rerender(
      <PastShows name="Nightjar Choir" past={rows} olderHref="?past=100" />,
    );
    const link = queryByTestId('past-show-older');
    expect(link?.getAttribute('href')).toBe('?past=100');
    expect(link?.textContent).toBe(ARTIST_COPY.showOlder);
  });
});
