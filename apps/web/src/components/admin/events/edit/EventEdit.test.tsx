// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import type * as AddShowApi from '../add/add-show-api';
import type { GetToken } from '../../invite-codes/codes-api';
import type { EventDetail } from './event-detail';

const push = vi.fn();
const refresh = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh, replace: vi.fn() }),
  usePathname: () => '/admin/events/evt-1/edit',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: () => Promise.resolve('token') }),
}));
const patch = vi.fn();
const post = vi.fn();
const put = vi.fn();
const del = vi.fn();
vi.mock('@/lib/api', () => ({
  apiClient: {
    patch: (...args: unknown[]) => patch(...args),
    post: (...args: unknown[]) => post(...args),
    put: (...args: unknown[]) => put(...args),
    delete: (...args: unknown[]) => del(...args),
  },
  // The lineup's artist search (add-show-api); no test types into it.
  adminFetch: vi.fn(),
  ApiError: class ApiError extends Error {
    constructor(
      public status: number,
      message: string,
      public code?: string,
      public zodIssues?: unknown,
      public reason?: string,
      public field?: string,
      public body?: unknown,
    ) {
      super(message);
    }
  },
}));
const { ApiError } = await import('@/lib/api');
vi.mock('../merge/MergePanel', () => ({
  MergePanel: ({ current }: { current: { id: string } }) => (
    <div data-testid="merge-panel" data-current={current.id} />
  ),
}));
// The Venue picker's list (Add a show's loader); the artist search stays real.
const LARIMER = 'ven-larimer';
const GLOBE = 'ven-globe';
const VENUES = [
  { id: LARIMER, name: 'Larimer Lounge', slug: 'larimer-lounge', active: true },
  { id: GLOBE, name: 'Globe Hall', slug: 'globe-hall', active: true },
];
const venues = vi.fn(async () => VENUES);
vi.mock('../add/add-show-api', async (importOriginal) => {
  const actual = await importOriginal<typeof AddShowApi>();
  return {
    ...actual,
    addShowApi: (getToken: GetToken) => ({
      ...actual.addShowApi(getToken),
      venues: () => venues(),
    }),
  };
});

import { EventEdit } from './EventEdit';

const COPY = ADMIN_COPY.eventEdit;

const DETAIL: EventDetail = {
  id: 'evt-1',
  title: 'Six Foot Blonde w/ The Man is Dead',
  artist: 'Six Foot Blonde',
  date: '2026-11-14',
  doorsTime: '18:00:00',
  showTime: '19:00:00',
  venueId: LARIMER,
  venueName: 'Larimer Lounge',
  venueSlug: 'larimer-lounge',
  status: 'available',
  hidden: false,
  hiddenReason: null,
  watchingCount: 4,
  wentCount: 18,
  isSoldOut: false,
  priceMin: '12.00',
  priceMax: null,
  submittedPriceCount: 2,
  priceRetrievedAt: '2026-11-10T18:00:00.000Z',
  ticketUrl: 'https://www.larimerlounge.com/events/1',
  eventUrl: 'https://larimer.example/shows/1',
  venueWebsiteUrl: 'https://larimer.example',
  mySubmission: null,
  extractionStrategy: 'structured_data',
  firstSeenAt: '2026-09-30T18:00:00.000Z',
  lastSeenAt: '2026-11-10T18:00:00.000Z',
  delistedAt: null,
  venueUrl: 'https://larimer.example/shows/1',
  tourName: null,
  soldOutRecord: null,
  lineup: [],
  manual: false,
  moved: null,
};

// `useIsPhone` reads matchMedia, which jsdom does not ship.
const setPhone = (matches: boolean) => {
  window.matchMedia = vi.fn().mockImplementation(() => ({
    matches,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
};

beforeEach(() => {
  setPhone(false);
  patch.mockReset();
  post.mockReset();
  put.mockReset();
  del.mockReset();
  push.mockReset();
  refresh.mockReset();
  venues.mockClear();
});
afterEach(cleanup);

const titleInput = () =>
  screen.getByLabelText(COPY.show.titleField) as HTMLInputElement;

const SOLD = COPY.soldOut;

/** With Sold out picked: pick how, Save, and press the confirm's Mark sold out. */
const markSoldOut = () => {
  fireEvent.click(screen.getByLabelText(SOLD.methods.venue_site));
  fireEvent.click(screen.getByTestId('event-edit-save'));
  fireEvent.click(screen.getByRole('button', { name: SOLD.confirm }));
};

/** Once the venues are in, opens the Venue picker and picks `name`. */
const pickVenue = async (name: string) => {
  const trigger = screen.getByLabelText(COPY.show.venue);
  await waitFor(() => {
    expect(trigger).not.toHaveAttribute('aria-busy');
  });
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('option', { name }));
};

describe('EventEdit', () => {
  it('draws the header, the Show card and From the crawl', () => {
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    expect(
      screen.getByRole('heading', { level: 1, name: DETAIL.title }),
    ).toBeInTheDocument();
    // `19/event-edit-hidden-header`: date · venue, no Watching count.
    expect(
      screen.getByText(COPY.meta('Sat Nov 14', 'Larimer Lounge')),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('hidden-tag')).toBeNull();
    expect(
      screen.getByRole('link', { name: COPY.onVenueSite }),
    ).toHaveAttribute('href', DETAIL.venueUrl);
    expect(screen.getByLabelText(COPY.show.venue)).toHaveValue(
      'Larimer Lounge',
    );
    expect(screen.getByLabelText(COPY.show.venue)).toHaveAttribute('readonly');
    // A crawled show still to come: the crawl owns its venue, and says so.
    expect(screen.getByTestId('event-edit-venue-hint')).toHaveTextContent(
      COPY.venue.crawledLocked,
    );
    expect(screen.getByLabelText(COPY.show.venue)).toHaveAttribute(
      'aria-describedby',
      'event-edit-venue-hint',
    );
    expect(venues).not.toHaveBeenCalled();
    // Date and times open their pickers (`04/date-picker-d`, `time-picker-d`).
    expect(screen.getByLabelText(COPY.show.date)).toHaveTextContent(
      'Sat, Nov 14, 2026',
    );
    expect(screen.getByLabelText(COPY.show.doors)).toHaveTextContent('6:00 PM');
    expect(
      screen.getByText(COPY.crawl.sourceValue('Larimer Lounge', 'JSON-LD')),
    ).toBeInTheDocument();
    expect(screen.getByText('Sep 30')).toBeInTheDocument();
    expect(screen.getByText('Nov 10')).toBeInTheDocument();
  });

  it('counts an edit, discards it, and saves the trimmed title', async () => {
    patch.mockResolvedValue({});
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    const save = screen.getByTestId('event-edit-save');
    expect(save).toBeDisabled();

    fireEvent.change(titleInput(), { target: { value: 'Something else' } });
    expect(screen.getByText(COPY.saveBar.unsaved(1))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: COPY.saveBar.discard }));
    expect(titleInput()).toHaveValue(DETAIL.title);

    fireEvent.change(titleInput(), { target: { value: '  New title ' } });
    fireEvent.click(save);
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
        title: 'New title',
      }),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('snaps back and says what is saved when the save fails', async () => {
    patch.mockRejectedValue(new Error('500'));
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.change(titleInput(), { target: { value: 'New title' } });
    fireEvent.click(screen.getByTestId('event-edit-save'));
    // The toast wraps the saved line with its own words, so match a fragment.
    expect(await screen.findByText(/The title is still/)).toBeInTheDocument();
    // The snap-back lands in the render after the toast's.
    await waitFor(() => expect(titleInput()).toHaveValue(DETAIL.title));
  });

  it('names the date passed on a postponed show, never Played', () => {
    render(
      <EventEdit
        detail={{ ...DETAIL, status: 'postponed' }}
        today="2026-11-20"
      />,
    );
    expect(screen.getByTestId('event-edit-meta')).toHaveTextContent(
      COPY.passed.meta('Sat Nov 14', 'Larimer Lounge'),
    );
  });

  it('says why a refused save was refused, with no Try again', async () => {
    patch.mockRejectedValue(new ApiError(409, 'duplicate_show'));
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.change(titleInput(), { target: { value: 'New title' } });
    fireEvent.click(screen.getByTestId('event-edit-save'));
    expect(
      await screen.findByText(
        new RegExp(ADMIN_COPY.events.errors.duplicateShow),
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: ADMIN_COPY.states.saveFailed.tryAgain,
      }),
    ).toBeNull();
  });

  it('opens the merge panel on this listing from the ⋯', () => {
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.click(screen.getByTestId('event-edit-menu'));
    fireEvent.click(screen.getByTestId('event-edit-menu-merge'));
    expect(screen.getByTestId('merge-panel')).toHaveAttribute(
      'data-current',
      DETAIL.id,
    );
  });

  describe('Delete… (E5-b)', () => {
    const DELETE = ADMIN_COPY.eventDelete;
    const MANUAL: EventDetail = { ...DETAIL, manual: true };

    const openAndConfirm = () => {
      fireEvent.click(screen.getByTestId('event-edit-menu'));
      fireEvent.click(screen.getByTestId('event-edit-menu-delete'));
      fireEvent.change(screen.getByLabelText(DELETE.field), {
        target: { value: DETAIL.title },
      });
      fireEvent.click(
        screen.getByRole('button', { name: new RegExp(DELETE.confirm) }),
      );
    };

    it('is not offered on a crawled show', () => {
      render(<EventEdit detail={DETAIL} today="2026-11-13" />);
      fireEvent.click(screen.getByTestId('event-edit-menu'));
      expect(screen.queryByTestId('event-edit-menu-delete')).toBeNull();
    });

    it.each([false, true])(
      'DELETEs a manual show and goes back to the Events list (phone: %s)',
      async (phone) => {
        setPhone(phone);
        del.mockResolvedValue(undefined);
        render(<EventEdit detail={MANUAL} today="2026-11-13" />);
        openAndConfirm();
        await waitFor(() => {
          expect(push).toHaveBeenCalledWith('/admin/events');
        });
        expect(del).toHaveBeenCalledWith(
          `/v1/admin/events/${DETAIL.id}`,
          'token',
        );
      },
    );

    it('says why on has_dependents and stays on the page', async () => {
      del.mockRejectedValue(
        new ApiError(
          409,
          'has_dependents',
          undefined,
          undefined,
          undefined,
          undefined,
          {
            success: false,
            error: 'has_dependents',
            counts: {
              watchers: 0,
              concerts: 0,
              submittedPrices: 2,
              redirects: 0,
            },
          },
        ),
      );
      render(<EventEdit detail={MANUAL} today="2026-11-13" />);
      openAndConfirm();
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Can’t delete: it has 2 Submitted prices.',
      );
      expect(push).not.toHaveBeenCalled();
    });

    it('says why on not_manual', async () => {
      del.mockRejectedValue(new ApiError(409, 'not_manual'));
      render(<EventEdit detail={MANUAL} today="2026-11-13" />);
      openAndConfirm();
      expect(await screen.findByRole('alert')).toHaveTextContent(
        DELETE.notManual,
      );
    });
  });

  it('stacks on the phone with the short venue link and Doors after Show', () => {
    setPhone(true);
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    expect(
      screen.getByRole('link', { name: COPY.onVenueSitePhone }),
    ).toBeInTheDocument();
    // The phone uses the OS date picker (addendum-5 README).
    expect(screen.getByLabelText(COPY.show.date)).toHaveValue('2026-11-14');
    expect(screen.getByTestId('event-edit-menu')).toBeInTheDocument();
    // Date and Show side by side, as drawn, then Doors.
    // "Show" also names the card, so take the time field by its id.
    const show = document.getElementById('event-edit-show-time');
    const doors = document.getElementById('event-edit-doors');
    if (show === null || doors === null) throw new Error('fields missing');
    expect(
      show.compareDocumentPosition(doors) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('keeps Save off for an empty title', () => {
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.change(titleInput(), { target: { value: '   ' } });
    expect(screen.getByTestId('event-edit-save')).toBeDisabled();
  });
});

describe('EventEdit Status card', () => {
  const pill = (key: string) => screen.getByTestId(`status-pill-${key}`);

  it('drafts Sold out into the Save bar, then marks it sold out', async () => {
    patch.mockResolvedValue({});
    post.mockResolvedValue({});
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    expect(pill('available')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(pill('soldout'));
    expect(pill('soldout')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(COPY.saveBar.unsaved(1))).toBeInTheDocument();
    markSoldOut();
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/v1/admin/events/evt-1/sold-out',
        'token',
        { evidenceMethod: 'venue_site' },
      ),
    );
    expect(patch).not.toHaveBeenCalled();
  });

  it('puts a postponed, sold-out show back on sale', async () => {
    patch.mockResolvedValue({});
    post.mockResolvedValue({});
    render(
      <EventEdit
        detail={{ ...DETAIL, status: 'postponed', isSoldOut: true }}
        today="2026-11-13"
      />,
    );
    fireEvent.click(pill('available'));
    fireEvent.click(screen.getByTestId('event-edit-save'));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/v1/admin/events/evt-1/available',
        'token',
        {},
      ),
    );
    expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
      status: 'upcoming',
    });
  });

  it('marks a postponed show sold out and back on, and a delisted one too', async () => {
    patch.mockResolvedValue({});
    post.mockResolvedValue({});
    render(
      <EventEdit
        detail={{ ...DETAIL, status: 'postponed' }}
        today="2026-11-13"
      />,
    );
    fireEvent.click(pill('soldout'));
    markSoldOut();
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/v1/admin/events/evt-1/sold-out',
        'token',
        { evidenceMethod: 'venue_site' },
      ),
    );
    expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
      status: 'upcoming',
    });
    cleanup();
    patch.mockClear();
    render(
      <EventEdit
        detail={{
          ...DETAIL,
          status: 'delisted',
          delistedAt: '2026-11-10T09:00:00.000Z',
        }}
        today="2026-11-13"
      />,
    );
    // `04/listed-again`: read-only, then Listed again brings the pills back
    // with the earlier status picked, as an unsaved change.
    expect(screen.getByTestId('status-delisted')).toHaveTextContent(
      COPY.status.delistedSince('Nov 10'),
    );
    expect(screen.queryByTestId('status-pill-available')).toBeNull();
    fireEvent.click(screen.getByTestId('listed-again'));
    expect(pill('available')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('status-listed-back')).toHaveTextContent(
      COPY.status.listedBack(COPY.status.available),
    );
    expect(screen.getByText(COPY.saveBar.unsaved(1))).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('event-edit-save'));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
        status: 'upcoming',
      }),
    );
  });

  it('refreshes after a partial save, so the page shows what landed', async () => {
    patch.mockResolvedValue({});
    post.mockRejectedValue(new Error('500'));
    render(
      <EventEdit
        detail={{ ...DETAIL, status: 'postponed' }}
        today="2026-11-13"
      />,
    );
    fireEvent.click(pill('soldout'));
    markSoldOut();
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(await screen.findByText(/The status is still/)).toBeInTheDocument();
  });

  it('confirms Postponed in a dialog, with no new date yet', async () => {
    patch.mockResolvedValue({});
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.click(pill('postponed'));
    fireEvent.click(
      screen.getByRole('button', { name: COPY.postponed.confirm }),
    );
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
        status: 'postponed',
      }),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('moves a postponed show to a New date, and waits for a real change', async () => {
    patch.mockResolvedValue({});
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.click(pill('postponed'));
    fireEvent.click(
      screen.getByRole('button', { name: COPY.postponed.newDate }),
    );
    const confirm = screen.getByRole('button', {
      name: COPY.postponed.confirm,
    });
    // The same day and time is no new date.
    expect(confirm).toBeDisabled();
    fireEvent.click(document.getElementById('postponed-date') as HTMLElement);
    fireEvent.click(screen.getByRole('button', { name: 'Fri, Nov 20, 2026' }));
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
        status: 'postponed',
        date: '2026-11-20',
        showTime: '19:00:00',
      }),
    );
  });

  it('edits the date on the Show card, and keeps a past show’s in the past', async () => {
    patch.mockResolvedValue({});
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    // The field is named by its label, not the date it shows.
    fireEvent.click(screen.getByLabelText(COPY.show.date));
    fireEvent.click(screen.getByRole('button', { name: 'Sun, Nov 15, 2026' }));
    expect(screen.getByText(COPY.saveBar.unsaved(1))).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('event-edit-save'));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
        date: '2026-11-15',
      }),
    );
    cleanup();
    patch.mockClear();
    render(<EventEdit detail={DETAIL} today="2026-11-20" />);
    fireEvent.click(screen.getByLabelText(COPY.show.date));
    // A played show's correction stays before today: the API refuses later.
    expect(
      screen.getByRole('button', { name: 'Fri, Nov 20, 2026' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: COPY.pickers.today }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Thu, Nov 12, 2026' }));
    fireEvent.click(screen.getByTestId('event-edit-save'));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
        date: '2026-11-12',
      }),
    );
  });

  it('keeps the Postponed dialog open and says so when it fails', async () => {
    patch.mockRejectedValue(new Error('500'));
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.click(pill('postponed'));
    fireEvent.click(
      screen.getByRole('button', { name: COPY.postponed.confirm }),
    );
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: COPY.postponed.confirm }),
    ).toBeInTheDocument();
  });

  it('hides from the toggle through the dialog, and from the ⋯', async () => {
    patch.mockResolvedValue({});
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.click(screen.getByRole('switch', { name: COPY.status.hide }));
    expect(
      screen.getByText(COPY.hide.body(DETAIL.artist, 4)),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: COPY.hide.confirm }));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
        hiddenFromConsumer: true,
      }),
    );
    cleanup();
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.click(screen.getByTestId('event-edit-menu'));
    fireEvent.click(screen.getByTestId('event-edit-menu-hide'));
    expect(screen.getByText(COPY.hide.foot)).toBeInTheDocument();
  });

  it('tags a hidden show in the header with the list tag, not a second chip', () => {
    render(
      <EventEdit
        detail={{ ...DETAIL, hidden: true, hiddenReason: 'unsure' }}
        today="2026-11-13"
      />,
    );
    const tag = screen.getByTestId('hidden-tag');
    expect(tag).toHaveTextContent(ADMIN_COPY.eventsList.hiddenTag.unsure);
    // Addendum 6 item 21: 10px in --fg-muted, the eye the same colour.
    expect(tag.style.color).toBe('var(--fg-muted)');
    // The old second chip ("Hidden: unsure") is gone.
    expect(screen.queryByText(/^Hidden: unsure$/)).toBeNull();
  });

  it('puts the meta under the title and the chips below it on the phone, in reading order', () => {
    setPhone(true);
    render(
      <EventEdit
        detail={{ ...DETAIL, hidden: true, hiddenReason: 'admin' }}
        today="2026-11-13"
      />,
    );
    const meta = screen.getByTestId('event-edit-meta');
    const tag = screen.getByTestId('hidden-tag');
    expect(meta).toHaveTextContent(COPY.meta('Sat Nov 14', 'Larimer Lounge'));
    expect(meta.style.fontSize).toBe('12.5px');
    expect(
      meta.compareDocumentPosition(tag) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByText(/Watching/)).toBeNull();
  });

  it('names a show with no venue by its date alone', () => {
    render(
      <EventEdit detail={{ ...DETAIL, venueName: null }} today="2026-11-13" />,
    );
    expect(screen.getByText(COPY.meta('Sat Nov 14', null))).toBeInTheDocument();
  });

  it('shows a hidden show again at once, with no dialog', async () => {
    patch.mockResolvedValue({});
    render(
      <EventEdit
        detail={{ ...DETAIL, hidden: true, hiddenReason: 'admin' }}
        today="2026-11-13"
      />,
    );
    fireEvent.click(screen.getByRole('switch', { name: COPY.status.hide }));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
        hiddenFromConsumer: false,
      }),
    );
  });

  it('confirms Cancelled in a dialog and sends the status alone', async () => {
    patch.mockResolvedValue({});
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.click(pill('cancelled'));
    expect(screen.getByTestId('cancelled-fan-preview')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: COPY.cancelled.confirm }),
    );
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
        status: 'cancelled',
      }),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('names a delisted show, and reads a past one only', () => {
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    cleanup();
    render(
      <EventEdit
        detail={{ ...DETAIL, status: 'delisted' }}
        today="2026-11-13"
      />,
    );
    expect(screen.getByTestId('status-delisted')).toHaveTextContent(
      COPY.status.delisted,
    );
    cleanup();
    render(
      <EventEdit detail={{ ...DETAIL, status: 'played' }} today="2026-11-20" />,
    );
    expect(screen.queryByTestId('status-pill-soldout')).toBeNull();
    expect(screen.getByTestId('status-past')).toHaveTextContent(
      `Sat Nov 14 · ${COPY.past.went(18)}`,
    );
    expect(screen.getByText(COPY.past.noStatus('played'))).toBeInTheDocument();
    // Hide from site still works on a past show.
    expect(
      screen.getByRole('switch', { name: COPY.status.hide }),
    ).toBeInTheDocument();
  });
});

describe('EventEdit past show (B+ addendum 6 item 36)', () => {
  const PLAYED: EventDetail = { ...DETAIL, status: 'played' };

  it('banners a played show and corrects its title, times and date', async () => {
    patch.mockResolvedValue({});
    render(<EventEdit detail={PLAYED} today="2026-11-20" />);
    expect(screen.getByTestId('event-edit-banner')).toHaveTextContent(
      COPY.past.banner,
    );
    // The Save bar waits for a change.
    expect(screen.queryByTestId('event-edit-save-bar')).toBeNull();
    expect(titleInput()).not.toHaveAttribute('readonly');
    // A played show's venue takes a correction through the picker (E2-D).
    expect(screen.getByLabelText(COPY.show.venue)).toHaveAttribute(
      'aria-haspopup',
      'listbox',
    );
    fireEvent.change(titleInput(), { target: { value: 'Six Foot Blonde' } });
    fireEvent.click(screen.getByLabelText(COPY.show.doors));
    fireEvent.click(screen.getByRole('option', { name: '7:30 PM' }));
    expect(screen.getByText(COPY.saveBar.unsaved(2))).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('event-edit-save'));
    // Only the corrections the API takes on a past show.
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
        title: 'Six Foot Blonde',
        doorsTime: '19:30:00',
      }),
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('reads a played show’s price as a record', () => {
    render(<EventEdit detail={PLAYED} today="2026-11-20" />);
    expect(screen.queryByTestId('event-edit-price-edit')).toBeNull();
    expect(screen.getByText(COPY.past.priceRecord)).toBeInTheDocument();
  });

  it('says a refused correction in the past-locked words', async () => {
    patch.mockRejectedValue(new ApiError(409, 'past_locked'));
    render(<EventEdit detail={PLAYED} today="2026-11-20" />);
    fireEvent.change(titleInput(), { target: { value: 'Other' } });
    fireEvent.click(screen.getByTestId('event-edit-save'));
    expect(
      await screen.findByText(new RegExp(ADMIN_COPY.events.errors.pastLocked)),
    ).toBeInTheDocument();
  });

  it('stacks banner, Show, Status, Price on the phone, with a one-row Save bar', () => {
    setPhone(true);
    render(<EventEdit detail={PLAYED} today="2026-11-20" />);
    const order = [
      'event-edit-banner',
      'event-edit-show',
      'event-edit-status',
      'event-edit-price',
    ].map((id) => screen.getByTestId(id));
    order.slice(1).forEach((card, i) => {
      const before = order[i];
      if (before === undefined) throw new Error('missing card');
      expect(
        before.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });
    fireEvent.change(titleInput(), { target: { value: 'Other' } });
    // `36/past-show-m`: count, Discard and Save in one row.
    expect(screen.getByTestId('event-edit-save-bar').style.flexDirection).toBe(
      'row',
    );
    expect(screen.getByText(COPY.saveBar.unsaved(1))).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: COPY.saveBar.discard }),
    ).toBeInTheDocument();
  });

  it('words a past cancelled show as in the past, not played', () => {
    render(
      <EventEdit
        detail={{ ...DETAIL, status: 'cancelled' }}
        today="2026-11-20"
      />,
    );
    expect(screen.getByTestId('event-edit-banner')).toHaveTextContent(
      COPY.past.bannerNotPlayed,
    );
    expect(
      screen.getByText(COPY.past.noStatus('cancelled')),
    ).toBeInTheDocument();
    expect(screen.queryByText(COPY.past.banner)).toBeNull();
    expect(screen.queryByText(COPY.past.noStatus('played'))).toBeNull();
  });

  it('words a past delisted show as in the past, not played', () => {
    render(
      <EventEdit
        detail={{ ...DETAIL, status: 'delisted' }}
        today="2026-11-20"
      />,
    );
    expect(screen.getByTestId('event-edit-banner')).toHaveTextContent(
      COPY.past.bannerNotPlayed,
    );
    expect(
      screen.getByText(COPY.past.noStatus('delisted')),
    ).toBeInTheDocument();
    // A past show never offers Listed again: the pills are gone.
    expect(screen.queryByTestId('listed-again')).toBeNull();
  });

  it('holds a passed postponed show’s sale pills until it has a new date', async () => {
    patch.mockResolvedValue({});
    post.mockResolvedValue({});
    render(
      <EventEdit
        detail={{ ...DETAIL, status: 'postponed', isSoldOut: true }}
        today="2026-11-20"
      />,
    );
    const available = screen.getByTestId('status-pill-available');
    const soldout = screen.getByTestId('status-pill-soldout');
    expect(available).toHaveAttribute('aria-disabled', 'true');
    expect(soldout).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(available);
    fireEvent.click(soldout);
    // Nothing drafted: no Save, no status write, no sold-out call.
    expect(screen.getByTestId('event-edit-save')).toBeDisabled();
    // A title fix saves alone, with no status and no sale endpoint.
    fireEvent.change(titleInput(), { target: { value: 'Other' } });
    fireEvent.click(screen.getByTestId('event-edit-save'));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
        title: 'Other',
      }),
    );
    expect(post).not.toHaveBeenCalled();
    // A new date frees them.
    fireEvent.click(screen.getByLabelText(COPY.passed.newDate));
    fireEvent.click(screen.getByRole('button', { name: 'Fri, Nov 27, 2026' }));
    expect(screen.getByTestId('status-pill-available')).not.toHaveAttribute(
      'aria-disabled',
    );
  });

  it('moves a passed show to its new date before marking it sold out', async () => {
    // The PATCH holds until released, so the order is proven, not assumed.
    let release: (value: unknown) => void = () => undefined;
    patch.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    post.mockResolvedValue({});
    render(
      <EventEdit
        detail={{ ...DETAIL, status: 'postponed' }}
        today="2026-11-20"
      />,
    );
    fireEvent.click(screen.getByLabelText(COPY.passed.newDate));
    fireEvent.click(screen.getByRole('button', { name: 'Fri, Nov 27, 2026' }));
    fireEvent.click(screen.getByTestId('status-pill-soldout'));
    markSoldOut();
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith(
        '/v1/admin/events/evt-1',
        'token',
        expect.objectContaining({ date: '2026-11-27' }),
      ),
    );
    // Still a past date until the PATCH lands: no sold-out call yet.
    expect(post).not.toHaveBeenCalled();
    release({});
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/v1/admin/events/evt-1/sold-out',
        'token',
        { evidenceMethod: 'venue_site' },
      ),
    );
    const patchOrder = patch.mock.invocationCallOrder[0] ?? Infinity;
    const postOrder = post.mock.invocationCallOrder[0] ?? -Infinity;
    expect(patchOrder).toBeLessThan(postOrder);
  });

  it('never sends a sale write on a played show', async () => {
    patch.mockResolvedValue({});
    render(
      <EventEdit
        detail={{ ...DETAIL, status: 'played', isSoldOut: true }}
        today="2026-11-20"
      />,
    );
    fireEvent.change(titleInput(), { target: { value: 'Other' } });
    fireEvent.click(screen.getByTestId('event-edit-save'));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
        title: 'Other',
      }),
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('keeps a passed postponed show on the upcoming editor, asking for its new date', async () => {
    patch.mockResolvedValue({});
    const passed: EventDetail = { ...DETAIL, status: 'postponed' };
    render(<EventEdit detail={passed} today="2026-11-20" />);
    const banner = screen.getByTestId('event-edit-banner');
    expect(banner).toHaveTextContent(COPY.passed.bannerLead('Sat Nov 14'));
    expect(banner).toHaveTextContent(COPY.passed.bannerBody(4));
    expect(screen.getByLabelText(COPY.passed.originalDate)).toHaveValue(
      'Sat, Nov 14, 2026',
    );
    // The pills stay, Postponed chosen; Save bar as on an upcoming show.
    expect(screen.getByTestId('status-pill-postponed')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('event-edit-save-bar')).toBeInTheDocument();
    expect(screen.getByTestId('event-edit-new-date-hint')).toHaveTextContent(
      COPY.passed.notSet(4),
    );
    const newDate = screen.getByLabelText(COPY.passed.newDate);
    expect(newDate).toHaveTextContent(COPY.passed.pick);
    fireEvent.click(newDate);
    // New date takes future dates only.
    expect(
      screen.getByRole('button', { name: 'Thu, Nov 19, 2026' }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Fri, Nov 27, 2026' }));
    expect(screen.queryByTestId('event-edit-new-date-hint')).toBeNull();
    fireEvent.click(screen.getByTestId('event-edit-save'));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
        date: '2026-11-27',
      }),
    );
  });
});

// B+ addendum 7 §5: `05/tour-name-d`, `05/tour-name-m`, `05/tour-name-states`.
describe('EventEdit Tour name', () => {
  const tourInput = () =>
    screen.getByLabelText(COPY.show.tourName) as HTMLInputElement;

  it('is empty with the None placeholder and the hint, and no dot', () => {
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    expect(tourInput()).toHaveValue('');
    expect(tourInput()).toHaveAttribute('placeholder', COPY.show.tourNameNone);
    expect(tourInput()).toHaveAccessibleDescription(COPY.show.tourNameHint);
    expect(screen.queryByTestId('event-edit-tour-name-dot')).toBeNull();
    expect(screen.getByTestId('event-edit-save')).toBeDisabled();
  });

  it('is filled from what is saved, and the phone header shows it above the title', () => {
    setPhone(true);
    render(
      <EventEdit
        detail={{ ...DETAIL, tourName: 'Jubilee Tour' }}
        today="2026-11-13"
      />,
    );
    expect(tourInput()).toHaveValue('Jubilee Tour');
    expect(screen.queryByTestId('event-edit-tour-name-dot')).toBeNull();
    expect(screen.getByTestId('event-edit-tour-kicker')).toHaveTextContent(
      'Jubilee Tour',
    );
  });

  it('draws no kicker on desktop or with no tour name', () => {
    render(
      <EventEdit
        detail={{ ...DETAIL, tourName: 'Jubilee Tour' }}
        today="2026-11-13"
      />,
    );
    expect(screen.queryByTestId('event-edit-tour-kicker')).toBeNull();
    cleanup();
    setPhone(true);
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    expect(screen.queryByTestId('event-edit-tour-kicker')).toBeNull();
  });

  it('marks a change with the dot, counts it once, and saves it trimmed', async () => {
    patch.mockResolvedValue({});
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.change(tourInput(), { target: { value: '  Jubilee Tour ' } });
    expect(screen.getByTestId('event-edit-tour-name-dot')).toBeInTheDocument();
    expect(screen.getByText(COPY.saveBar.unsaved(1))).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('event-edit-save'));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
        tourName: 'Jubilee Tour',
      }),
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('counts clearing it as a change and saves null, never an empty string', async () => {
    patch.mockResolvedValue({});
    render(
      <EventEdit
        detail={{ ...DETAIL, tourName: 'Jubilee Tour' }}
        today="2026-11-13"
      />,
    );
    fireEvent.change(tourInput(), { target: { value: '   ' } });
    expect(screen.getByTestId('event-edit-tour-name-dot')).toBeInTheDocument();
    expect(screen.getByText(COPY.saveBar.unsaved(1))).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('event-edit-save'));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
        tourName: null,
      }),
    );
  });

  it('discards a change back to what is saved', () => {
    render(
      <EventEdit
        detail={{ ...DETAIL, tourName: 'Jubilee Tour' }}
        today="2026-11-13"
      />,
    );
    fireEvent.change(tourInput(), { target: { value: 'Other Tour' } });
    fireEvent.click(screen.getByRole('button', { name: COPY.saveBar.discard }));
    expect(tourInput()).toHaveValue('Jubilee Tour');
    expect(screen.queryByTestId('event-edit-tour-name-dot')).toBeNull();
  });

  it('says the tour name is unchanged when its save fails', async () => {
    patch.mockRejectedValue(new Error('500'));
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.change(tourInput(), { target: { value: 'Jubilee Tour' } });
    fireEvent.click(screen.getByTestId('event-edit-save'));
    expect(
      await screen.findByText(new RegExp(COPY.saveFailed.savedTour(''))),
    ).toBeInTheDocument();
    // The snap-back lands in the render after the toast's.
    await waitFor(() => expect(tourInput()).toHaveValue(''));
  });
});

// `06/event-edit`, `06/event-edit-mobile`: the lineup as tinted chips.
describe('EventEdit lineup', () => {
  // A crawled bill with two headliners, an Unsure support and a typed name.
  const BILL: EventDetail = {
    ...DETAIL,
    lineup: [
      {
        name: 'Six Foot Blonde',
        role: 'headliner',
        position: 0,
        artistId: 'art-1',
        slug: 'six-foot-blonde',
        unsure: false,
      },
      {
        name: 'Co Headliner',
        role: 'headliner',
        position: 1,
        artistId: 'art-2',
        slug: 'co-headliner',
        unsure: false,
      },
      {
        name: 'The Man is Dead',
        role: 'support',
        position: 0,
        artistId: 'art-3',
        slug: 'the-man-is-dead',
        unsure: true,
      },
      {
        name: 'Opener',
        role: 'support',
        position: 1,
        artistId: null,
        slug: null,
        unsure: false,
      },
    ],
  };
  const chips = () => screen.getAllByTestId('lineup-chip');
  const chipFor = (name: string) => {
    const found = chips().find((chip) => chip.textContent === name);
    if (!found) throw new Error(`no chip for ${name}`);
    return found;
  };
  const SAVED_BILL = [
    { name: 'Six Foot Blonde', role: 'headliner', artistId: 'art-1' },
    { name: 'Co Headliner', role: 'headliner', artistId: 'art-2' },
    { name: 'The Man is Dead', role: 'support', artistId: 'art-3' },
  ];

  it('tints matched cyan and unsure amber, each a link, and a typed name neutral', () => {
    render(<EventEdit detail={BILL} today="2026-11-13" />);
    expect(chips().map((chip) => chip.dataset['tone'])).toEqual([
      'matched',
      'matched',
      'unsure',
      'typed',
    ]);
    expect(chipFor('Six Foot Blonde')).toHaveAttribute(
      'href',
      '/artists/six-foot-blonde',
    );
    // Amber opens the match on Artists.
    expect(chipFor('The Man is Dead')).toHaveAttribute(
      'href',
      '/admin/artists',
    );
    expect(chipFor('Opener').tagName).toBe('SPAN');
    // Both headliners stay headliners, and the match is said, not only
    // tinted; no role tag is drawn.
    expect(chipFor('Co Headliner')).toHaveAttribute(
      'aria-label',
      COPY.show.lineupNewTab(
        COPY.show.lineupChip('Co Headliner', 'Headliner', 'matched'),
      ),
    );
    expect(chipFor('The Man is Dead')).toHaveAttribute(
      'aria-label',
      COPY.show.lineupNewTab(
        COPY.show.lineupChip('The Man is Dead', 'Support', 'unsure'),
      ),
    );
    expect(chipFor('Opener')).toHaveAttribute(
      'aria-label',
      COPY.show.lineupChip('Opener', 'Support', 'typed'),
    );
    expect(screen.queryByText('Headliner')).toBeNull();
    // Desktop draws no × or arrow on a chip.
    expect(chips().some((chip) => chip.querySelector('button'))).toBe(false);
    expect(screen.getByText(COPY.show.lineupHint)).toBeInTheDocument();
  });

  it('keeps a headliner that does not lead the bill when another act changes', async () => {
    put.mockResolvedValue({});
    const [first, second, third, fourth] = BILL.lineup;
    if (!first || !second || !third || !fourth) throw new Error('fixture');
    render(
      <EventEdit
        detail={{ ...BILL, lineup: [first, third, second, fourth] }}
        today="2026-11-13"
      />,
    );
    fireEvent.keyDown(chipFor('Opener'), { key: 'Delete' });
    fireEvent.click(screen.getByTestId('event-edit-save'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0]?.[2]).toEqual({
      lineup: [SAVED_BILL[0], SAVED_BILL[2], SAVED_BILL[1]],
    });
  });

  it('sends a PUT for a reorder alone, the moved act keeping its role', async () => {
    put.mockResolvedValue({});
    render(<EventEdit detail={BILL} today="2026-11-13" />);
    fireEvent.keyDown(chipFor('Co Headliner'), {
      key: 'ArrowRight',
      altKey: true,
    });
    // Focus follows the chip to its new place.
    expect(chipFor('Co Headliner')).toHaveFocus();
    expect(chips()[2]).toBe(chipFor('Co Headliner'));
    fireEvent.click(screen.getByTestId('event-edit-save'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0]?.[2]).toEqual({
      lineup: [
        SAVED_BILL[0],
        SAVED_BILL[2],
        SAVED_BILL[1],
        { name: 'Opener', role: 'support' },
      ],
    });
    expect(patch).not.toHaveBeenCalled();
  });

  it('heads the bill with an act moved to the front', async () => {
    put.mockResolvedValue({});
    render(<EventEdit detail={BILL} today="2026-11-13" />);
    fireEvent.keyDown(chipFor('The Man is Dead'), {
      key: 'ArrowLeft',
      altKey: true,
    });
    fireEvent.keyDown(chipFor('The Man is Dead'), {
      key: 'ArrowLeft',
      altKey: true,
    });
    fireEvent.keyDown(chipFor('The Man is Dead'), {
      key: 'ArrowLeft',
      altKey: true,
    });
    fireEvent.click(screen.getByTestId('event-edit-save'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0]?.[2]).toEqual({
      lineup: [
        { ...SAVED_BILL[2], role: 'headliner' },
        SAVED_BILL[0],
        SAVED_BILL[1],
        { name: 'Opener', role: 'support' },
      ],
    });
  });

  it('moves focus to the next chip after Delete, and to Add an artist after the last', () => {
    render(
      <EventEdit
        detail={{ ...BILL, lineup: BILL.lineup.slice(2) }}
        today="2026-11-13"
      />,
    );
    fireEvent.keyDown(chipFor('The Man is Dead'), { key: 'Delete' });
    expect(chipFor('Opener')).toHaveFocus();
    fireEvent.keyDown(chipFor('Opener'), { key: 'Delete' });
    expect(screen.getByLabelText(COPY.show.lineup)).toHaveFocus();
  });

  it('draws the phone chip’s arrow and × on the phone', () => {
    setPhone(true);
    render(<EventEdit detail={BILL} today="2026-11-13" />);
    const lineupCopy = ADMIN_COPY.addShow.lineupField;
    fireEvent.click(
      screen.getByRole('button', { name: lineupCopy.remove('Opener') }),
    );
    expect(chips()).toHaveLength(3);
    // The first act has no arrow: it already heads the bill.
    expect(
      screen.queryByRole('button', {
        name: lineupCopy.moveEarlier('Six Foot Blonde'),
      }),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole('button', {
        name: lineupCopy.moveEarlier('Co Headliner'),
      }),
    );
    expect(chips()[0]?.textContent).toBe('Co Headliner');
    expect(
      screen.getByRole('link', {
        name: COPY.show.lineupNewTab('The Man is Dead'),
      }),
    ).toHaveAttribute('href', '/admin/artists');
  });

  it('saves an edit with one PUT, roles kept, and nothing else', async () => {
    put.mockResolvedValue({});
    render(<EventEdit detail={BILL} today="2026-11-13" />);
    fireEvent.keyDown(chipFor('Opener'), { key: 'Delete' });
    expect(chips()).toHaveLength(3);
    expect(screen.getByText(COPY.saveBar.unsaved(1))).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('event-edit-save'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put).toHaveBeenCalledWith('/v1/admin/events/evt-1/lineup', 'token', {
      lineup: SAVED_BILL,
    });
    expect(patch).not.toHaveBeenCalled();
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('PUTs before the venue moves, and names the lineup as saved when the move fails', async () => {
    const order: string[] = [];
    put.mockImplementation(async () => {
      order.push('put');
      return {};
    });
    post.mockImplementation(async (path: string) => {
      order.push(path);
      throw new Error('500');
    });
    render(
      <EventEdit
        detail={{ ...BILL, manual: true, watchingCount: 0 }}
        today="2026-11-13"
      />,
    );
    fireEvent.keyDown(chipFor('Opener'), { key: 'Delete' });
    await pickVenue('Globe Hall');
    fireEvent.click(screen.getByTestId('event-edit-save'));
    const toast = await screen.findByTestId('save-failed');
    expect(order).toEqual(['put', '/v1/admin/events/evt-1/venue']);
    expect(toast).toHaveTextContent(
      `${COPY.saveFailed.savedFields(COPY.saveFailed.fieldNames.lineup)} ${COPY.saveFailed.savedVenue('Larimer Lounge')}`,
    );
    // The bill keeps what saved; only the venue snaps back.
    expect(chips()).toHaveLength(3);
    await waitFor(() =>
      expect(screen.getByLabelText(COPY.show.venue)).toHaveTextContent(
        'Larimer Lounge',
      ),
    );
  });

  it('sends no PUT when the lineup is unchanged', async () => {
    patch.mockResolvedValue({});
    render(<EventEdit detail={BILL} today="2026-11-13" />);
    fireEvent.change(titleInput(), { target: { value: 'New title' } });
    fireEvent.click(screen.getByTestId('event-edit-save'));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(put).not.toHaveBeenCalled();
  });

  it('snaps the bill back and says so when the PUT fails', async () => {
    put.mockRejectedValue(new Error('500'));
    render(<EventEdit detail={BILL} today="2026-11-13" />);
    fireEvent.keyDown(chipFor('Opener'), { key: 'Delete' });
    fireEvent.click(screen.getByTestId('event-edit-save'));
    expect(await screen.findByTestId('save-failed')).toHaveTextContent(
      COPY.saveFailed.savedLineup,
    );
    await waitFor(() => expect(chips()).toHaveLength(4));
  });

  it('PUTs after the PATCH, and when only the PUT fails keeps what saved and names it', async () => {
    const order: string[] = [];
    patch.mockImplementation(async () => {
      order.push('patch');
      return {};
    });
    put.mockImplementation(async () => {
      order.push('put');
      throw new Error('500');
    });
    render(<EventEdit detail={BILL} today="2026-11-13" />);
    fireEvent.change(titleInput(), { target: { value: 'New title' } });
    fireEvent.keyDown(chipFor('Opener'), { key: 'Delete' });
    fireEvent.click(screen.getByTestId('event-edit-save'));
    const toast = await screen.findByTestId('save-failed');
    expect(order).toEqual(['patch', 'put']);
    expect(toast).toHaveTextContent(
      `${COPY.saveFailed.savedFields(COPY.saveFailed.fieldNames.title)} ${COPY.saveFailed.savedLineup}`,
    );
    expect(toast).not.toHaveTextContent('Nothing changed');
    // Only the lineup snaps back; the title keeps what saved.
    await waitFor(() => expect(chips()).toHaveLength(4));
    expect(titleInput()).toHaveValue('New title');
    // The PATCH landed, so the page re-reads what is saved.
    expect(refresh).toHaveBeenCalled();
  });

  it('heads the bill with the act left when the only headliner is removed', async () => {
    put.mockResolvedValue({});
    render(
      <EventEdit
        detail={{
          ...BILL,
          lineup: [...BILL.lineup.slice(0, 1), ...BILL.lineup.slice(2, 3)],
        }}
        today="2026-11-13"
      />,
    );
    fireEvent.keyDown(chipFor('Six Foot Blonde'), { key: 'Delete' });
    // Said through the chip's own name, and focus goes there to say it.
    const left = chipFor('The Man is Dead');
    expect(left).toHaveAttribute(
      'aria-label',
      COPY.show.lineupNewTab(
        COPY.show.lineupChip('The Man is Dead', 'Headliner', 'unsure'),
      ),
    );
    expect(left).toHaveFocus();
    const save = screen.getByTestId('event-edit-save');
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0]?.[2]).toEqual({
      lineup: [
        { name: 'The Man is Dead', role: 'headliner', artistId: 'art-3' },
      ],
    });
  });

  it('keeps Save off for an emptied bill', () => {
    render(<EventEdit detail={BILL} today="2026-11-13" />);
    for (const name of ['Opener', 'The Man is Dead', 'Co Headliner']) {
      fireEvent.keyDown(chipFor(name), { key: 'Delete' });
    }
    fireEvent.keyDown(chipFor('Six Foot Blonde'), { key: 'Delete' });
    expect(screen.queryAllByTestId('lineup-chip')).toHaveLength(0);
    expect(screen.getByTestId('event-edit-save')).toBeDisabled();
  });
});

// B+ addendum 7 §6: `06/sold-out-mark-d`, `-confirm-d`/`-m`, `-live-d`.
describe('EventEdit sold-out evidence', () => {
  const pill = (key: string) => screen.getByTestId(`status-pill-${key}`);

  const RECORD = {
    reporter: {
      handle: 'mira.k',
      avatarColor: 'signal',
      avatarSecondColor: 'accent',
      kind: 'fan',
    },
    evidenceMethod: 'bought_myself',
    evidenceUrl: 'https://axs.com/events/52114',
    note: 'Friday GA gone; pit waitlist still open.',
    reportedAt: '2026-11-10T02:15:00.000Z',
    madeLiveAt: '2026-11-10T04:02:00.000Z',
    confirmsCount: 2,
  } as const;

  it('opens the form only while Sold out is picked, with nothing picked and the Watching line', () => {
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    expect(screen.queryByTestId('sold-out-form')).toBeNull();
    fireEvent.click(pill('soldout'));
    const form = screen.getByTestId('sold-out-form');
    expect(form).toHaveTextContent(SOLD.question);
    // Two columns of methods on desktop (`06/sold-out-mark-d`).
    expect(
      screen.getByRole('radiogroup', { name: SOLD.question }).style
        .gridTemplateColumns,
    ).toBe('1fr 1fr');
    for (const method of [
      'saw_listing',
      'venue_site',
      'bought_myself',
      'other',
    ] as const) {
      expect(screen.getByLabelText(SOLD.methods[method])).not.toBeChecked();
    }
    expect(form).toHaveTextContent(SOLD.notice(4));
    expect(screen.getByTestId('sold-out-note-count')).toHaveTextContent(
      SOLD.noteCount(0, 280),
    );
    fireEvent.click(pill('available'));
    expect(screen.queryByTestId('sold-out-form')).toBeNull();
  });

  it('holds Save until a method is picked, and for a link that is not http(s)', () => {
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.click(pill('soldout'));
    expect(screen.getByText(COPY.saveBar.unsaved(1))).toBeInTheDocument();
    expect(screen.getByTestId('event-edit-save')).toBeDisabled();
    fireEvent.click(screen.getByLabelText(SOLD.methods.other));
    expect(screen.getByLabelText(SOLD.methods.other)).toBeChecked();
    // The method rides with the pill: still one change.
    expect(screen.getByText(COPY.saveBar.unsaved(1))).toBeInTheDocument();
    expect(screen.getByTestId('event-edit-save')).toBeEnabled();
    fireEvent.change(screen.getByLabelText(SOLD.sourceLabel), {
      target: { value: 'axs.com/events' },
    });
    expect(screen.getByTestId('event-edit-save')).toBeDisabled();
    fireEvent.change(screen.getByLabelText(SOLD.sourceLabel), {
      target: { value: 'https://axs.com/events/52114' },
    });
    expect(screen.getByTestId('event-edit-save')).toBeEnabled();
  });

  it('asks first, repeating what it records, and sends nothing on Cancel', () => {
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.click(pill('soldout'));
    fireEvent.click(screen.getByLabelText(SOLD.methods.venue_site));
    fireEvent.change(screen.getByLabelText(SOLD.sourceLabel), {
      target: { value: 'https://www.missionballroom.com/events/jbrekkie' },
    });
    fireEvent.click(screen.getByTestId('event-edit-save'));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(SOLD.confirmTitle(DETAIL.artist));
    expect(dialog).toHaveTextContent(SOLD.confirmBody(4));
    const rows = screen.getByTestId('sold-out-confirm-rows');
    expect(rows).toHaveTextContent(
      `${SOLD.howYouKnew}${SOLD.methods.venue_site}`,
    );
    expect(rows).toHaveTextContent(
      `${SOLD.source}missionballroom.com/events/jbrekkie`,
    );
    expect(rows).toHaveTextContent(`${SOLD.note}${SOLD.noneValue}`);
    fireEvent.click(
      screen.getByRole('button', { name: ADMIN_COPY.confirm.cancel }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
  });

  it('marks it with the method, link and trimmed note on Mark sold out', async () => {
    post.mockResolvedValue({});
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.click(pill('soldout'));
    fireEvent.click(screen.getByLabelText(SOLD.methods.bought_myself));
    fireEvent.change(screen.getByLabelText(SOLD.sourceLabel), {
      target: { value: ' https://axs.com/events/52114 ' },
    });
    fireEvent.change(screen.getByLabelText(SOLD.noteLabel), {
      target: { value: ' Friday GA gone. ' },
    });
    expect(screen.getByTestId('sold-out-note-count')).toHaveTextContent(
      SOLD.noteCount(' Friday GA gone. '.length, 280),
    );
    fireEvent.click(screen.getByTestId('event-edit-save'));
    fireEvent.click(screen.getByRole('button', { name: SOLD.confirm }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/v1/admin/events/evt-1/sold-out',
        'token',
        {
          evidenceMethod: 'bought_myself',
          evidenceUrl: 'https://axs.com/events/52114',
          note: 'Friday GA gone.',
        },
      ),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(refresh).toHaveBeenCalled();
  });

  it('names the sale, not the tour name, when the tour name saved and the mark failed', async () => {
    patch.mockResolvedValue({});
    post.mockRejectedValue(new Error('500'));
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.change(screen.getByLabelText(COPY.show.tourName), {
      target: { value: 'Jubilee Tour' },
    });
    fireEvent.click(pill('soldout'));
    markSoldOut();
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
        tourName: 'Jubilee Tour',
      }),
    );
    expect(
      await screen.findByText(
        new RegExp(
          COPY.statusSaved(ADMIN_COPY.eventsList.status.available).replace(
            '.',
            '\\.',
          ),
        ),
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(new RegExp(COPY.saveFailed.savedTour(''))),
    ).toBeNull();
    // What landed is re-read.
    expect(refresh).toHaveBeenCalled();
  });

  it('keeps the method, link and note after a failed mark, for Try again and for picking Sold out again', async () => {
    post.mockRejectedValueOnce(new Error('500')).mockResolvedValue({});
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.click(pill('soldout'));
    fireEvent.click(screen.getByLabelText(SOLD.methods.bought_myself));
    fireEvent.change(screen.getByLabelText(SOLD.sourceLabel), {
      target: { value: 'https://axs.com/events/52114' },
    });
    fireEvent.change(screen.getByLabelText(SOLD.noteLabel), {
      target: { value: 'Friday GA gone.' },
    });
    fireEvent.click(screen.getByTestId('event-edit-save'));
    fireEvent.click(screen.getByRole('button', { name: SOLD.confirm }));
    const tryAgain = await screen.findByRole('button', {
      name: ADMIN_COPY.states.saveFailed.tryAgain,
    });
    // Snapped back to what is saved: Tickets available, so no form. The
    // snap-back lands in the render after the toast's.
    await waitFor(() =>
      expect(pill('available')).toHaveAttribute('aria-pressed', 'true'),
    );
    expect(screen.queryByTestId('sold-out-form')).toBeNull();
    // Picking Sold out again finds what the admin entered.
    fireEvent.click(pill('soldout'));
    expect(screen.getByLabelText(SOLD.methods.bought_myself)).toBeChecked();
    expect(screen.getByLabelText(SOLD.sourceLabel)).toHaveValue(
      'https://axs.com/events/52114',
    );
    expect(screen.getByLabelText(SOLD.noteLabel)).toHaveValue(
      'Friday GA gone.',
    );
    fireEvent.click(pill('available'));
    // Try again sends the same mark.
    fireEvent.click(tryAgain);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post).toHaveBeenLastCalledWith(
      '/v1/admin/events/evt-1/sold-out',
      'token',
      {
        evidenceMethod: 'bought_myself',
        evidenceUrl: 'https://axs.com/events/52114',
        note: 'Friday GA gone.',
      },
    );
  });

  it('confirms on the phone in a sheet, Mark sold out drawn above Cancel', () => {
    setPhone(true);
    render(<EventEdit detail={DETAIL} today="2026-11-13" />);
    fireEvent.click(pill('soldout'));
    // One column of methods on the phone (`06/sold-out-mark-m`).
    expect(
      screen.getByRole('radiogroup', { name: SOLD.question }).style
        .gridTemplateColumns,
    ).toBe('1fr');
    fireEvent.click(screen.getByLabelText(SOLD.methods.saw_listing));
    fireEvent.click(screen.getByTestId('event-edit-save'));
    expect(screen.getByRole('dialog')).toHaveTextContent(
      SOLD.confirmTitle(DETAIL.artist),
    );
    const confirm = screen.getByRole('button', { name: SOLD.confirm });
    // The sheet paints its footer bottom-up: Cancel is first in the DOM and
    // drawn last (`06/sold-out-confirm-m`).
    expect(confirm.parentElement).toHaveStyle({
      flexDirection: 'column-reverse',
    });
  });

  it('shows the live record under the pills on a sold-out show, and hides it when Tickets available is picked', () => {
    render(
      <EventEdit
        detail={{
          ...DETAIL,
          status: 'soldout',
          isSoldOut: true,
          soldOutRecord: RECORD,
        }}
        today="2026-11-13"
      />,
    );
    expect(screen.getByTestId('sold-out-record')).toHaveAttribute(
      'data-reporter',
      'fan',
    );
    expect(screen.queryByTestId('sold-out-form')).toBeNull();
    fireEvent.click(pill('available'));
    expect(screen.queryByTestId('sold-out-record')).toBeNull();
    expect(screen.queryByTestId('sold-out-form')).toBeNull();
    // Clearing it needs no evidence and asks nothing here.
    expect(screen.getByTestId('event-edit-save')).toBeEnabled();
  });
});

describe('EventEdit venue (E2-D)', () => {
  const VENUE = COPY.venue;
  const VENUE_PATH = '/v1/admin/events/evt-1/venue';
  /** Added by hand, still to come: the Moved flow. Nobody Watching. */
  const MANUAL: EventDetail = { ...DETAIL, manual: true, watchingCount: 0 };
  const MOVED = { outcome: 'moved', watchersNotified: 0, event: {} };
  const venueField = () => screen.getByLabelText(COPY.show.venue);
  const save = () => fireEvent.click(screen.getByTestId('event-edit-save'));

  it('picks a new venue on a show added by hand, counts it, and moves it', async () => {
    post.mockResolvedValue(MOVED);
    render(<EventEdit detail={MANUAL} today="2026-11-13" />);
    expect(venueField()).not.toHaveAttribute('readonly');
    expect(screen.queryByTestId('event-edit-venue-hint')).toBeNull();
    expect(venueField()).toHaveTextContent('Larimer Lounge');
    await pickVenue('Globe Hall');
    expect(venueField()).toHaveTextContent('Globe Hall');
    expect(screen.getByText(COPY.saveBar.unsaved(1))).toBeInTheDocument();
    save();
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(VENUE_PATH, 'token', {
        venueId: GLOBE,
      });
    });
    // Nobody Watching: no confirm, and only the venue's write.
    expect(
      screen.queryByText(VENUE.confirmTitle(DETAIL.artist, 'Globe Hall')),
    ).toBeNull();
    expect(patch).not.toHaveBeenCalled();
    // The refresh brings the Moved line back from the GET.
    await waitFor(() => {
      expect(refresh).toHaveBeenCalled();
    });
  });

  it('corrects a played show’s venue, crawled or not, with no confirm', async () => {
    post.mockResolvedValue({ ...MOVED, outcome: 'corrected' });
    render(<EventEdit detail={DETAIL} today="2026-11-20" />);
    await pickVenue('Globe Hall');
    save();
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(VENUE_PATH, 'token', {
        venueId: GLOBE,
      });
    });
    expect(screen.queryByRole('button', { name: VENUE.confirm })).toBeNull();
  });

  it('reads a crawled show still to come only, and a postponed crawled one too', () => {
    render(
      <EventEdit
        detail={{ ...DETAIL, status: 'postponed' }}
        today="2026-11-20"
      />,
    );
    expect(venueField()).toHaveAttribute('readonly');
    // As tall as the picker it stands in for (`06/event-edit`).
    expect(venueField().style.height).toBe('38px');
    expect(screen.getByTestId('event-edit-venue-hint')).toHaveTextContent(
      VENUE.crawledLocked,
    );
  });

  it('saves the fields, then the lineup, then the venue, then the sale', async () => {
    const order: string[] = [];
    patch.mockImplementation(async () => {
      order.push('patch');
      return {};
    });
    put.mockImplementation(async () => {
      order.push('put');
      return {};
    });
    post.mockImplementation(async (path: string) => {
      order.push(path);
      return path === VENUE_PATH ? MOVED : {};
    });
    render(
      <EventEdit
        detail={{
          ...MANUAL,
          status: 'soldout',
          isSoldOut: true,
          lineup: [
            {
              name: 'Six Foot Blonde',
              role: 'headliner',
              position: 0,
              artistId: 'art-1',
              slug: 'six-foot-blonde',
              unsure: false,
            },
            {
              name: 'Opener',
              role: 'support',
              position: 0,
              artistId: null,
              slug: null,
              unsure: false,
            },
          ],
        }}
        today="2026-11-13"
      />,
    );
    fireEvent.change(titleInput(), { target: { value: 'New title' } });
    const opener = screen
      .getAllByTestId('lineup-chip')
      .find((chip) => chip.textContent === 'Opener');
    if (!opener) throw new Error('no Opener chip');
    fireEvent.keyDown(opener, { key: 'Delete' });
    await pickVenue('Globe Hall');
    fireEvent.click(screen.getByTestId('status-pill-available'));
    expect(screen.getByText(COPY.saveBar.unsaved(4))).toBeInTheDocument();
    save();
    await waitFor(() => {
      expect(order).toEqual([
        'patch',
        'put',
        VENUE_PATH,
        '/v1/admin/events/evt-1/available',
      ]);
    });
  });

  it('sends no venue write when the venue is unchanged', async () => {
    patch.mockResolvedValue({});
    render(<EventEdit detail={MANUAL} today="2026-11-13" />);
    // Picked away and back: nothing to save for the venue.
    await pickVenue('Globe Hall');
    await pickVenue('Larimer Lounge');
    fireEvent.change(titleInput(), { target: { value: 'New title' } });
    expect(screen.getByText(COPY.saveBar.unsaved(1))).toBeInTheDocument();
    save();
    await waitFor(() => {
      expect(patch).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(refresh).toHaveBeenCalled();
    });
    expect(post).not.toHaveBeenCalled();
  });

  it.each([
    [1, 'Its 1 Watcher is told it moved.'],
    [3, 'Its 3 Watchers are told it moved.'],
  ])('words the confirm for %i Watchers', async (count, body) => {
    expect(VENUE.confirmBody(count)).toBe(body);
    render(
      <EventEdit
        detail={{ ...MANUAL, watchingCount: count }}
        today="2026-11-13"
      />,
    );
    await pickVenue('Globe Hall');
    save();
    expect(screen.getByText(body)).toBeInTheDocument();
  });

  it('confirms a move that tells the Watching; Cancel saves nothing', async () => {
    post.mockResolvedValue({ ...MOVED, watchersNotified: 4 });
    render(
      <EventEdit detail={{ ...MANUAL, watchingCount: 4 }} today="2026-11-13" />,
    );
    await pickVenue('Globe Hall');
    save();
    expect(
      screen.getByText(VENUE.confirmTitle(DETAIL.artist, 'Globe Hall')),
    ).toBeInTheDocument();
    expect(screen.getByText(VENUE.confirmBody(4))).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: ADMIN_COPY.confirm.cancel }),
    );
    expect(screen.queryByRole('button', { name: VENUE.confirm })).toBeNull();
    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    // Still drafted: Save asks again, and Move show moves it.
    save();
    fireEvent.click(screen.getByRole('button', { name: VENUE.confirm }));
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(VENUE_PATH, 'token', {
        venueId: GLOBE,
      });
    });
  });

  it('chooses the Moved pill on a moved show, disabled, with the line from the GET', () => {
    render(
      <EventEdit
        detail={{
          ...MANUAL,
          status: 'moved',
          moved: { toVenueName: 'Globe Hall', at: '2026-11-11T18:00:00.000Z' },
        }}
        today="2026-11-13"
      />,
    );
    const pill = screen.getByTestId('status-pill-moved');
    expect(pill).toHaveTextContent(COPY.status.moved);
    expect(pill).toHaveAttribute('aria-pressed', 'true');
    expect(pill).toHaveAttribute('aria-disabled', 'true');
    const line = screen.getByTestId('status-moved');
    expect(line).toHaveTextContent(
      `${COPY.status.movedLead}Globe Hall${COPY.status.movedTold('Nov 11')}`,
    );
    expect(line.querySelector('b')).toHaveTextContent('Globe Hall');
  });

  it('draws the Moved pill unchosen and no line on a show that never moved', () => {
    render(<EventEdit detail={MANUAL} today="2026-11-13" />);
    const pill = screen.getByTestId('status-pill-moved');
    expect(pill).toHaveAttribute('aria-pressed', 'false');
    expect(pill).toHaveAttribute('aria-disabled', 'true');
    // Pressing it does nothing: a show moves through the Venue field.
    fireEvent.click(pill);
    expect(screen.queryByText(COPY.saveBar.unsaved(1))).toBeNull();
    expect(screen.queryByTestId('status-moved')).toBeNull();
  });

  it('confirms a cancelled show put back on sale in the same Save, as the move then tells', async () => {
    patch.mockResolvedValue({});
    post.mockResolvedValue(MOVED);
    render(
      <EventEdit
        detail={{ ...MANUAL, status: 'cancelled', watchingCount: 4 }}
        today="2026-11-13"
      />,
    );
    await pickVenue('Globe Hall');
    fireEvent.click(screen.getByTestId('status-pill-available'));
    save();
    expect(screen.getByText(VENUE.confirmBody(4))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: VENUE.confirm }));
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(VENUE_PATH, 'token', {
        venueId: GLOBE,
      });
    });
    // The PATCH put it back on before the move ran.
    expect(patch).toHaveBeenCalledWith('/v1/admin/events/evt-1', 'token', {
      status: 'upcoming',
    });
  });

  it('asks nothing for a show dated into the past in the same Save', async () => {
    patch.mockResolvedValue({});
    post.mockResolvedValue(MOVED);
    render(
      <EventEdit detail={{ ...MANUAL, watchingCount: 4 }} today="2026-11-13" />,
    );
    await pickVenue('Globe Hall');
    fireEvent.click(screen.getByLabelText(COPY.show.date));
    fireEvent.click(screen.getByRole('button', { name: 'Mon, Nov 2, 2026' }));
    save();
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(VENUE_PATH, 'token', {
        venueId: GLOBE,
      });
    });
    expect(screen.queryByRole('button', { name: VENUE.confirm })).toBeNull();
  });

  it('keeps a move that landed, and names it, when the sale write after it fails', async () => {
    patch.mockResolvedValue({});
    post.mockImplementation(async (path: string) => {
      if (path === VENUE_PATH) return MOVED;
      throw new Error('500');
    });
    render(
      <EventEdit
        detail={{ ...MANUAL, status: 'soldout', isSoldOut: true }}
        today="2026-11-13"
      />,
    );
    fireEvent.change(titleInput(), { target: { value: 'New title' } });
    await pickVenue('Globe Hall');
    fireEvent.click(screen.getByTestId('status-pill-available'));
    save();
    const toast = await screen.findByTestId('save-failed');
    expect(toast).toHaveTextContent(
      `${COPY.saveFailed.savedFields(
        `${COPY.saveFailed.fieldNames.title} and ${COPY.saveFailed.fieldNames.venue}`,
      )} ${COPY.statusSaved(ADMIN_COPY.eventsList.status.soldout)}`,
    );
    // The title and the move stay; only the sale snaps back.
    await waitFor(() => {
      expect(screen.getByTestId('status-pill-soldout')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });
    expect(titleInput()).toHaveValue('New title');
    expect(venueField()).toHaveTextContent('Globe Hall');
    expect(refresh).toHaveBeenCalled();
  });

  it('loads the venues once the show becomes movable', async () => {
    const { rerender } = render(
      <EventEdit detail={DETAIL} today="2026-11-13" />,
    );
    expect(venueField()).toHaveAttribute('readonly');
    expect(venues).not.toHaveBeenCalled();
    // A day after it played, the crawled show takes a correction.
    rerender(<EventEdit detail={DETAIL} today="2026-11-20" />);
    await waitFor(() => {
      expect(venues).toHaveBeenCalledTimes(1);
    });
    await pickVenue('Globe Hall');
    expect(venueField()).toHaveTextContent('Globe Hall');
  });

  it('gives a show added by hand with no venue one, from the placeholder', async () => {
    post.mockResolvedValue(MOVED);
    render(
      <EventEdit
        detail={{
          ...MANUAL,
          venueId: null,
          venueName: null,
          venueSlug: null,
        }}
        today="2026-11-13"
      />,
    );
    expect(venueField()).toHaveTextContent(ADMIN_COPY.addShow.venuePlaceholder);
    await pickVenue('Globe Hall');
    save();
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(VENUE_PATH, 'token', {
        venueId: GLOBE,
      });
    });
  });

  it('asks nothing for a cancelled show, whose move tells nobody', async () => {
    post.mockResolvedValue(MOVED);
    render(
      <EventEdit
        detail={{ ...MANUAL, status: 'cancelled', watchingCount: 4 }}
        today="2026-11-13"
      />,
    );
    await pickVenue('Globe Hall');
    save();
    await waitFor(() => {
      expect(post).toHaveBeenCalled();
    });
    expect(screen.queryByRole('button', { name: VENUE.confirm })).toBeNull();
  });

  it('keeps the fields that saved when the move fails after the PATCH', async () => {
    patch.mockResolvedValue({});
    post.mockRejectedValue(new Error('500'));
    render(<EventEdit detail={MANUAL} today="2026-11-13" />);
    fireEvent.change(titleInput(), { target: { value: 'New title' } });
    await pickVenue('Globe Hall');
    save();
    const toast = await screen.findByTestId('save-failed');
    expect(toast).toHaveTextContent(
      `${COPY.saveFailed.savedFields(COPY.saveFailed.fieldNames.title)} ${COPY.saveFailed.savedVenue('Larimer Lounge')}`,
    );
    expect(toast).not.toHaveTextContent('Nothing changed');
    expect(
      screen.getByRole('button', {
        name: ADMIN_COPY.states.saveFailed.tryAgain,
      }),
    ).toBeInTheDocument();
    // The title keeps what saved; the venue snaps back.
    expect(titleInput()).toHaveValue('New title');
    await waitFor(() => {
      expect(venueField()).toHaveTextContent('Larimer Lounge');
    });
    expect(refresh).toHaveBeenCalled();
  });

  it('says the venue is unchanged when only the move fails', async () => {
    post.mockRejectedValue(new Error('500'));
    render(<EventEdit detail={MANUAL} today="2026-11-13" />);
    await pickVenue('Globe Hall');
    save();
    expect(
      await screen.findByText(
        new RegExp(COPY.saveFailed.savedVenue('Larimer Lounge')),
      ),
    ).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('links to the other listing on duplicate_show, with no Try again', async () => {
    post.mockRejectedValue(
      new ApiError(
        409,
        'duplicate_show',
        undefined,
        undefined,
        undefined,
        undefined,
        { success: false, error: 'duplicate_show', existingId: 'evt-9' },
      ),
    );
    render(<EventEdit detail={MANUAL} today="2026-11-13" />);
    await pickVenue('Globe Hall');
    save();
    const toast = await screen.findByTestId('save-failed');
    expect(toast).toHaveTextContent(VENUE.duplicate);
    expect(screen.getByRole('link', { name: VENUE.openIt })).toHaveAttribute(
      'href',
      '/admin/events/evt-9/edit',
    );
    expect(
      screen.queryByRole('button', {
        name: ADMIN_COPY.states.saveFailed.tryAgain,
      }),
    ).toBeNull();
  });

  it.each([
    [new ApiError(409, 'crawled_show'), VENUE.crawled],
    [new ApiError(400, 'venue_not_found'), VENUE.notFound],
  ])('says why a refused move was refused (%s)', async (err, message) => {
    post.mockRejectedValue(err);
    render(<EventEdit detail={MANUAL} today="2026-11-13" />);
    await pickVenue('Globe Hall');
    save();
    const toast = await screen.findByTestId('save-failed');
    expect(toast).toHaveTextContent(message);
    expect(screen.queryByRole('link', { name: VENUE.openIt })).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: ADMIN_COPY.states.saveFailed.tryAgain,
      }),
    ).toBeNull();
  });
});
