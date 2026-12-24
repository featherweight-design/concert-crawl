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
import type { AdminAskedForVenue } from '@concert-crawl/types';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';

const adminFetch = vi.fn<(url: string, init?: RequestInit) => unknown>();
const createDraft = vi.fn<(body: FormData) => Promise<unknown>>();
const askPermission = vi.fn<(id: string) => Promise<{ ok: boolean }>>();

const getToken = () => Promise.resolve('token');
vi.mock('@clerk/nextjs', () => ({ useAuth: () => ({ getToken }) }));
vi.mock('@/lib/api', () => ({
  adminFetch: (url: string, init?: RequestInit) => adminFetch(url, init),
}));
vi.mock('@/lib/actions/venues', () => ({
  createDraftVenue: (body: FormData) => createDraft(body),
  askVenuePermission: (id: string) => askPermission(id),
}));

import { StartScreen } from './StartScreen';

const COPY = ADMIN_COPY.addVenue.start;
const LIST = '/v1/admin/venues/suggestions';

const venue = (over: Partial<AdminAskedForVenue> = {}): AdminAskedForVenue => ({
  feedbackId: 'f-1',
  name: 'Dazzle',
  websiteUrl: 'dazzledenver.com/calendar',
  fans: 3,
  latestAt: '2026-11-09T20:00:00Z',
  ...over,
});

let venues: AdminAskedForVenue[];
/** Per path tail: the status its next answer has. */
let status: { list: number; dismiss: number; undo: number };
let allowed: boolean | null;
/** What a robots.txt check waits for before it answers. */
let robotsRead: Promise<void>;

const posts = () =>
  adminFetch.mock.calls
    .filter(([, init]) => init?.method === 'POST')
    .map(([url, init]) => [
      url.split('/').at(-1),
      JSON.parse(String(init?.body)) as unknown,
    ]);

const show = (phone = false) => {
  const props = { onStart: vi.fn(), onSetUp: vi.fn() };
  render(<StartScreen phone={phone} {...props} />);
  return props;
};

beforeEach(() => {
  window.matchMedia = vi.fn().mockImplementation(() => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  venues = [
    venue(),
    venue({
      feedbackId: 'f-2',
      name: 'Lion’s Lair',
      fans: 1,
      websiteUrl: null,
    }),
  ];
  status = { list: 200, dismiss: 200, undo: 200 };
  allowed = true;
  robotsRead = Promise.resolve();
  createDraft.mockReset().mockResolvedValue({ success: true, id: 'v-1' });
  askPermission.mockReset().mockResolvedValue({ ok: true });
  adminFetch.mockReset().mockImplementation(async (url) => {
    if (url.includes('robots-check')) {
      await robotsRead;
      return Response.json({ allowed });
    }
    if (url.endsWith(LIST))
      return Response.json(
        { success: true, data: venues },
        { status: status.list },
      );
    return Response.json(
      { success: true },
      { status: url.endsWith('dismiss') ? status.dismiss : status.undo },
    );
  });
});
afterEach(cleanup);

const row = async (name: string) => {
  const found = (await screen.findAllByTestId('asked-for-row')).find((el) =>
    within(el).queryByText(name),
  );
  if (!found) throw new Error(`no row for ${name}`);
  return within(found);
};

describe('Venues people asked for', () => {
  it('lists each venue with who asked and its robots.txt line', async () => {
    show();
    const dazzle = await row('Dazzle');
    expect(
      dazzle.getByText('3 fans suggested it · latest Nov 9'),
    ).toBeVisible();
    expect(await dazzle.findByText(COPY.robots.allowed)).toBeVisible();
    const lair = await row('Lion’s Lair');
    expect(lair.getByText('1 fan suggested it')).toBeVisible();
    // No website, so nothing to check.
    expect(lair.queryByTestId('asked-for-robots')).toBeNull();
  });

  it('sets one up, or starts from scratch', async () => {
    let answer = () => {};
    robotsRead = new Promise((resolve) => {
      answer = resolve;
    });
    const { onSetUp, onStart } = show();
    const dazzle = await row('Dazzle');
    // Held until robots.txt is read: it may turn into Ask the venue.
    expect(dazzle.getByText(COPY.setUp)).toBeDisabled();
    answer();
    await dazzle.findByText(COPY.robots.allowed);
    fireEvent.click(dazzle.getByText(COPY.setUp));
    expect(onSetUp).toHaveBeenCalledWith(venues[0]);
    fireEvent.click(screen.getByTestId('add-venue-from-scratch'));
    expect(onStart).toHaveBeenCalledOnce();
  });

  it('answers Not for us in place, with Undo on the phone', async () => {
    show(true);
    fireEvent.click((await row('Dazzle')).getByText(COPY.notForUs));
    const aside = await screen.findByTestId('asked-for-aside');
    expect(aside).toHaveTextContent(`Dazzle${COPY.setAside}`);
    // Focus moves in an effect, which can run just after the row appears.
    await waitFor(() => expect(aside).toHaveFocus());
    fireEvent.click(within(aside).getByText(COPY.undo));
    await waitFor(() =>
      expect(screen.queryByTestId('asked-for-aside')).toBeNull(),
    );
    await row('Dazzle');
    expect(posts()).toEqual([
      ['dismiss', { name: 'Dazzle' }],
      ['undo', { name: 'Dazzle' }],
    ]);
  });

  it('offers Undo in a toast on desktop', async () => {
    show();
    fireEvent.click((await row('Dazzle')).getByText(COPY.notForUs));
    const aside = await screen.findByTestId('asked-for-aside');
    expect(within(aside).queryByText(COPY.undo)).toBeNull();
    const toast = await screen.findByTestId('asked-for-undo');
    expect(toast).toHaveTextContent(COPY.asideDone('Dazzle'));
    fireEvent.click(within(toast).getByText(COPY.undo));
    await waitFor(() =>
      expect(screen.queryByTestId('asked-for-aside')).toBeNull(),
    );
    await row('Dazzle');
    expect(screen.queryByTestId('asked-for-undo')).toBeNull();
    expect(posts()).toEqual([
      ['dismiss', { name: 'Dazzle' }],
      ['undo', { name: 'Dazzle' }],
    ]);
  });

  it('keeps the first Undo when the next Not for us fails, then says so', async () => {
    show();
    fireEvent.click((await row('Dazzle')).getByText(COPY.notForUs));
    await screen.findByTestId('asked-for-undo');
    status.dismiss = 500;
    const lair = await row('Lion’s Lair');
    fireEvent.click(lair.getByText(COPY.notForUs));
    await waitFor(() => expect(posts()).toHaveLength(2));
    await waitFor(() => expect(lair.getByText(COPY.notForUs)).toBeEnabled());
    const toast = screen.getByTestId('asked-for-undo');
    expect(toast).toHaveTextContent('Dazzle');
    expect(screen.queryByText(COPY.asideFailed('Lion’s Lair'))).toBeNull();
    fireEvent.click(within(toast).getByText(COPY.undo));
    await waitFor(() =>
      expect(screen.queryByTestId('asked-for-undo')).toBeNull(),
    );
  });

  it('takes the desktop Undo away after a few seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      show();
      fireEvent.click((await row('Dazzle')).getByText(COPY.notForUs));
      await screen.findByTestId('asked-for-undo');
      // The toast can be on screen before the effect that times it has run.
      await act(async () => {});
      act(() => vi.advanceTimersByTime(6_000));
      expect(screen.queryByTestId('asked-for-undo')).toBeNull();
      expect(screen.getByTestId('asked-for-aside')).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the row when Not for us fails, and Try again saves it', async () => {
    status.dismiss = 500;
    show();
    fireEvent.click((await row('Dazzle')).getByText(COPY.notForUs));
    expect(await screen.findByText(COPY.asideFailed('Dazzle'))).toBeVisible();
    await row('Dazzle');
    status.dismiss = 200;
    fireEvent.click(screen.getByText(ADMIN_COPY.states.saveFailed.tryAgain));
    await screen.findByTestId('asked-for-aside');
    expect(screen.queryByText(COPY.asideFailed('Dazzle'))).toBeNull();
  });

  it('says when the list did not load, with Start from scratch still there', async () => {
    status.list = 500;
    const { onStart } = show(true);
    expect(await screen.findByText(COPY.loadFailed)).toBeVisible();
    fireEvent.click(screen.getByTestId('add-venue-from-scratch'));
    expect(onStart).toHaveBeenCalledOnce();
    status.list = 200;
    fireEvent.click(screen.getByText(ADMIN_COPY.states.couldntLoad.tryAgain));
    await row('Dazzle');
  });

  it('asks a venue robots.txt disallows, making one draft, then re-reads', async () => {
    allowed = false;
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    show();
    const dazzle = await row('Dazzle');
    expect(
      await dazzle.findByText(COPY.robots.disallowed('/calendar')),
    ).toBeVisible();
    expect(dazzle.queryByText(COPY.setUp)).toBeNull();
    fireEvent.click(dazzle.getByText(COPY.ask));
    // Opening the note writes nothing.
    expect(createDraft).not.toHaveBeenCalled();
    const ASK = ADMIN_COPY.addVenue.ask;
    fireEvent.click(screen.getByText(ASK.copy));
    fireEvent.click(await screen.findByText(ASK.copied));
    await waitFor(() => expect(askPermission).toHaveBeenCalledTimes(2));
    expect(askPermission).toHaveBeenCalledWith('v-1');
    expect(createDraft).toHaveBeenCalledOnce();
    const body = createDraft.mock.calls[0]?.[0];
    expect(body?.get('name')).toBe('Dazzle');
    venues = [];
    fireEvent.click(screen.getByText(ASK.close));
    expect(await screen.findByText(COPY.emptyTitle)).toBeVisible();
    vi.unstubAllGlobals();
  });

  it('gives the draft another link when its own is taken, and says when none was made', async () => {
    allowed = false;
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: { writeText: () => Promise.resolve() },
    });
    createDraft
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ success: false, conflict: true })
      .mockResolvedValueOnce({ success: true, id: 'v-2' });
    show();
    fireEvent.click(await (await row('Dazzle')).findByText(COPY.ask));
    const ASK = ADMIN_COPY.addVenue.ask;
    fireEvent.click(screen.getByText(ASK.copy));
    expect(await screen.findByText(ASK.failed)).toBeVisible();
    expect(askPermission).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(ASK.copied));
    await waitFor(() => expect(askPermission).toHaveBeenCalledWith('v-2'));
    expect(createDraft.mock.calls.map(([body]) => body.get('slug'))).toEqual([
      'dazzle',
      'dazzle',
      'dazzle-2',
    ]);
    vi.unstubAllGlobals();
  });
});
