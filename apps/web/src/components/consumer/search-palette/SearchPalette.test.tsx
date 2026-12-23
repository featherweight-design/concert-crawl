// @vitest-environment jsdom

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ArtistSearchAllResult } from '@concert-crawl/types';
import { stubMatchMedia } from '@/test-utils/match-media';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';

const mockPush = vi.fn();
const mockRetry = vi.fn();
const noArtists = (): ArtistSearchAllResult[] => [];
const makeArtist = (
  overrides: Partial<ArtistSearchAllResult> = {},
): ArtistSearchAllResult => ({
  name: 'Radiohead',
  slug: 'radiohead',
  photoUrl: null,
  upcomingShowCount: 2,
  nextShow: {
    eventId: '11111111-1111-4111-8111-111111111111',
    iso: '2027-09-15',
    venue: 'Hi-Dive',
    venueSlug: 'hi-dive',
    price: null,
    genres: [],
  },
  following: false,
  mbid: null,
  disambiguation: null,
  area: null,
  type: null,
  hasShows: true,
  ...overrides,
});
const mockNavigateTo = vi.fn();

vi.mock('@/lib/queries/use-venue-picks', () => ({
  useVenuePicks: () => ({ data: undefined }),
}));
vi.mock('@/components/consumer/missing-show/MissingShowLink', () => ({
  MissingShowLink: () => null,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  // FollowButton builds its signed-out return-to href from these (PR 5).
  usePathname: () => '/events',
  useSearchParams: () => new URLSearchParams(),
}));

// Native following PR 5 — the artist-page rows the palette draws now carry a
// live Follow button, so the section reads Clerk, the entitlement and the plan.
vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ isSignedIn: true }),
}));
vi.mock('@/lib/queries/use-entitlement', () => ({
  useEntitlement: () => ({
    isLoading: false,
    active: true,
    surface: 'visible-active',
  }),
}));
vi.mock('@/lib/queries/use-plan-state', () => ({
  usePlanState: () => ({ data: undefined }),
}));
// `createdSlug` stands in for the slug a by-MBID follow creates.
const { createdSlug } = vi.hoisted(
  (): { createdSlug: { value: string | null } } => ({
    createdSlug: { value: null },
  }),
);
vi.mock(
  '@/components/consumer/artist-page/lib/use-artist-follow',
  async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useArtistFollow: (slug: string | null, initialFollowing: boolean) => ({
      following: initialFollowing || createdSlug.value !== null,
      error: null,
      slug: slug ?? createdSlug.value,
      toggle: vi.fn(),
    }),
  }),
);
vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...rest
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

// Base hook state — mutable so individual tests can override query
const mockHookState = {
  query: 'radio',
  setQuery: vi.fn(),
  clearQuery: vi.fn(),
  recentSearches: [],
  // B19 — the popular list the arrows walk before anything is typed.
  popularEvents: [] as unknown[],
  artistResults: [
    { name: 'Radiohead', nextDate: '2027-06-01', venueShort: 'Red Rocks' },
    { name: 'Godspeed', nextDate: '2027-06-05', venueShort: 'Bluebird' },
  ],
  // The artist list (scope=all). Empty by default so the keyboard-arithmetic
  // tests below keep asserting the Shows-then-Venues index layout.
  artistList: noArtists(),
  venueResults: [
    {
      name: 'Red Rocks',
      slug: 'red-rocks',
      showCount: 3,
      matchingEventId: 'ev-1',
    },
  ],
  venueFirst: false,
  isLoading: false,
  failed: false,
  retry: mockRetry,
  navigateTo: mockNavigateTo,
};

vi.mock('../../../lib/search/useSearch', () => ({
  useSearch: () => mockHookState,
}));

import { SearchPalette } from './SearchPalette';

const copy = CONSUMER_COPY.search;
const onClose = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  createdSlug.value = null;
  // jsdom has no matchMedia, and the artist rows size their follow control off
  // one. `false` is the hook's own widest-first default. The shared helper
  // rather than a local literal: its listeners are real, so a later test that
  // flips the viewport after mount fails honestly instead of passing on a
  // no-op addEventListener.
  stubMatchMedia(false);
  // Reset to non-empty query so SearchResultsState renders by default
  mockHookState.query = 'radio';
  mockHookState.artistResults = [
    { name: 'Radiohead', nextDate: '2027-06-01', venueShort: 'Red Rocks' },
    { name: 'Godspeed', nextDate: '2027-06-05', venueShort: 'Bluebird' },
  ];
  mockHookState.venueResults = [
    {
      name: 'Red Rocks',
      slug: 'red-rocks',
      showCount: 3,
      matchingEventId: 'ev-1',
    },
  ];
  mockHookState.venueFirst = false;
  mockHookState.artistList = noArtists();
  mockHookState.failed = false;
  mockHookState.popularEvents = [];
});

describe('SearchPalette', () => {
  it('renders nothing when closed', () => {
    const { container } = render(
      <SearchPalette open={false} onClose={onClose} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders the palette when open', () => {
    render(<SearchPalette open={true} onClose={onClose} />);
    expect(
      screen.getByPlaceholderText('Search artists or venues…'),
    ).toBeTruthy();
  });

  it('calls onClose when Escape is pressed', () => {
    render(<SearchPalette open={true} onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('calls onClose when backdrop is clicked', () => {
    const { container } = render(
      <SearchPalette open={true} onClose={onClose} />,
    );
    // The backdrop is the outermost div
    fireEvent.click(container.firstChild as Element);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close when palette body is clicked', () => {
    render(<SearchPalette open={true} onClose={onClose} />);
    fireEvent.click(screen.getByPlaceholderText('Search artists or venues…'));
    expect(onClose).not.toHaveBeenCalled();
  });

  // more-r3-palette_typed: on a wide screen the first result wears the highlight
  // as soon as typed results arrive, with no key pressed.
  it('highlights the first result on a wide screen as soon as results arrive', () => {
    render(<SearchPalette open={true} onClose={onClose} />);
    // idx 0 = Radiohead (first artist)
    const buttons = screen.getAllByRole('option', { name: /Radiohead/i });
    const selected = buttons.find(
      (btn) => btn.getAttribute('data-selected') === 'true',
    );
    expect(selected).toBeTruthy();
  });

  // The input is a combobox that points at the highlighted row, so a screen
  // reader announces the selection.
  it('points the combobox at the highlighted option', () => {
    render(<SearchPalette open={true} onClose={onClose} />);
    const input = screen.getByRole('combobox');
    const [selected] = screen.getAllByRole('option', { selected: true });
    expect(selected?.id).toBeTruthy();
    expect(input.getAttribute('aria-activedescendant')).toBe(selected?.id);
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    const [next] = screen.getAllByRole('option', { selected: true });
    expect(next?.id).not.toBe(selected?.id);
    expect(input.getAttribute('aria-activedescendant')).toBe(next?.id);
  });

  it('scrolls the highlighted row into view', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(<SearchPalette open={true} onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  });

  it('draws a 22px clear left of ESC on desktop once something is typed', () => {
    render(<SearchPalette open={true} onClose={onClose} />);
    const clear = screen.getByRole('button', { name: 'Clear' });
    expect(clear.style.width).toBe('22px');
    expect(clear.style.height).toBe('22px');
    const [esc] = screen.getAllByText(copy.paletteEscHint);
    expect(esc).toBeDefined();
    expect(
      clear.compareDocumentPosition(esc ?? clear) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('draws no clear on desktop while the field is empty', () => {
    mockHookState.query = '';
    render(<SearchPalette open={true} onClose={onClose} />);
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    mockHookState.query = 'radio';
  });

  it('clears the query and keeps focus in the field on desktop', () => {
    render(<SearchPalette open={true} onClose={onClose} />);
    const clear = screen.getByRole('button', { name: 'Clear' });
    clear.focus();
    fireEvent.click(clear);
    expect(mockHookState.clearQuery).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(document.querySelector('input'));
  });

  it('clears the query and keeps focus in the field on the phone sheet', () => {
    stubMatchMedia(true);
    render(<SearchPalette open={true} onClose={onClose} />);
    const clear = screen.getByRole('button', { name: 'Clear' });
    clear.focus();
    fireEvent.click(clear);
    expect(mockHookState.clearQuery).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(document.querySelector('input'));
  });

  it('leaves Enter to a focused control inside the panel', () => {
    // The phone field keeps its clear button, so that is the control to focus.
    stubMatchMedia(true);
    render(<SearchPalette open={true} onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    screen.getByRole('button', { name: 'Clear' }).focus();
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(mockNavigateTo).not.toHaveBeenCalled();
  });

  it('highlights the second result after one ArrowDown from the first', () => {
    render(<SearchPalette open={true} onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    // idx 1 = Godspeed (second artist)
    const buttons = screen.getAllByRole('option', { name: /Godspeed/i });
    const selected = buttons.find(
      (btn) => btn.getAttribute('data-selected') === 'true',
    );
    expect(selected).toBeTruthy();
  });

  it('leaves every row unhighlighted on the phone sheet (no resting highlight)', () => {
    stubMatchMedia(true);
    render(<SearchPalette open={true} onClose={onClose} />);
    // No ArrowDown pressed — nothing should be selected
    const selectedButtons = screen
      .getAllByRole('option')
      .filter((btn) => btn.getAttribute('data-selected') === 'true');
    expect(selectedButtons).toHaveLength(0);
  });

  it('moves highlight back up with ArrowUp', () => {
    render(<SearchPalette open={true} onClose={onClose} />);
    // idx 0 is already highlighted on a wide screen
    fireEvent.keyDown(window, { key: 'ArrowDown' }); // idx 1
    fireEvent.keyDown(window, { key: 'ArrowUp' }); // back to idx 0
    const buttons = screen.getAllByRole('option', { name: /Radiohead/i });
    const selected = buttons.find(
      (btn) => btn.getAttribute('data-selected') === 'true',
    );
    expect(selected).toBeTruthy();
  });

  it('opens the highlighted first result with Enter alone on a wide screen', () => {
    render(<SearchPalette open={true} onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'Enter' }); // idx 0 = Radiohead
    expect(mockNavigateTo).toHaveBeenCalledWith(
      'show',
      expect.objectContaining({ name: 'Radiohead' }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('navigates with ArrowDown + Enter on the phone sheet', () => {
    stubMatchMedia(true);
    render(<SearchPalette open={true} onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'ArrowDown' }); // select idx 0 = Radiohead
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(mockNavigateTo).toHaveBeenCalledWith(
      'show',
      expect.objectContaining({ name: 'Radiohead' }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('navigates with ArrowDown x2 + Enter to select venue result', () => {
    render(<SearchPalette open={true} onClose={onClose} />);
    // 2 artists + 1 venue, idx 0 already highlighted. ArrowDown x2 → idx 2 = Red Rocks venue
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(mockNavigateTo).toHaveBeenCalledWith('venue', {
      slug: 'red-rocks',
      matchingEventId: 'ev-1',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not navigate when Enter is pressed with no selection (phone sheet)', () => {
    stubMatchMedia(true);
    render(<SearchPalette open={true} onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(mockNavigateTo).not.toHaveBeenCalled();
  });

  it('highlights nothing and ignores Enter while results are still loading', () => {
    mockHookState.isLoading = true;
    try {
      const { container } = render(
        <SearchPalette open={true} onClose={onClose} />,
      );
      fireEvent.keyDown(window, { key: 'Enter' });
      expect(mockNavigateTo).not.toHaveBeenCalled();
      expect(container.querySelector('[aria-selected="true"]')).toBeNull();
    } finally {
      mockHookState.isLoading = false;
    }
  });

  it('clamps ArrowDown at the last result', () => {
    render(<SearchPalette open={true} onClose={onClose} />);
    // 3 total results, pressing down 10 times should clamp to idx 2
    for (let times = 0; times < 10; times++) {
      fireEvent.keyDown(window, { key: 'ArrowDown' });
    }
    fireEvent.keyDown(window, { key: 'Enter' });
    // Should navigate to the last result (Red Rocks venue at idx 2)
    expect(mockNavigateTo).toHaveBeenCalledWith('venue', {
      slug: 'red-rocks',
      matchingEventId: 'ev-1',
    });
  });
});

describe('SearchPalette — artist list', () => {
  beforeEach(() => {
    mockHookState.artistList = [makeArtist()];
  });

  // Order: the artist list, then Shows, then Venues. The list owns index 0.
  it('opens the artist page for the first row, ahead of the shows', () => {
    render(<SearchPalette open onClose={onClose} />);

    // Row 0 is already highlighted on a wide screen.
    fireEvent.keyDown(window, { key: 'Enter' });

    expect(mockNavigateTo).toHaveBeenCalledWith('artistPage', {
      slug: 'radiohead',
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('reaches the event-derived rows after the list', () => {
    render(<SearchPalette open onClose={onClose} />);

    fireEvent.keyDown(window, { key: 'ArrowDown' });
    fireEvent.keyDown(window, { key: 'Enter' });

    expect(mockNavigateTo).toHaveBeenCalledWith(
      'show',
      expect.objectContaining({ name: 'Radiohead' }),
    );
  });

  it('reaches the venue last', () => {
    render(<SearchPalette open onClose={onClose} />);

    // 1 list row + 2 shows + 1 venue: three steps from row 0.
    for (let step = 0; step < 3; step++) {
      fireEvent.keyDown(window, { key: 'ArrowDown' });
    }
    fireEvent.keyDown(window, { key: 'Enter' });

    expect(mockNavigateTo).toHaveBeenCalledWith('venue', {
      slug: 'red-rocks',
      matchingEventId: 'ev-1',
    });
  });

  it('drills into the preview on Enter for a MusicBrainz-only row', () => {
    mockHookState.artistList = [
      makeArtist({
        name: 'Clip',
        slug: null,
        mbid: '22222222-2222-4222-8222-222222222222',
        upcomingShowCount: 0,
        nextShow: null,
        hasShows: false,
      }),
    ];
    render(<SearchPalette open onClose={onClose} />);

    fireEvent.keyDown(window, { key: 'Enter' });

    // The preview replaces the list; nothing navigated and nothing closed.
    expect(screen.getByText(/^Results for/)).toBeTruthy();
    expect(screen.getByText('Not on a Denver bill yet.')).toBeTruthy();
    // Focus is on Follow, not the back row above it.
    expect(document.activeElement?.tagName).toBe('BUTTON');
    expect(document.activeElement?.textContent).toBe('Follow');
    expect(mockNavigateTo).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    // The footer reads for the drill-in: follow, and esc back to results.
    expect(screen.getByText('follow')).toBeTruthy();
    expect(screen.getByText('back to results')).toBeTruthy();
    expect(screen.queryByText('navigate')).toBeNull();
  });

  it('opens the page, not the preview, for an act followed in the drill-in', () => {
    mockHookState.artistList = [
      makeArtist({
        name: 'Clip',
        slug: null,
        mbid: '22222222-2222-4222-8222-222222222222',
        upcomingShowCount: 0,
        nextShow: null,
        hasShows: false,
      }),
    ];
    const view = render(<SearchPalette open onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'Enter' });
    // The follow lands inside the drill-in, then Esc steps back to the list.
    createdSlug.value = 'clip';
    view.rerender(<SearchPalette open onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'Escape' });

    fireEvent.keyDown(window, { key: 'Enter' });

    expect(mockNavigateTo).toHaveBeenCalledWith('artistPage', {
      slug: 'clip',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Escape steps back from the preview; a second Escape closes', () => {
    mockHookState.artistList = [
      makeArtist({
        name: 'Clip',
        slug: null,
        mbid: '22222222-2222-4222-8222-222222222222',
        upcomingShowCount: 0,
        nextShow: null,
        hasShows: false,
      }),
    ];
    render(<SearchPalette open onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'Enter' });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText(/^Results for/)).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('SearchPalette — one letter and failure', () => {
  it('keeps the default state and says to keep typing on one letter', () => {
    mockHookState.query = 'r';
    mockHookState.artistResults = [];
    mockHookState.venueResults = [];
    render(<SearchPalette open onClose={onClose} />);
    expect(
      screen.getByText('Keep typing. Two letters start the search.'),
    ).toBeTruthy();
    expect(screen.queryByText('Nobody by that name.')).toBeNull();
  });

  it('shows the failed state with a retry, never "nobody by that name"', () => {
    mockHookState.artistResults = [];
    mockHookState.venueResults = [];
    mockHookState.failed = true;
    render(<SearchPalette open onClose={onClose} />);
    expect(screen.getByText("Search didn't load.")).toBeTruthy();
    expect(screen.queryByText('Nobody by that name.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mockRetry).toHaveBeenCalledTimes(1);
  });
});

// B19: the B+ palette (`07-more-screens/more-r3-palette*`).
describe('SearchPalette — B+ dialog', () => {
  const popular = [
    {
      id: 'ev-1',
      title: 'Show A',
      artist: 'Vince Staples',
      date: '2027-06-01',
      imageUrl: null,
      artistPhotoUrl: null,
      ticketPriceMin: '160',
      watcherCount: 9,
      venue: { name: 'The Fillmore Auditorium', slug: 'fillmore' },
      genre: ['hip-hop'],
    },
    {
      id: 'ev-2',
      title: 'Show B',
      artist: 'TOKiMONSTA',
      date: '2027-06-02',
      imageUrl: null,
      artistPhotoUrl: null,
      ticketPriceMin: null,
      watcherCount: 4,
      venue: { name: 'The Church Nightclub', slug: 'the-church' },
      genre: ['electronic'],
    },
  ];

  it('is a named modal dialog', () => {
    render(<SearchPalette open onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Search' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(
      screen.getByRole('combobox', { name: /Search artists or venues/ }),
    ).toBeTruthy();
  });

  it('draws the navigate, open and close hints in the footer', () => {
    render(<SearchPalette open onClose={onClose} />);
    expect(screen.getByText('navigate')).toBeTruthy();
    expect(screen.getByText('open')).toBeTruthy();
    expect(screen.getByText('close')).toBeTruthy();
  });

  it('walks the popular list with the arrows before anything is typed', () => {
    mockHookState.query = '';
    mockHookState.popularEvents = popular;
    render(<SearchPalette open onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(mockNavigateTo).toHaveBeenCalledWith('artist', 'TOKiMONSTA');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes after a popular row is clicked, like a result row', () => {
    mockHookState.query = '';
    mockHookState.popularEvents = popular;
    render(<SearchPalette open onClose={onClose} />);
    fireEvent.click(screen.getByText('Vince Staples'));
    expect(mockNavigateTo).toHaveBeenCalledWith('artist', 'Vince Staples');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps Tab inside the dialog', () => {
    render(<SearchPalette open onClose={onClose} />);
    const dialog = screen.getByRole('dialog');
    const focusable = Array.from(
      dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input'),
    );
    const tail = focusable[focusable.length - 1];
    tail?.focus();
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(focusable[0]);
  });

  it('pulls focus back in when Tab is pressed from outside', () => {
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    try {
      render(<SearchPalette open onClose={onClose} />);
      outside.focus();
      fireEvent.keyDown(window, { key: 'Tab' });
      expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(
        true,
      );
    } finally {
      outside.remove();
    }
  });

  it('returns focus to the control that opened it', () => {
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    try {
      trigger.focus();
      const { rerender } = render(<SearchPalette open onClose={onClose} />);
      screen.getByRole('combobox').focus();
      rerender(<SearchPalette open={false} onClose={onClose} />);
      expect(document.activeElement).toBe(trigger);
    } finally {
      trigger.remove();
    }
  });

  it('lights the typed query inside a result name', () => {
    render(<SearchPalette open onClose={onClose} />);
    const lit = screen.getByText('Radio');
    expect(lit.getAttribute('style')).toContain('var(--signal)');
  });

  it('becomes a full-screen search with a back button at phone width', () => {
    stubMatchMedia(true);
    render(<SearchPalette open onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('navigate')).toBeNull();
  });
});
