// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import type { EventListPage } from './events-api';

const COPY = ADMIN_COPY.eventsList;
const RED_ROCKS = '0b9c4f3e-1d2a-4c5b-8e7f-a1b2c3d4e5f6';
const BLUEBIRD = '7f6e5d4c-3b2a-4190-8f7e-6d5c4b3a2910';
const OGDEN = '3c2b1a09-8f7e-4d6c-9b5a-4e3d2c1b0a98';

const mockReplace = vi.fn();
let mockSearch = '';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: mockReplace }),
  useSearchParams: () => new URLSearchParams(mockSearch),
}));

// A stable token getter: a new one each render would rebuild the API and
// reload forever.
const getToken = vi.fn(async () => 'token');
vi.mock('@clerk/nextjs', () => ({ useAuth: () => ({ getToken }) }));

// Faceted, as the API sends them: the venues and the statuses each add up to
// the 1,204 rows the filters allow. `all` (the side and the search) differs
// on purpose, so a picker that offered it with nothing ticked would fail.
const page: EventListPage = {
  rows: [],
  total: 1204,
  counts: {
    all: 1300,
    noPrice: 214,
    hidden: 4,
    byStatus: {
      available: 1047,
      soldout: 142,
      postponed: 6,
      cancelled: 9,
      delisted: 0,
      played: 0,
    },
    byVenue: [
      { venueId: OGDEN, name: 'Ogden Theatre', slug: 'og', total: 1053 },
      { venueId: BLUEBIRD, name: 'Bluebird Theater', slug: 'bb', total: 63 },
      { venueId: RED_ROCKS, name: 'Red Rocks', slug: 'rr', total: 88 },
    ],
  },
};
const list = vi.fn(async () => page);
const hide = vi.fn(async (_id: string) => undefined);
const approveReports = vi.fn(async () => false);
const setApproveReports = vi.fn(async (_on: boolean) => undefined);
// One object, as the memoised API is: a new one each render would reload.
const mockApi = { list, hide, approveReports, setApproveReports };
vi.mock('./events-api', () => ({ eventsListApi: () => mockApi }));

import { EVENTS_PAGE_SIZE, EventsClient } from './EventsClient';

beforeEach(() => {
  mockSearch = '';
  mockReplace.mockClear();
  // `useIsPhone` reads matchMedia, which jsdom does not ship.
  window.matchMedia = vi.fn().mockImplementation(() => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});
afterEach(cleanup);

const lastHref = () => mockReplace.mock.calls.at(-1)?.[0];

describe('EventsClient show report approval', () => {
  it('saves the switch, and puts it back when the save fails', async () => {
    render(<EventsClient />);
    const toggle = await screen.findByRole('switch', {
      name: COPY.approve.label,
    });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(toggle);
    expect(setApproveReports).toHaveBeenCalledWith(true);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));

    setApproveReports.mockRejectedValueOnce(new Error('500'));
    fireEvent.click(toggle);
    expect(
      await screen.findByText(COPY.approve.saveFailed),
    ).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-checked', 'true');
  });

  it('leaves the switch off Past', async () => {
    mockSearch = 'when=past';
    render(<EventsClient />);
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(screen.queryByRole('switch')).toBeNull();
  });
});

describe('EventsClient filters', () => {
  it('toggles No price and Hidden through the URL', async () => {
    render(<EventsClient />);
    const noPrice = await screen.findByRole('button', { name: /No price/ });
    expect(noPrice).toHaveTextContent('214');
    expect(noPrice).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(noPrice);
    expect(lastHref()).toBe('/admin/events?noPrice=1');
    cleanup();

    mockSearch = 'noPrice=1&hidden=1';
    render(<EventsClient />);
    const hidden = await screen.findByRole('button', { name: /Hidden/ });
    expect(hidden).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(hidden);
    expect(lastHref()).toBe('/admin/events?noPrice=1');
  });

  it('ticks statuses and applies them with Show N', async () => {
    render(<EventsClient />);
    fireEvent.click(await screen.findByTestId('status-filter-chip'));
    const popover = screen.getByTestId('status-filter');
    // `06/status-filter` draws Moved between Cancelled and No longer listed.
    expect(within(popover).getByText('Moved')).toBeInTheDocument();
    expect(
      within(popover).getByRole('button', { name: 'Show 1,204' }),
    ).toBeInTheDocument();
    fireEvent.click(within(popover).getByLabelText(/Postponed/));
    fireEvent.click(within(popover).getByLabelText(/Cancelled/));
    fireEvent.click(within(popover).getByRole('button', { name: 'Show 15' }));
    expect(lastHref()).toBe('/admin/events?statuses=postponed%2Ccancelled');
    expect(screen.queryByTestId('status-filter')).toBeNull();
  });

  it('offers the rows the other filters allow when no venue is ticked', async () => {
    mockSearch = 'statuses=postponed,cancelled';
    list.mockResolvedValueOnce({
      ...page,
      total: 15,
      counts: {
        ...page.counts,
        byVenue: [
          { ...page.counts.byVenue[1]!, total: 6 },
          { ...page.counts.byVenue[2]!, total: 9 },
        ],
      },
    });
    render(<EventsClient />);
    fireEvent.click(await screen.findByTestId('venue-filter-chip'));
    const popover = screen.getByTestId('venue-filter');
    // Not the 1,204 on the side: the status filter is on.
    expect(
      within(popover).getByRole('button', { name: 'Show 15' }),
    ).toBeInTheDocument();
    fireEvent.click(within(popover).getByLabelText(/Red Rocks/));
    expect(
      within(popover).getByRole('button', { name: 'Show 9' }),
    ).toBeInTheDocument();
  });

  it('holds Show N while counts for other filters reload, with ticks still editable', async () => {
    const { rerender } = render(<EventsClient />);
    await screen.findByTestId('venue-filter-chip');
    let resolve: (value: EventListPage) => void = () => undefined;
    list.mockReturnValueOnce(
      new Promise<EventListPage>((done) => {
        resolve = done;
      }),
    );
    mockSearch = 'statuses=postponed';
    rerender(<EventsClient />);
    fireEvent.click(screen.getByTestId('venue-filter-chip'));
    const popover = screen.getByTestId('venue-filter');
    const show = within(popover).getByRole('button', { name: /^Show / });
    expect(show).toBeDisabled();
    const box = within(popover).getByLabelText(/Red Rocks/);
    fireEvent.click(box);
    expect(box).toBeChecked();

    await act(async () => resolve(page));
    await waitFor(() => expect(show).toBeEnabled());
  });

  it('keeps a ticked venue listed at 0 when the search drops it', async () => {
    mockSearch = `venueIds=${RED_ROCKS}`;
    const { rerender } = render(<EventsClient />);
    await screen.findByTestId('venue-filter-chip');
    list.mockResolvedValueOnce({
      ...page,
      counts: { ...page.counts, all: 63, byVenue: [page.counts.byVenue[1]!] },
    });
    mockSearch = `venueIds=${RED_ROCKS}&q=blue`;
    rerender(<EventsClient />);
    await screen.findByText(COPY.subtitle(63));
    fireEvent.click(screen.getByTestId('venue-filter-chip'));
    const box = within(screen.getByTestId('venue-filter')).getByLabelText(
      /Red Rocks/,
    );
    expect(box).toBeChecked();
    expect(box.closest('label')).toHaveTextContent(/0$/);
  });

  it('lists venues by count with a working search, and Clear unticks', async () => {
    mockSearch = `venueIds=${RED_ROCKS}`;
    render(<EventsClient />);
    const chip = await screen.findByTestId('venue-filter-chip');
    // The pick replaces the words (`04/filter-chips-picked`).
    await waitFor(() => expect(chip).toHaveTextContent('Red Rocks'));
    expect(chip).not.toHaveTextContent(COPY.anyVenue);
    fireEvent.click(chip);
    const popover = screen.getByTestId('venue-filter');
    // Sorted by count, most first, whatever order the API sent.
    const text = popover.textContent ?? '';
    expect(text.indexOf('Red Rocks')).toBeLessThan(
      text.indexOf('Bluebird Theater'),
    );
    expect(within(popover).getByText('63')).toBeInTheDocument();
    expect(within(popover).getByLabelText(/Red Rocks/)).toBeChecked();
    expect(
      within(popover).getByRole('button', { name: 'Show 88' }),
    ).toBeInTheDocument();

    fireEvent.change(within(popover).getByLabelText(COPY.findVenue), {
      target: { value: 'blue' },
    });
    expect(within(popover).getAllByRole('checkbox')).toHaveLength(1);

    fireEvent.click(within(popover).getByRole('button', { name: COPY.clear }));
    fireEvent.click(
      within(popover).getByRole('button', { name: 'Show 1,204' }),
    );
    expect(lastHref()).toBe('/admin/events');
  });

  it('shows the first venue picked and how many more, and × clears them', async () => {
    mockSearch = `venueIds=${RED_ROCKS},${BLUEBIRD}`;
    render(<EventsClient />);
    const chip = await screen.findByTestId('venue-filter-chip');
    await waitFor(() =>
      expect(chip).toHaveTextContent(COPY.venuesPicked('Red Rocks', 1)),
    );
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: COPY.clearVenues }));
    expect(lastHref()).toBe('/admin/events');
    expect(screen.queryByTestId('venue-filter')).toBeNull();
  });

  it('shows a single status as its chip, and two or more as a count', async () => {
    mockSearch = 'statuses=soldout';
    render(<EventsClient />);
    const chip = await screen.findByTestId('status-filter-chip');
    expect(chip).toHaveTextContent(COPY.status.soldout);
    expect(chip).not.toHaveTextContent(COPY.anyStatus);
    // The chip itself still opens the menu.
    fireEvent.click(chip);
    expect(screen.getByTestId('status-filter')).toBeInTheDocument();
    cleanup();

    mockSearch = 'statuses=postponed,cancelled';
    render(<EventsClient />);
    expect(await screen.findByTestId('status-filter-chip')).toHaveTextContent(
      COPY.statusesPicked(2),
    );
    fireEvent.click(screen.getByRole('button', { name: COPY.clearStatuses }));
    expect(lastHref()).toBe('/admin/events');
  });

  it('names the filter on a picked chip, and counts from an unnamed first pick', async () => {
    list.mockResolvedValueOnce({
      ...page,
      counts: { ...page.counts, byVenue: [page.counts.byVenue[1]!] },
    });
    // Red Rocks is first and never named; Bluebird is.
    mockSearch = `venueIds=${RED_ROCKS},${BLUEBIRD}`;
    render(<EventsClient />);
    const chip = await screen.findByTestId('venue-filter-chip');
    await waitFor(() =>
      expect(chip).toHaveAccessibleName(
        COPY.venuePickedLabel(COPY.venueCount(2)),
      ),
    );
  });

  it('keeps the count and draws a × on No price and Hidden when on', async () => {
    mockSearch = 'noPrice=1&hidden=1';
    render(<EventsClient />);
    const noPrice = await screen.findByRole('button', { name: /No price/ });
    const hidden = screen.getByRole('button', { name: /Hidden/ });
    expect(noPrice).toHaveAttribute('aria-pressed', 'true');
    expect(noPrice).toHaveTextContent('214');
    expect(hidden).toHaveTextContent('4');
    // The eye is Hidden's alone; both draw the ×.
    expect(hidden.querySelectorAll('svg')).toHaveLength(2);
    expect(noPrice.querySelectorAll('svg')).toHaveLength(1);
  });

  it('counts linked venues no load has named', async () => {
    list.mockResolvedValueOnce({
      ...page,
      counts: { ...page.counts, byVenue: [page.counts.byVenue[1]!] },
    });
    mockSearch = `venueIds=${RED_ROCKS}`;
    render(<EventsClient />);
    expect(await screen.findByTestId('venue-filter-chip')).toHaveTextContent(
      COPY.venueCount(1),
    );
  });

  it('keeps the Upcoming / Past chips on desktop, with no phone toggle', async () => {
    render(<EventsClient />);
    expect(
      await screen.findByRole('button', { name: COPY.when.upcoming }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('button', { name: COPY.when.past }),
    ).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('tabpanel')).toBeNull();
  });

  it('draws Any venue and Any status on Past, but no No price or Hidden (36/past-d)', async () => {
    mockSearch = 'when=past';
    render(<EventsClient />);
    expect(
      await screen.findByRole('button', { name: COPY.when.past }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('venue-filter-chip')).toHaveTextContent(
      COPY.anyVenue,
    );
    expect(screen.getByTestId('status-filter-chip')).toHaveTextContent(
      COPY.anyStatus,
    );
    expect(screen.queryByRole('button', { name: /No price/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Hidden/ })).toBeNull();
  });

  it('lists only past statuses on Past, each picked at once (36/past-status-menu-d)', async () => {
    mockSearch = 'when=past';
    render(<EventsClient />);
    fireEvent.click(await screen.findByTestId('status-filter-chip'));
    const menu = within(screen.getByTestId('status-filter'));
    expect(menu.getByRole('button', { name: COPY.anyStatus })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    for (const status of [
      'played',
      'cancelled',
      'postponed',
      'delisted',
    ] as const)
      expect(
        menu.getByRole('button', { name: COPY.status[status] }),
      ).toHaveAttribute('aria-pressed', 'false');
    expect(menu.queryByText(COPY.status.available)).toBeNull();
    expect(menu.queryByText(COPY.status.soldout)).toBeNull();
    expect(menu.getByText(COPY.pastStatusHint)).toBeInTheDocument();
    // No Show N: a pick applies.
    expect(menu.queryByRole('button', { name: /^Show / })).toBeNull();
    fireEvent.click(menu.getByRole('button', { name: COPY.status.played }));
    expect(lastHref()).toBe('/admin/events?when=past&statuses=played');
    cleanup();

    mockSearch = 'when=past&statuses=played';
    render(<EventsClient />);
    fireEvent.click(await screen.findByTestId('status-filter-chip'));
    const picked = within(screen.getByTestId('status-filter'));
    expect(
      picked.getByRole('button', { name: COPY.status.played }),
    ).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(
      picked.getByRole('button', { name: COPY.status.postponed }),
    );
    expect(lastHref()).toBe(
      '/admin/events?when=past&statuses=played%2Cpostponed',
    );
    fireEvent.click(picked.getByRole('button', { name: COPY.anyStatus }));
    expect(lastHref()).toBe('/admin/events?when=past');
  });

  it('keeps both of two quick past picks made before the URL catches up', async () => {
    mockSearch = 'when=past';
    render(<EventsClient />);
    fireEvent.click(await screen.findByTestId('status-filter-chip'));
    const menu = within(screen.getByTestId('status-filter'));
    // The mocked router never updates the URL, as before a replace lands.
    fireEvent.click(menu.getByRole('button', { name: COPY.status.played }));
    fireEvent.click(menu.getByRole('button', { name: COPY.status.cancelled }));
    expect(lastHref()).toBe(
      '/admin/events?when=past&statuses=played%2Ccancelled',
    );
    // The rows show what was asked for meanwhile.
    expect(
      menu.getByRole('button', { name: COPY.status.played }),
    ).toHaveAttribute('aria-pressed', 'true');
    // Unpicking builds on the latest request too.
    fireEvent.click(menu.getByRole('button', { name: COPY.status.played }));
    expect(lastHref()).toBe('/admin/events?when=past&statuses=cancelled');
  });

  it('labels two or more past statuses as a count, as Upcoming does', async () => {
    mockSearch = 'when=past&statuses=played,cancelled';
    render(<EventsClient />);
    expect(await screen.findByTestId('status-filter-chip')).toHaveTextContent(
      COPY.statusesPicked(2),
    );
  });

  it('ends Past with the dates shown, newest first, and Load older (36/past-d)', async () => {
    mockSearch = 'when=past';
    const pastRow = (id: string, date: string) => ({
      id,
      title: id,
      date,
      venueName: 'Red Rocks',
      venueSlug: 'red-rocks',
      venueUrl: null,
      status: 'played' as const,
      hidden: false,
      manual: false,
      hiddenReason: null,
      priceMin: null,
      priceMax: null,
      watchingCount: 0,
      wentCount: 2,
    });
    list.mockResolvedValueOnce({
      ...page,
      rows: [pastRow('evt-a', '2026-11-08'), pastRow('evt-b', '2026-11-04')],
      total: 40,
    });
    render(<EventsClient />);
    const footer = await screen.findByTestId('events-load-more');
    expect(footer).toHaveTextContent(
      `${COPY.pastShowing('Nov 4–8')}${COPY.separator}${COPY.loadOlder}`,
    );
    const older = within(footer).getByRole('button', { name: COPY.loadOlder });
    list.mockClear();
    fireEvent.click(older);
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
    expect(list.mock.calls[0]).toEqual([
      expect.objectContaining({ when: 'past' }),
      2,
      EVENTS_PAGE_SIZE,
    ]);
  });
});

describe('EventsClient row ⋯', () => {
  it('hides a show from its ⋯, then reloads the list', async () => {
    const HIDE = ADMIN_COPY.eventEdit.hide;
    list.mockResolvedValue({
      ...page,
      rows: [
        {
          id: 'evt-1',
          title: 'Marian Hill',
          date: '2026-11-13',
          venueName: 'Bluebird Theater',
          venueSlug: 'bb',
          venueUrl: null,
          status: 'available',
          hidden: false,
          manual: false,
          hiddenReason: null,
          priceMin: '44.00',
          priceMax: null,
          watchingCount: 18,
          wentCount: null,
        },
      ],
      total: 1,
    });
    render(<EventsClient />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: COPY.menu.label('Marian Hill'),
      }),
    );
    fireEvent.click(
      screen.getByRole('menuitem', { name: new RegExp(HIDE.menu) }),
    );
    const loads = list.mock.calls.length;
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: new RegExp(HIDE.confirm),
      }),
    );
    await waitFor(() => expect(hide).toHaveBeenCalledWith('evt-1'));
    await waitFor(() => expect(list.mock.calls.length).toBe(loads + 1));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    list.mockResolvedValue(page);
  });
});

describe('EventsClient on the phone (36/past-m)', () => {
  beforeEach(() => {
    window.matchMedia = vi.fn().mockImplementation(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  });

  it('swaps the Upcoming / Past chips for a two-part toggle above search', async () => {
    render(<EventsClient />);
    const toggle = await screen.findByRole('tablist', {
      name: COPY.whenLabel,
    });
    const upcoming = within(toggle).getByRole('tab', {
      name: COPY.when.upcoming,
    });
    expect(upcoming).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.queryByRole('button', { name: COPY.when.upcoming }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: COPY.when.past })).toBeNull();
    // Drawn above search, and the list is the panel both tabs control.
    const search = screen.getByRole('searchbox', { name: COPY.search });
    expect(
      toggle.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const panel = screen.getByRole('tabpanel');
    expect(upcoming).toHaveAttribute('aria-controls', panel.id);
    expect(panel).toHaveAttribute('aria-labelledby', upcoming.id);
    // Upcoming keeps its filter chips under search.
    expect(
      await screen.findByRole('button', { name: /No price/ }),
    ).toBeInTheDocument();

    fireEvent.click(within(toggle).getByRole('tab', { name: COPY.when.past }));
    expect(lastHref()).toBe('/admin/events?when=past');
  });

  it('draws the toggle on Past too, with Past picked', async () => {
    mockSearch = 'when=past';
    render(<EventsClient />);
    const toggle = await screen.findByRole('tablist', {
      name: COPY.whenLabel,
    });
    expect(
      within(toggle).getByRole('tab', { name: COPY.when.past }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByTestId('venue-filter-chip')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /No price/ })).toBeNull();

    fireEvent.click(
      within(toggle).getByRole('tab', { name: COPY.when.upcoming }),
    );
    expect(lastHref()).toBe('/admin/events');
  });

  it('opens Add a show from the chip row (4b#23), full screen', async () => {
    render(<EventsClient />);
    await screen.findByTestId('venue-filter-chip');
    fireEvent.click(
      screen.getByRole('button', { name: ADMIN_COPY.addShow.open }),
    );
    expect(screen.getByTestId('add-show-mock')).toHaveAttribute(
      'data-phone',
      'true',
    );
  });

  it('still opens Add a show when the first load fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    list.mockRejectedValue(new Error('down'));
    try {
      render(<EventsClient />);
      fireEvent.click(
        await screen.findByRole('button', { name: ADMIN_COPY.addShow.open }),
      );
      expect(screen.getByTestId('add-show-mock')).toHaveAttribute(
        'data-phone',
        'true',
      );
    } finally {
      list.mockImplementation(async () => page);
      vi.mocked(console.error).mockRestore();
    }
  });
});

describe('EventsClient Add a show (06/events)', () => {
  it('opens the panel from the header button and closes it again', async () => {
    render(<EventsClient />);
    fireEvent.click(
      await screen.findByRole('button', { name: ADMIN_COPY.addShow.open }),
    );
    expect(screen.getByTestId('add-show-mock')).toHaveAttribute(
      'data-phone',
      'false',
    );
    fireEvent.click(screen.getByRole('button', { name: 'close add show' }));
    expect(screen.queryByTestId('add-show-mock')).toBeNull();
  });
});

vi.mock('../add/AddShow', () => ({
  AddShow: ({ phone, onClose }: { phone: boolean; onClose: () => void }) => (
    <div data-testid="add-show-mock" data-phone={String(phone)}>
      <button type="button" onClick={onClose}>
        close add show
      </button>
    </div>
  ),
}));
