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
import type {
  AdminFeedbackCounts,
  AdminFeedbackItem,
} from '@concert-crawl/types';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { FeedbackView } from './FeedbackView';

// P47-19 PR 4a: the Feedback list (`07/feedback*`).

// One stable getToken, so the load effect never re-runs per render.
const auth = vi.hoisted(() => ({ getToken: async () => 'token' }));
vi.mock('@clerk/nextjs', () => ({ useAuth: () => auth }));
// `?item=` opens an item: `replace` writes the search, which re-renders.
const nav = vi.hoisted(() => {
  let search = '';
  const subs = new Set<() => void>();
  return {
    get: () => search,
    set: (next: string) => {
      search = next;
      subs.forEach((fn) => fn());
    },
    subscribe: (fn: () => void) => {
      subs.add(fn);
      return () => {
        subs.delete(fn);
      };
    },
  };
});
vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react');
  const router = {
    push: vi.fn(),
    refresh: vi.fn(),
    replace: (href: string) =>
      nav.set(new URL(href, 'https://admin.test').search),
  };
  return {
    useRouter: () => router,
    useSearchParams: () =>
      new URLSearchParams(useSyncExternalStore(nav.subscribe, nav.get)),
  };
});

const COPY = ADMIN_COPY.feedback;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const mockMatchMedia = (matches: boolean) => {
  window.matchMedia = vi.fn().mockImplementation(() => ({
    matches,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
};

const item = (over: Partial<AdminFeedbackItem> = {}): AdminFeedbackItem => ({
  id: 'f1',
  userId: 'user_1',
  submittedBy: 'mira.k',
  pageUrl: 'https://concertcrawl.app/artists/vince-staples',
  category: 'bug',
  message: 'Map button does nothing on iPhone',
  metadata: null,
  status: 'read',
  adminNotes: null,
  issueUrl: null,
  createdAt: '2026-11-08T18:00:00Z',
  resolvedBy: null,
  resolvedAt: null,
  reply: null,
  ...over,
});

const COUNTS: AdminFeedbackCounts = {
  unread: 3,
  toRead: 4,
  done: 41,
  kinds: { bugs: 2, ideas: 1, shows: 1, venues: 1 },
};

let list: (url: URL) => Response;
let fetchMock: ReturnType<typeof vi.fn>;
const listCalls = () =>
  fetchMock.mock.calls
    .map(([input]) => new URL(String(input)))
    .filter((url) => url.pathname === '/v1/admin/feedback');

beforeEach(() => {
  nav.set('');
  mockMatchMedia(false);
  list = () => json({ success: true, data: [item()] });
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname === '/v1/admin/feedback/counts')
      return json({ success: true, data: COUNTS });
    return list(url);
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const chip = (key: string) => screen.findByTestId(`feedback-chip-${key}`);

describe('FeedbackView (07/feedback)', () => {
  it('counts each chip and reads a kind inside To read', async () => {
    render(<FeedbackView />);
    const expected = [
      ['to_read', COPY.chips.to_read, '4'],
      ['bugs', COPY.chips.bugs, '2'],
      ['ideas', COPY.chips.ideas, '1'],
      ['venues', COPY.chips.venues, '1'],
      ['done', COPY.chips.done, '41'],
    ] as const;
    for (const [key, label, count] of expected) {
      expect(await chip(key)).toHaveTextContent(`${label}${count}`);
    }
    expect(await chip('to_read')).toHaveAttribute('aria-pressed', 'true');
    expect(listCalls()[0]?.searchParams.get('view')).toBe('to_read');
    expect(listCalls()[0]?.searchParams.has('kind')).toBe(false);

    fireEvent.click(await chip('bugs'));
    await waitFor(() =>
      expect(listCalls().at(-1)?.searchParams.get('kind')).toBe('bugs'),
    );
    expect(listCalls().at(-1)?.searchParams.get('view')).toBe('to_read');
    expect(await chip('bugs')).toHaveAttribute('aria-pressed', 'true');
  });

  it('hides the Venues chip on a phone', async () => {
    mockMatchMedia(true);
    render(<FeedbackView />);
    expect(await chip('bugs')).toBeInTheDocument();
    expect(screen.queryByTestId('feedback-chip-venues')).toBeNull();
  });

  it('titles a missing show by its artist and venue, since it has no message', async () => {
    list = () =>
      json({
        success: true,
        data: [
          item({
            category: 'missing_show',
            message: '',
            missingShow: {
              venueId: 'v1',
              venueName: 'Ogden Theatre',
              artist: 'Goose',
              eventDate: '2027-01-20',
              link: null,
              lastCrawledAt: null,
              upcomingCount: 0,
              listed: false,
              listedThatNight: [],
              alsoToldUs: [],
              listedByCrawlAt: null,
            },
          }),
        ],
      });
    render(<FeedbackView />);
    expect(await screen.findByTestId('feedback-row-title')).toHaveTextContent(
      COPY.item.showTitle('Goose', 'Ogden Theatre'),
    );
  });

  it("titles a row with the message's first line", async () => {
    list = () =>
      json({
        success: true,
        data: [item({ message: '\nCalendar skips Sundays\nSteps: open it' })],
      });
    render(<FeedbackView />);
    const title = await screen.findByTestId('feedback-row-title');
    expect(title).toHaveTextContent('Calendar skips Sundays');
    expect(screen.queryByText(/Steps: open it/)).toBeNull();
    expect(screen.getByText('@mira.k · Nov 8')).toBeInTheDocument();
  });

  it('marks only unread rows with the dot, and names Sentry for a handle-less error report', async () => {
    list = () =>
      json({
        success: true,
        data: [
          item({ id: 'a', status: 'unread' }),
          item({
            id: 'b',
            category: 'error_report',
            submittedBy: null,
            userId: null,
          }),
        ],
      });
    render(<FeedbackView />);
    const rows = await screen.findAllByTestId('feedback-row');
    expect(within(rows[0]!).getByTestId('feedback-unread-dot')).toBeVisible();
    expect(within(rows[1]!).queryByTestId('feedback-unread-dot')).toBeNull();
    expect(within(rows[1]!).getByText('Sentry · Nov 8')).toBeInTheDocument();
    // To read rows carry no right-side line.
    expect(screen.queryByTestId('feedback-done-by')).toBeNull();
    // The dot is decoration, so the row's name says unread.
    expect(rows[0]).toHaveAccessibleName(
      new RegExp(`${COPY.row.expandLabel}.*${COPY.row.unread}`),
    );
    expect(rows[1]).not.toHaveAccessibleName(new RegExp(COPY.row.unread));
  });

  it('marks Screenshot and Also in Needs you, and reads an error-page bug as ERROR REPORT (addendum 7)', async () => {
    list = () =>
      json({
        success: true,
        data: [
          item({
            id: 'a',
            status: 'unread',
            metadata: { screenshot: 'data:image/png;base64,AAAA' },
          }),
          item({
            id: 'b',
            status: 'unread',
            message: 'Something went wrong on Watching',
            metadata: { source: 'error', doing: 'Opening Watching' },
          }),
          item({ id: 'c', category: 'idea', status: 'unread' }),
          item({ id: 'd', status: 'read' }),
        ],
      });
    render(<FeedbackView />);
    const rows = await screen.findAllByTestId('feedback-row');
    const hints = (row: HTMLElement) =>
      within(row).queryByTestId('feedback-hints')?.textContent ?? null;
    expect(hints(rows[0]!)).toBe(
      `${COPY.row.screenshot}${COPY.row.separator}${COPY.row.alsoInNeedsYou}`,
    );
    expect(hints(rows[1]!)).toBe(COPY.row.alsoInNeedsYou);
    expect(
      within(rows[1]!).getByText(ADMIN_COPY.kind.errorReport),
    ).toBeInTheDocument();
    // Ideas never reach Needs you; a read bug has left it.
    expect(hints(rows[2]!)).toBeNull();
    expect(hints(rows[3]!)).toBeNull();
  });

  it('draws only an inline screenshot, with no referrer, and never a foreign URL', async () => {
    list = () =>
      json({
        success: true,
        data: [
          item({
            id: 'ok',
            status: 'unread',
            metadata: { screenshot: 'data:image/png;base64,AAAA' },
          }),
          item({
            id: 'foreign',
            status: 'unread',
            metadata: {
              screenshot: 'https://tracker.example.com/pixel.png',
              screenshotDataUrl: 'javascript:alert(1)',
            },
          }),
        ],
      });
    render(<FeedbackView />);
    const rows = await screen.findAllByTestId('feedback-row');
    const hints = (row: HTMLElement) =>
      within(row).queryByTestId('feedback-hints')?.textContent ?? '';
    expect(hints(rows[0]!)).toContain(COPY.row.screenshot);
    expect(hints(rows[1]!)).not.toContain(COPY.row.screenshot);

    fireEvent.click(rows[0]!);
    const shot = await screen.findByTestId('feedback-screenshot');
    expect(shot).toHaveAttribute('src', 'data:image/png;base64,AAAA');
    expect(shot).toHaveAttribute('referrerpolicy', 'no-referrer');

    // The item view draws no screenshot block at all for a foreign value.
    fireEvent.click(rows[1]!);
    await waitFor(() =>
      expect(screen.queryByTestId('feedback-screenshot')).toBeNull(),
    );
    expect(
      document.querySelector('img[src*="tracker.example.com"]'),
    ).toBeNull();
  });

  it("never names Sentry for a user's report whose handle is gone", async () => {
    list = () =>
      json({
        success: true,
        data: [item({ category: 'error_report', submittedBy: null })],
      });
    render(<FeedbackView />);
    const row = await screen.findByTestId('feedback-row');
    expect(within(row).getByText('Nov 8')).toBeInTheDocument();
    expect(within(row).queryByText(/Sentry/)).toBeNull();
  });

  it('falls back to To read when Venues is picked and the screen turns phone-width', async () => {
    const query = { matches: false, listeners: [] as (() => void)[] };
    window.matchMedia = vi.fn().mockImplementation(() => ({
      get matches() {
        return query.matches;
      },
      addEventListener: (_type: string, fn: () => void) =>
        query.listeners.push(fn),
      removeEventListener: vi.fn(),
    }));
    render(<FeedbackView />);
    fireEvent.click(await chip('venues'));
    await waitFor(() =>
      expect(listCalls().at(-1)?.searchParams.get('kind')).toBe('venues'),
    );
    query.matches = true;
    act(() => query.listeners.forEach((fn) => fn()));
    expect(await chip('to_read')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('feedback-chip-venues')).toBeNull();
  });

  it('re-reads the chip on screen when a status write settles after a chip change', async () => {
    let settle: (res: Response) => void = () => undefined;
    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        if (init?.method === 'PATCH')
          return new Promise<Response>((resolve) => {
            settle = resolve;
          });
        if (url.pathname === '/v1/admin/feedback/counts')
          return json({ success: true, data: COUNTS });
        return list(url);
      },
    );
    render(<FeedbackView />);
    fireEvent.click(await screen.findByTestId('feedback-row'));
    fireEvent.click(
      await screen.findByRole('button', { name: COPY.item.markDone }),
    );
    fireEvent.click(await chip('ideas'));
    await waitFor(() =>
      expect(listCalls().at(-1)?.searchParams.get('kind')).toBe('ideas'),
    );
    const before = listCalls().length;
    settle(json({ success: true }));
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
    expect(listCalls().at(-1)?.searchParams.get('kind')).toBe('ideas');
  });

  it('shows Done with search, who finished each, and the caption', async () => {
    render(<FeedbackView />);
    list = () =>
      json({
        success: true,
        data: [
          item({
            id: 'a',
            status: 'resolved',
            resolvedBy: 'hugh',
            resolvedAt: '2026-11-08T18:00:00Z',
          }),
          // 03:00 UTC is still Nov 7 in Mountain Time.
          item({
            id: 'b',
            status: 'resolved',
            resolvedAt: '2026-11-08T03:00:00Z',
          }),
          item({ id: 'c', status: 'archived' }),
        ],
      });
    fireEvent.click(await chip('done'));
    await waitFor(() =>
      expect(screen.getAllByTestId('feedback-done-by')).toHaveLength(3),
    );
    expect(
      screen.getAllByTestId('feedback-done-by').map((el) => el.textContent),
    ).toEqual(['Done by @hugh · Nov 8', 'Done · Nov 7', 'Done']);
    expect(screen.getByText(COPY.doneCaption)).toBeInTheDocument();
    expect(screen.queryByTestId('feedback-chip-bugs')).toBeNull();
    expect(screen.getByTestId('feedback-chip-to_read')).toBeInTheDocument();
    expect(listCalls().at(-1)?.searchParams.get('view')).toBe('done');

    fireEvent.change(screen.getByRole('searchbox', { name: COPY.search }), {
      target: { value: 'map' },
    });
    await waitFor(() =>
      expect(listCalls().at(-1)?.searchParams.get('search')).toBe('map'),
    );
    expect(listCalls().at(-1)?.searchParams.get('view')).toBe('done');
  });

  it('says All read when nothing is waiting', async () => {
    list = () => json({ success: true, data: [] });
    render(<FeedbackView />);
    expect(await screen.findByText(COPY.empty.title)).toBeInTheDocument();
    expect(screen.getByText(COPY.empty.body)).toBeInTheDocument();
  });

  it("falls into Couldn't load and retries", async () => {
    let fail = true;
    list = () =>
      fail
        ? json({ success: false }, 500)
        : json({ success: true, data: [item()] });
    render(<FeedbackView />);
    const retry = await screen.findByRole('button', {
      name: ADMIN_COPY.states.couldntLoad.tryAgain,
    });
    expect(screen.getByTestId('couldnt-load')).toBeInTheDocument();
    fail = false;
    fireEvent.click(retry);
    expect(await screen.findByTestId('feedback-row')).toBeInTheDocument();
    expect(screen.queryByTestId('couldnt-load')).toBeNull();
  });

  it('reports the unread count for the tab', async () => {
    const onCounts = vi.fn();
    render(<FeedbackView onCounts={onCounts} />);
    await waitFor(() => expect(onCounts).toHaveBeenCalledWith({ unread: 3 }));
  });
});

describe('an ?item= outside the loaded list', () => {
  const oneCalls = (id: string) =>
    fetchMock.mock.calls
      .map(([input, init]) => ({
        url: new URL(String(input)),
        method: init?.method ?? 'GET',
      }))
      .filter(
        (call) =>
          call.method === 'GET' &&
          call.url.pathname === `/v1/admin/feedback/${id}`,
      );
  const patchCalls = () =>
    fetchMock.mock.calls
      .filter(([, init]) => init?.method === 'PATCH')
      .map(([input, init]) => ({
        path: new URL(String(input)).pathname,
        body: String(init?.body),
      }));
  const done = (id: string, message = 'A done one') =>
    json({
      success: true,
      data: item({
        id,
        status: 'resolved',
        message,
        resolvedAt: '2026-11-09T18:00:00Z',
      }),
    });
  let one: (id: string) => Promise<Response>;
  beforeEach(() => {
    one = async (id) => done(id);
    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        const id = url.pathname.replace('/v1/admin/feedback/', '');
        if (id !== url.pathname && id !== 'counts' && !init?.method)
          return one(id);
        if (init?.method === 'PATCH') return json({ success: true });
        if (url.pathname === '/v1/admin/feedback/counts')
          return json({ success: true, data: COUNTS });
        return list(url);
      },
    );
  });

  it('reads the one item and opens it with a single read', async () => {
    nav.set('?tab=feedback&item=f9');
    render(<FeedbackView />);
    expect(await screen.findByTestId('feedback-item')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'A done one' }),
    ).toBeInTheDocument();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(oneCalls('f9')).toHaveLength(1);
  });

  it('opens nothing and clears the param on a 404', async () => {
    one = async () =>
      json({ success: false, error: 'Feedback not found' }, 404);
    nav.set('?tab=feedback&item=f9');
    render(<FeedbackView />);
    await waitFor(() => expect(nav.get()).not.toContain('item='));
    expect(screen.queryByTestId('feedback-item')).toBeNull();
    expect(oneCalls('f9')).toHaveLength(1);
  });

  it('drops a late answer after the item was closed', async () => {
    let answer: (res: Response) => void = () => undefined;
    one = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      });
    nav.set('?tab=feedback&item=f9');
    render(<FeedbackView />);
    await waitFor(() => expect(oneCalls('f9')).toHaveLength(1));
    act(() => nav.set('?tab=feedback'));
    await act(async () => {
      answer(json({ success: true, data: item({ id: 'f9' }) }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByTestId('feedback-item')).toBeNull();
    expect(nav.get()).toBe('?tab=feedback');
  });

  it('marks a fetched unread item read with exactly one PATCH', async () => {
    one = async (id) =>
      json({ success: true, data: item({ id, status: 'unread' }) });
    nav.set('?tab=feedback&item=f9');
    render(<FeedbackView />);
    await screen.findByTestId('feedback-item');
    await waitFor(() => expect(patchCalls()).toHaveLength(1));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(patchCalls()).toEqual([
      {
        path: '/v1/admin/feedback/f9',
        body: JSON.stringify({ status: 'read' }),
      },
    ]);
  });

  it('reads and opens the same id again after a close', async () => {
    nav.set('?tab=feedback&item=f9');
    render(<FeedbackView />);
    await screen.findByTestId('feedback-item');
    act(() => nav.set('?tab=feedback'));
    await waitFor(() =>
      expect(screen.queryByTestId('feedback-item')).toBeNull(),
    );
    act(() => nav.set('?tab=feedback&item=f9'));
    expect(await screen.findByTestId('feedback-item')).toBeInTheDocument();
    expect(oneCalls('f9')).toHaveLength(2);
  });

  it('shows only B when B is asked for while A is in flight', async () => {
    let answerA: (res: Response) => void = () => undefined;
    one = (id) =>
      id === 'fa'
        ? new Promise<Response>((resolve) => {
            answerA = resolve;
          })
        : Promise.resolve(done(id, 'Item B'));
    nav.set('?tab=feedback&item=fa');
    render(<FeedbackView />);
    await waitFor(() => expect(oneCalls('fa')).toHaveLength(1));
    act(() => nav.set('?tab=feedback&item=fb'));
    await screen.findByRole('heading', { name: 'Item B' });
    await act(async () => {
      answerA(done('fa', 'Item A'));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.getByRole('heading', { name: 'Item B' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Item A' })).toBeNull();
    expect(nav.get()).toContain('item=fb');
  });

  it('keeps the param on a 500 and reads again on a retry', async () => {
    one = async () => json({ success: false }, 500);
    nav.set('?tab=feedback&item=f9');
    render(<FeedbackView />);
    await waitFor(() => expect(oneCalls('f9')).toHaveLength(1));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(nav.get()).toContain('item=f9');
    expect(screen.queryByTestId('feedback-item')).toBeNull();
    one = async (id) => done(id);
    act(() => nav.set('?tab=feedback'));
    act(() => nav.set('?tab=feedback&item=f9'));
    expect(await screen.findByTestId('feedback-item')).toBeInTheDocument();
    expect(oneCalls('f9')).toHaveLength(2);
  });
});
