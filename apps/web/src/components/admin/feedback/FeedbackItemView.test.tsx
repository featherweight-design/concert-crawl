// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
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
import { ISSUE_TYPE } from './github-issue';

// P47-19 PR 4b: the Feedback item (`07/a-feedback-item-in-flow`,
// `07/feedback-item-mobile`, addendum 7 `02-error-reports`, `03-…`).

const auth = vi.hoisted(() => ({ getToken: async () => 'token' }));
vi.mock('@clerk/nextjs', () => ({ useAuth: () => auth }));

// The URL is the item's one source: `replace` writes the search and the
// mocked `useSearchParams` re-renders on it.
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
    replace: vi.fn(),
    refresh: vi.fn(),
  };
});
vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react');
  const router = {
    push: vi.fn(),
    replace: (href: string) => {
      nav.replace(href);
      nav.set(new URL(href, 'https://admin.test').search);
    },
    refresh: nav.refresh,
  };
  return {
    useRouter: () => router,
    useSearchParams: () =>
      new URLSearchParams(useSyncExternalStore(nav.subscribe, nav.get)),
  };
});

const COPY = ADMIN_COPY.feedback.item;
const ROW = ADMIN_COPY.feedback.row;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const phone = (on: boolean) => {
  window.matchMedia = vi.fn().mockImplementation(() => ({
    matches: on,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
};

const item = (over: Partial<AdminFeedbackItem> = {}): AdminFeedbackItem => ({
  id: 'f1',
  userId: 'user_1',
  submittedBy: 'mira.k',
  pageUrl: 'https://concertcrawl.app/e/vince-staples',
  category: 'bug',
  message:
    'Map button does nothing on iPhone\nTapped Directions and nothing happened.',
  metadata: { device: 'iPhone · Safari 18', build: '0.42.1' },
  // Read, so opening it sends nothing; the mark-read tests use unread.
  status: 'read',
  adminNotes: null,
  issueUrl: null,
  // 9:14 PM on Nov 8 in Mountain Time.
  createdAt: '2026-11-09T04:14:00Z',
  resolvedBy: null,
  resolvedAt: null,
  reply: null,
  ...over,
});

const ERROR_REPORT = item({
  id: 'e1',
  submittedBy: 'dlo',
  pageUrl: 'https://concertcrawl.app/watching',
  message:
    'Opening a show from a notification. Tapped it and the page went blank.',
  metadata: {
    source: 'error',
    doing: 'Opening a show from a notification',
    build: '0.42.1',
    device: 'iPhone · Safari 18',
    digest: 'c-7f3a91d2',
    sentryEventId: '4b1e2c3d4e5f6a7b8c9d0e1f2a3b09ac',
  },
});

const COUNTS: AdminFeedbackCounts = {
  unread: 3,
  toRead: 4,
  done: 41,
  kinds: { bugs: 2, ideas: 1, shows: 1, venues: 1 },
};

let rows: AdminFeedbackItem[];
let patchStatus: number;
let fetchMock: ReturnType<typeof vi.fn>;
const listCalls = () =>
  fetchMock.mock.calls.filter(
    ([input, init]) =>
      new URL(String(input)).pathname === '/v1/admin/feedback' &&
      init?.method !== 'PATCH',
  );
const patches = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'PATCH')
    .map(([input, init]) => ({
      path: new URL(String(input)).pathname,
      body: JSON.parse(String(init?.body)) as Record<string, string>,
    }));

beforeEach(() => {
  phone(false);
  nav.set('');
  nav.replace.mockClear();
  rows = [item()];
  patchStatus = 200;
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (init?.method === 'PATCH')
      return json({ success: patchStatus < 400 }, patchStatus);
    if (url.pathname === '/v1/admin/feedback/counts')
      return json({ success: true, data: COUNTS });
    return json({ success: true, data: rows });
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Renders the list and opens its first row. */
const openFirst = async () => {
  render(<FeedbackView />);
  fireEvent.click((await screen.findAllByTestId('feedback-row'))[0]!);
  return screen.findByTestId('feedback-item');
};

const fieldKeys = () =>
  screen
    .getAllByTestId(/^feedback-field-/)
    .map((el) => el.dataset['testid']?.replace('feedback-field-', ''));

const button = (name: string) => screen.getByRole('button', { name });

describe('opening an item', () => {
  it('opens a row in the side panel on desktop, at ?item=, and closes it', async () => {
    await openFirst();
    expect(nav.replace).toHaveBeenLastCalledWith(
      '/admin/operations?tab=feedback&item=f1',
    );
    const panel = screen.getByTestId('side-panel');
    expect(
      within(panel).getByRole('heading', {
        name: 'Map button does nothing on iPhone',
      }),
    ).toBeInTheDocument();
    expect(within(panel).getByText('Nov 8 · 9:14 PM')).toBeInTheDocument();
    expect(screen.queryByTestId('phone-item-page')).toBeNull();
    // The row keeps the harness's stem.
    expect(screen.getByTestId('feedback-row')).toHaveAccessibleName(
      new RegExp(`^${ROW.expandLabel}`),
    );

    fireEvent.click(button(ADMIN_COPY.panel.close));
    expect(nav.replace).toHaveBeenLastCalledWith('/admin/operations');
    expect(screen.queryByTestId('side-panel')).toBeNull();
  });

  it('opens a row as a page on the phone, back to Feedback, actions pinned', async () => {
    phone(true);
    await openFirst();
    const page = screen.getByTestId('phone-item-page');
    expect(screen.queryByTestId('side-panel')).toBeNull();
    expect(screen.getByTestId('phone-item-back')).toHaveTextContent(
      ADMIN_COPY.feedback.title,
    );
    // No drawn menu, so no ⋯.
    expect(screen.queryByTestId('phone-item-more')).toBeNull();
    const footer = within(page).getByTestId('phone-item-footer');
    expect(
      within(footer).getByRole('button', { name: COPY.markDone }),
    ).toBeInTheDocument();
    expect(
      within(footer).getByRole('button', { name: COPY.replyPhone }),
    ).toBeEnabled();
    expect(within(footer).getByText(COPY.github)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('phone-item-back'));
    expect(screen.queryByTestId('phone-item-page')).toBeNull();
  });

  it('opens the item a link names', async () => {
    nav.set('?tab=feedback&item=f1');
    render(<FeedbackView />);
    expect(await screen.findByTestId('side-panel')).toBeInTheDocument();
  });
});

// A screenshot as the fan form sends it: an inline raster image.
const SHOT = 'data:image/png;base64,iVBORw0KGgo=';

describe('each kind', () => {
  it('never draws a screenshot that is a URL to fetch', async () => {
    rows = [
      item({ metadata: { screenshot: 'https://tracker.example/pixel.png' } }),
    ];
    await openFirst();
    expect(screen.queryByTestId('feedback-screenshot')).toBeNull();
  });

  it('draws a bug: its first line, the rest quoted, the screenshot and its lines', async () => {
    rows = [
      item({
        metadata: {
          device: 'iPhone · Safari 18',
          build: '0.42.1',
          screenshot: SHOT,
        },
      }),
    ];
    await openFirst();
    expect(screen.getByTestId('feedback-item-quote')).toHaveTextContent(
      '“Tapped Directions and nothing happened.”',
    );
    const shot = screen.getByTestId('feedback-screenshot');
    expect(shot).toHaveAttribute('src', SHOT);
    expect(shot).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(fieldKeys()).toEqual(['page', 'device', 'build', 'from']);
    expect(screen.getByTestId('feedback-field-page')).toHaveTextContent(
      'Event',
    );
    expect(
      within(screen.getByTestId('feedback-field-from')).getByRole('link', {
        name: '@mira.k',
      }),
    ).toHaveAttribute('href', '/admin/people/user_1');
  });

  it('draws an idea as a bug without a screenshot, and no quote for one line', async () => {
    rows = [item({ category: 'idea', message: 'Paste a ticket link' })];
    await openFirst();
    expect(
      within(screen.getByTestId('side-panel')).getByText(ADMIN_COPY.kind.idea),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('feedback-item-quote')).toBeNull();
    expect(screen.queryByTestId('feedback-screenshot')).toBeNull();
    expect(button(COPY.reply)).toBeEnabled();
  });

  it('draws an error report: one quote, every line, Copy, Mark done and GitHub only', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    rows = [ERROR_REPORT];
    await openFirst();
    expect(
      screen.getByRole('heading', {
        name: 'Something went wrong on Watching',
      }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('feedback-item-quote')).toHaveTextContent(
      `“${ERROR_REPORT.message}”`,
    );
    expect(fieldKeys()).toEqual([
      'page',
      'doing',
      'build',
      'device',
      'errorId',
      'sentryEvent',
      'from',
    ]);
    // The long event id is drawn by its ends, and copied whole.
    expect(screen.getByTestId('feedback-field-sentryEvent')).toHaveTextContent(
      '4b1e…09ac',
    );
    fireEvent.click(button(COPY.copyLabel(COPY.fields.sentryEvent)));
    expect(writeText).toHaveBeenCalledWith('4b1e2c3d4e5f6a7b8c9d0e1f2a3b09ac');
    fireEvent.click(button(COPY.copyLabel(COPY.fields.errorId)));
    expect(writeText).toHaveBeenLastCalledWith('c-7f3a91d2');
    expect(await screen.findAllByText(COPY.copied)).not.toHaveLength(0);

    expect(screen.queryByRole('button', { name: COPY.reply })).toBeNull();
    expect(screen.getByText(COPY.errorFootnote)).toBeInTheDocument();
  });

  it('leaves out an error report line with no value', async () => {
    rows = [
      item({
        id: 'e2',
        submittedBy: null,
        userId: null,
        category: 'error_report',
        metadata: { source: 'error', digest: 'c-1' },
      }),
    ];
    await openFirst();
    // No user behind it: From says Sentry, unlinked. No device named: Unknown.
    expect(fieldKeys()).toEqual(['page', 'device', 'errorId', 'from']);
    expect(screen.getByTestId('feedback-field-device')).toHaveTextContent(
      COPY.unknownDevice,
    );
    expect(screen.getByTestId('feedback-field-from')).toHaveTextContent(
      ROW.sentry,
    );
    expect(
      within(screen.getByTestId('feedback-field-from')).queryByRole('link'),
    ).toBeNull();
  });

  it('draws a venue suggestion: the set title, the message, From and Sent from', async () => {
    rows = [
      item({
        category: 'venue_suggestion',
        pageUrl: 'https://concertcrawl.app/venues',
        message: 'Dazzle on Curtis has jazz almost every night',
        metadata: null,
      }),
    ];
    await openFirst();
    expect(
      screen.getByRole('heading', { name: COPY.venueTitle }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('feedback-item-quote')).toHaveTextContent(
      '“Dazzle on Curtis has jazz almost every night”',
    );
    expect(fieldKeys()).toEqual(['from', 'sentFrom']);
    expect(screen.queryByRole('button', { name: COPY.reply })).toBeNull();
    expect(button(COPY.markDone)).toBeInTheDocument();
    // Start adding it opens Add a venue from this suggestion; it is a link,
    // so it never marks the item done.
    expect(
      screen.getByRole('link', { name: COPY.startAdding }),
    ).toHaveAttribute('href', '/admin/venues/new?from=f1');
    // Neither suggestion board draws GitHub.
    expect(screen.queryByRole('link', { name: COPY.github })).toBeNull();
  });

  it('draws a missing show: its title, fields in board order, Add the show and no GitHub', async () => {
    rows = [
      item({
        category: 'missing_show',
        message: 'Saw it on their Instagram',
        metadata: null,
        missingShow: {
          venueId: 'v1',
          venueName: 'The Gothic',
          artist: 'Fontaines D.C.',
          eventDate: '2026-12-12',
          link: 'https://www.dice.fm/event/fontaines-dc-church',
          lastCrawledAt: '2026-11-09T10:04:00Z',
          upcomingCount: 15,
          listed: false,
          listedThatNight: [],
          alsoToldUs: [
            { handle: 'sam', createdAt: '2026-11-09T05:00:00Z' },
            { handle: null, createdAt: '2026-11-09T05:30:00Z' },
          ],
          listedByCrawlAt: null,
        },
      }),
    ];
    await openFirst();
    expect(
      screen.getByRole('heading', {
        name: COPY.showTitle('Fontaines D.C.', 'The Gothic'),
      }),
    ).toBeInTheDocument();
    expect(fieldKeys()).toEqual([
      'from',
      'alsoToldUs',
      'venue',
      'date',
      'link',
      'lastCrawl',
      'listedThatNight',
      'sentFrom',
    ]);
    expect(screen.getByTestId('feedback-field-alsoToldUs')).toHaveTextContent(
      '@sam, 1 other',
    );
    expect(screen.getByTestId('feedback-field-date')).toHaveTextContent(
      'Sat, Dec 12',
    );
    expect(
      screen.getByTestId('feedback-field-listedThatNight'),
    ).toHaveTextContent(COPY.nothingThatNight);
    expect(screen.getByTestId('feedback-field-lastCrawl')).toHaveTextContent(
      'not this one',
    );
    // The link shows its host only, and is an external link, never fetched.
    const link = within(screen.getByTestId('feedback-field-link')).getByRole(
      'link',
    );
    expect(link).toHaveTextContent('dice.fm');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    expect(button(COPY.addTheShow)).toBeInTheDocument();
    expect(button(COPY.markDone)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: COPY.github })).toBeNull();
    expect(screen.getByText(COPY.showFootnote)).toBeInTheDocument();
  });

  it('puts a phone suggestion’s date under its 22px title', async () => {
    phone(true);
    rows = [
      item({
        category: 'venue_suggestion',
        message: 'Dazzle on Curtis',
        metadata: null,
      }),
    ];
    await openFirst();
    expect(screen.getByRole('heading', { name: COPY.venueTitle })).toHaveStyle({
      fontSize: '22px',
    });
    expect(screen.getByTestId('feedback-item-when')).toHaveTextContent(
      'Nov 8 · 9:14 PM',
    );
  });

  it('names an unreadable user agent Unknown device, and reads a known one', async () => {
    rows = [
      item({ id: 'u1', metadata: { userAgent: 'curl/8.0' } }),
      item({
        id: 'u2',
        metadata: {
          userAgent:
            'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        },
      }),
    ];
    await openFirst();
    expect(screen.getByTestId('feedback-field-device')).toHaveTextContent(
      COPY.unknownDevice,
    );
    fireEvent.click(screen.getAllByTestId('feedback-row')[1]!);
    await waitFor(() =>
      expect(screen.getByTestId('feedback-field-device')).not.toHaveTextContent(
        COPY.unknownDevice,
      ),
    );
  });
});

describe('Copy', () => {
  it("says Couldn't copy when the clipboard refuses, or there is none", async () => {
    rows = [ERROR_REPORT];
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      configurable: true,
    });
    await openFirst();
    fireEvent.click(button(COPY.copyLabel(COPY.fields.errorId)));
    await waitFor(() =>
      expect(
        screen
          .getAllByRole('status')
          .some((el) => el.textContent === COPY.copyFailed),
      ).toBe(true),
    );
    cleanup();
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });
    await openFirst();
    fireEvent.click(button(COPY.copyLabel(COPY.fields.errorId)));
    expect(
      screen
        .getAllByRole('status')
        .some((el) => el.textContent === COPY.copyFailed),
    ).toBe(true);
  });
});

describe('the GitHub issue', () => {
  const issue = (href: string) => {
    const url = new URL(href);
    return {
      body: url.searchParams.get('body') ?? '',
      labels: url.searchParams.get('labels')?.split(',') ?? [],
    };
  };

  it('names the reporter by handle, never by Clerk id', async () => {
    await openFirst();
    const { body } = issue(
      screen.getByRole('link', { name: COPY.github }).getAttribute('href')!,
    );
    expect(body).toContain('- From: @mira.k');
    expect(body).not.toContain('user_1');
    cleanup();
    rows = [item({ submittedBy: null })];
    await openFirst();
    const bare = issue(
      screen.getByRole('link', { name: COPY.github }).getAttribute('href')!,
    );
    expect(bare.body).not.toContain('From:');
    expect(bare.body).not.toContain('user_1');
  });

  it.each([
    ['bug', 'type: bug'],
    ['error_report', 'type: bug'],
    ['idea', 'type: feature'],
    ['praise', 'type: polish'],
    ['other', 'type: polish'],
  ] as const)('labels a %s %s', async (category, type) => {
    rows = [item({ category })];
    await openFirst();
    const { labels } = issue(
      screen.getByRole('link', { name: COPY.github }).getAttribute('href')!,
    );
    expect(labels).toEqual([
      type,
      'source: beta-feedback',
      'phase: beta',
      'priority: normal',
    ]);
  });

  it('labels a venue suggestion a feature (there is no venue label)', () => {
    expect(ISSUE_TYPE.venue_suggestion).toBe('type: feature');
  });
});

describe('Reply', () => {
  const FORM = COPY.replyForm;
  const REPLIED = {
    body: 'Fixed tonight.',
    sentAt: new Date().toISOString(),
    sentBy: 'hugh',
    emailed: false,
  };
  /** Answers the reply POST, and the item's own GET, with these. */
  const answering = (reply: () => Response | Promise<Response>) => {
    const listed = globalThis.fetch;
    fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const { pathname } = new URL(input);
      if (init?.method === 'POST' && pathname.endsWith('/f1/reply'))
        return reply();
      if (pathname === '/v1/admin/feedback/f1' && !init?.method)
        return json({
          success: true,
          data: item({
            status: 'resolved',
            resolvedBy: 'hugh',
            reply: REPLIED,
          }),
        });
      return listed(input, init);
    });
    vi.stubGlobal('fetch', fetchMock);
  };
  const posts = () =>
    fetchMock.mock.calls
      .filter(([, init]) => init?.method === 'POST')
      .map(([, init]): unknown => JSON.parse(String(init?.body)));
  const write = async (body: string) => {
    await openFirst();
    fireEvent.click(screen.getByRole('button', { name: /^Reply/ }));
    fireEvent.change(
      screen.getByRole('textbox', { name: FORM.title('mira.k') }),
      { target: { value: body } },
    );
    fireEvent.click(button(FORM.send));
  };

  it('swaps the panel to the form, and keeps the draft through Back', async () => {
    await openFirst();
    fireEvent.click(button(COPY.reply));
    expect(
      screen.getByRole('dialog', { name: FORM.title('mira.k') }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(FORM.about('Map button does nothing on iPhone')),
    ).toBeInTheDocument();
    expect(screen.getByText(FORM.note(false))).toBeInTheDocument();
    expect(button(FORM.send)).toBeDisabled();
    const box = () =>
      screen.getByRole('textbox', { name: FORM.title('mira.k') });
    fireEvent.change(box(), { target: { value: 'Half a thought' } });
    fireEvent.click(button(FORM.back));
    expect(screen.getByTestId('feedback-item')).toBeInTheDocument();
    fireEvent.click(button(COPY.reply));
    expect(box()).toHaveValue('Half a thought');
  });

  it('is a sheet over the item on the phone', async () => {
    phone(true);
    await openFirst();
    fireEvent.click(button(COPY.replyPhone));
    const sheet = screen.getByTestId('admin-sheet');
    expect(within(sheet).getByText(FORM.notePhone(false))).toBeInTheDocument();
    expect(screen.getByTestId('phone-item-page')).toBeInTheDocument();
  });

  it('sends once, then shows the reply on its Done item with a toast', async () => {
    answering(() =>
      json({
        success: true,
        data: item({ status: 'resolved', resolvedBy: 'hugh', reply: REPLIED }),
      }),
    );
    await write('Fixed tonight.');
    expect(button(FORM.sending)).toBeDisabled();
    expect(await screen.findByText(FORM.sentTitle('mira.k'))).toBeVisible();
    expect(screen.getByText(FORM.sentDone)).toBeVisible();
    expect(posts()).toEqual([{ body: 'Fixed tonight.', markDone: true }]);
    const reply = screen.getByTestId('feedback-reply');
    expect(within(reply).getByText('Fixed tonight.')).toBeVisible();
    expect(within(reply).getByText(COPY.deliveredApp)).toBeVisible();
    expect(screen.getByTestId('feedback-item-done-line')).toHaveTextContent(
      COPY.repliedJustNow,
    );
    expect(button(COPY.reopen)).toBeEnabled();
    expect(screen.queryByRole('button', { name: COPY.reply })).toBeNull();
  });

  it('keeps the text on a failure, and Try again sends it', async () => {
    let status = 502;
    answering(() =>
      status === 502
        ? json({ success: false }, 502)
        : json({ success: true, data: item({ reply: REPLIED }) }),
    );
    await write('Fixed tonight.');
    expect(await screen.findByText(FORM.nothingSent)).toBeVisible();
    expect(
      screen.getByRole('textbox', { name: FORM.title('mira.k') }),
    ).toHaveValue('Fixed tonight.');
    status = 200;
    fireEvent.click(button(ADMIN_COPY.states.saveFailed.tryAgain));
    expect(await screen.findByTestId('feedback-reply')).toBeInTheDocument();
    expect(posts()).toHaveLength(2);
  });

  it('does not claim nothing was sent when no answer came back', async () => {
    await openFirst();
    // The whole connection drops, the list's own reads included.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('network'))),
    );
    fireEvent.click(button(COPY.reply));
    const box = screen.getByRole('textbox', { name: FORM.title('mira.k') });
    expect(box).toHaveFocus();
    fireEvent.change(box, { target: { value: 'Fixed tonight.' } });
    fireEvent.click(button(FORM.send));
    expect(await screen.findByText(FORM.unsure)).toBeVisible();
    expect(box).toHaveValue('Fixed tonight.');
    expect(screen.queryByText(FORM.nothingSent)).toBeNull();
  });

  it('shows the sent reply when an earlier try had gone out', async () => {
    answering(() => json({ success: false, reason: 'already_replied' }, 409));
    await write('Fixed tonight.');
    expect(await screen.findByTestId('feedback-reply')).toBeInTheDocument();
    expect(screen.queryByText(FORM.failed)).toBeNull();
  });

  it('does not claim nothing was sent on a gateway error', async () => {
    answering(() => new Response('Gateway Timeout', { status: 504 }));
    await write('Fixed tonight.');
    expect(await screen.findByText(FORM.unsure)).toBeVisible();
  });

  it('says the text was not sent when a different reply already went out', async () => {
    answering(() => json({ success: false, reason: 'already_replied' }, 409));
    await write('A second thought.');
    expect(await screen.findByText(FORM.alreadyReplied)).toBeVisible();
    expect(screen.getByText(FORM.alreadyRepliedBody)).toBeVisible();
    expect(screen.queryByText(FORM.sentTitle('mira.k'))).toBeNull();
    expect(screen.getByText('Fixed tonight.')).toBeVisible();
  });

  it('offers no Try again to someone who left', async () => {
    answering(() => json({ success: false, reason: 'reporter_left' }, 409));
    await write('Fixed tonight.');
    expect(await screen.findByText(FORM.reporterLeft)).toBeVisible();
    expect(
      screen.queryByRole('button', {
        name: ADMIN_COPY.states.saveFailed.tryAgain,
      }),
    ).toBeNull();
  });

  it('stays off once replied, reopened or not', async () => {
    rows = [item({ reply: REPLIED })];
    await openFirst();
    expect(screen.queryByRole('button', { name: COPY.reply })).toBeNull();
    expect(screen.getByText(COPY.deliveredApp)).toBeVisible();
  });

  it('is hidden with no user to reply to', async () => {
    rows = [item({ userId: null, submittedBy: null })];
    await openFirst();
    expect(screen.queryByRole('button', { name: COPY.reply })).toBeNull();
    // A bug with no handle names no one.
    expect(screen.queryByTestId('feedback-field-from')).toBeNull();
  });
});

describe('the actions', () => {
  it('Mark done PATCHes resolved, closes the item and re-reads the list', async () => {
    await openFirst();
    const before = listCalls().length;
    fireEvent.click(button(COPY.markDone));
    await waitFor(() =>
      expect(patches()).toEqual([
        { path: '/v1/admin/feedback/f1', body: { status: 'resolved' } },
      ]),
    );
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
    expect(nav.replace).toHaveBeenLastCalledWith('/admin/operations');
    expect(nav.refresh).toHaveBeenCalled();
  });

  it('opens GitHub on a new issue, or the linked one', async () => {
    await openFirst();
    const link = screen.getByRole('link', { name: COPY.github });
    expect(link.getAttribute('href')).toMatch(
      /^https:\/\/github\.com\/featherweight-design\/concert-crawl\/issues\/new\?title=/,
    );
    cleanup();
    rows = [item({ issueUrl: 'https://github.com/o/r/issues/9' })];
    await openFirst();
    expect(screen.getByRole('link', { name: COPY.github })).toHaveAttribute(
      'href',
      'https://github.com/o/r/issues/9',
    );
  });

  it('shows a failed PATCH in the item, and Try again sends it again', async () => {
    patchStatus = 500;
    await openFirst();
    fireEvent.click(button(COPY.markDone));
    const alert = await screen.findByTestId('save-failed');
    expect(alert).toHaveTextContent(COPY.failed.markDone);
    expect(alert).toHaveTextContent(COPY.failed.stillToRead);
    expect(screen.getByTestId('side-panel')).toBeInTheDocument();

    patchStatus = 200;
    fireEvent.click(
      within(alert).getByRole('button', {
        name: ADMIN_COPY.states.saveFailed.tryAgain,
      }),
    );
    await waitFor(() => expect(patches()).toHaveLength(2));
    await waitFor(() => expect(screen.queryByTestId('side-panel')).toBeNull());
  });

  it('saves the note when you leave it', async () => {
    await openFirst();
    const note = screen.getByLabelText(COPY.note);
    expect(note).toHaveAttribute('placeholder', COPY.notePlaceholder);
    fireEvent.change(note, { target: { value: 'Probably the maps:// link' } });
    fireEvent.blur(note);
    await waitFor(() =>
      expect(patches()).toEqual([
        {
          path: '/v1/admin/feedback/f1',
          body: { adminNotes: 'Probably the maps:// link' },
        },
      ]),
    );
  });

  it('saves the note as you type, once it settles', async () => {
    await openFirst();
    vi.useFakeTimers();
    try {
      fireEvent.change(screen.getByLabelText(COPY.note), {
        target: { value: 'Seen it' },
      });
      expect(patches()).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1000);
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() =>
      expect(patches()[0]?.body).toEqual({ adminNotes: 'Seen it' }),
    );
  });

  it("says when the note didn't save", async () => {
    patchStatus = 500;
    await openFirst();
    const note = screen.getByLabelText(COPY.note);
    fireEvent.change(note, { target: { value: 'x1' } });
    fireEvent.blur(note);
    expect(await screen.findByTestId('save-failed')).toHaveTextContent(
      COPY.failed.note,
    );
  });
});

describe('a Done item', () => {
  const doneRow = (over: Partial<AdminFeedbackItem> = {}) =>
    item({
      status: 'resolved',
      resolvedBy: 'hugh',
      resolvedAt: '2026-11-03T18:00:00Z',
      ...over,
    });

  it('shows Done by, Reopen and GitHub, and no Mark done or Reply', async () => {
    rows = [doneRow()];
    await openFirst();
    expect(
      within(screen.getByTestId('feedback-item')).getByText(ROW.done),
    ).toBeVisible();
    // The pill says Done, so the line beside it starts at "by".
    expect(screen.getByTestId('feedback-item-done-line')).toHaveTextContent(
      /^by @hugh, Nov 3$/,
    );
    // `12/feedback-reopen-d`: From, then Page and Device.
    expect(fieldKeys().slice(0, 3)).toEqual(['from', 'page', 'device']);
    expect(screen.queryByRole('button', { name: COPY.markDone })).toBeNull();
    expect(screen.queryByRole('button', { name: COPY.reply })).toBeNull();
    expect(screen.getByRole('link', { name: COPY.github })).toBeInTheDocument();
    expect(screen.getByText(COPY.reopenFootnote)).toBeInTheDocument();
  });

  it('says "by @hugh" with no date, and nothing with no resolver', async () => {
    rows = [doneRow({ resolvedAt: null })];
    await openFirst();
    expect(screen.getByTestId('feedback-item-done-line')).toHaveTextContent(
      /^by @hugh$/,
    );
    cleanup();
    nav.set('');
    rows = [doneRow({ resolvedBy: null })];
    await openFirst();
    expect(screen.queryByTestId('feedback-item-done-line')).toBeNull();
  });

  const crawlFoundRow = () =>
    doneRow({
      category: 'missing_show',
      message: '',
      metadata: null,
      resolvedBy: null,
      resolvedAt: '2026-12-01T10:04:00Z',
      missingShow: {
        venueId: 'v1',
        venueName: 'Gothic Theatre',
        artist: 'Mannequin Pussy',
        eventDate: '2026-12-04',
        link: null,
        lastCrawledAt: '2026-12-01T10:04:00Z',
        upcomingCount: 15,
        listed: true,
        listedThatNight: ['Mannequin Pussy'],
        alsoToldUs: [],
        listedByCrawlAt: '2026-12-01T10:04:00Z',
      },
    });

  it('says which crawl listed a missing show that moved to Done by itself', async () => {
    rows = [crawlFoundRow()];
    await openFirst();
    // `04/admin-crawl-found-d`: no admin, so the crawl takes the line.
    expect(screen.getByTestId('feedback-item-done-line')).toHaveTextContent(
      COPY.crawlListedIt('Dec 1'),
    );
    expect(screen.getByTestId('feedback-field-lastCrawl')).toHaveTextContent(
      COPY.lastCrawlListedIt('Dec 1 · 3:04 AM'),
    );
    expect(screen.getByText(COPY.reopenFootnote)).toBeInTheDocument();
  });

  it('names the crawl that listed it, not a later one', async () => {
    const row = crawlFoundRow();
    rows = [
      {
        ...row,
        missingShow: row.missingShow && {
          ...row.missingShow,
          lastCrawledAt: '2026-12-05T10:04:00Z',
        },
      },
    ];
    await openFirst();
    expect(screen.getByTestId('feedback-field-lastCrawl')).toHaveTextContent(
      COPY.lastCrawlListedIt('Dec 1 · 3:04 AM'),
    );
  });

  it('forgets the crawl that listed it once Reopen moves it back', async () => {
    rows = [crawlFoundRow()];
    await openFirst();
    rows = [];
    fireEvent.click(button(COPY.reopen));
    expect(
      await screen.findByRole('button', { name: COPY.markDone }),
    ).toBeVisible();
    expect(
      screen.getByTestId('feedback-field-lastCrawl'),
    ).not.toHaveTextContent(COPY.lastCrawlListedIt('Dec 1 · 3:04 AM'));
  });

  it('Reopen PATCHes it back to unread, stays open as To read, and is not marked read again', async () => {
    rows = [doneRow()];
    await openFirst();
    const before = listCalls().length;
    // The Done list no longer holds it once it is reopened.
    rows = [];
    fireEvent.click(button(COPY.reopen));
    await waitFor(() =>
      expect(patches()).toEqual([
        { path: '/v1/admin/feedback/f1', body: { status: 'unread' } },
      ]),
    );
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
    expect(
      await screen.findByRole('button', { name: COPY.markDone }),
    ).toBeVisible();
    expect(screen.getByTestId('side-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('feedback-item-done-line')).toBeNull();
    expect(patches()).toHaveLength(1);
  });
});

describe('marking read on open', () => {
  it('PATCHes an unread item read once, and re-reads the counts', async () => {
    rows = [item({ status: 'unread' })];
    await openFirst();
    await waitFor(() =>
      expect(patches()).toEqual([
        { path: '/v1/admin/feedback/f1', body: { status: 'read' } },
      ]),
    );
    const counts = () =>
      fetchMock.mock.calls.filter(
        ([input]) =>
          new URL(String(input)).pathname === '/v1/admin/feedback/counts',
      ).length;
    await waitFor(() => expect(counts()).toBeGreaterThan(1));
    // The re-read re-rendered the item: still the one PATCH.
    expect(screen.getByTestId('feedback-item')).toBeInTheDocument();
    expect(patches()).toHaveLength(1);
  });

  it('marks an item a link opens', async () => {
    rows = [item({ status: 'unread' })];
    nav.set('?tab=feedback&item=f1');
    render(<FeedbackView />);
    await waitFor(() =>
      expect(patches()).toEqual([
        { path: '/v1/admin/feedback/f1', body: { status: 'read' } },
      ]),
    );
  });

  it.each([['read'], ['resolved'], ['flagged']] as const)(
    'sends nothing for a %s item',
    async (status) => {
      rows = [item({ status })];
      await openFirst();
      await screen.findByTestId('feedback-item');
      expect(patches()).toHaveLength(0);
    },
  );
});

describe('the open item and the URL', () => {
  it('opens nothing for an ?item= not in the list', async () => {
    nav.set('?tab=feedback&item=gone');
    render(<FeedbackView />);
    expect(await screen.findByTestId('feedback-row')).toBeInTheDocument();
    expect(screen.queryByTestId('side-panel')).toBeNull();
    expect(patches()).toHaveLength(0);
  });

  it('closes on Escape and gives focus back to the row', async () => {
    render(<FeedbackView />);
    const row = await screen.findByTestId('feedback-row');
    row.focus();
    fireEvent.click(row);
    const panel = await screen.findByTestId('side-panel');
    fireEvent.keyDown(panel, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('side-panel')).toBeNull());
    await waitFor(() =>
      expect(screen.getByTestId('feedback-row')).toHaveFocus(),
    );
  });

  it("never shows a note's late refusal on another item", async () => {
    rows = [item(), item({ id: 'f2', message: 'Second one' })];
    let refuse: (res: Response) => void = () => undefined;
    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        if (init?.method === 'PATCH')
          return new Promise<Response>((resolve) => {
            refuse = resolve;
          });
        if (url.pathname === '/v1/admin/feedback/counts')
          return json({ success: true, data: COUNTS });
        return json({ success: true, data: rows });
      },
    );
    await openFirst();
    const note = screen.getByLabelText(COPY.note);
    fireEvent.change(note, { target: { value: 'first' } });
    fireEvent.blur(note);
    // Open the second item while the first one's note is still saving.
    fireEvent.click(screen.getAllByTestId('feedback-row')[1]!);
    await screen.findByRole('heading', { name: 'Second one' });
    const before = listCalls().length;
    refuse(json({ success: false }, 500));
    // The refusal re-reads the list, so its handling has run.
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
    expect(screen.queryByTestId('save-failed')).toBeNull();
  });

  it('a Mark done that lands after another item opened leaves that item open', async () => {
    rows = [item(), item({ id: 'f2', message: 'Second one' })];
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
        return json({ success: true, data: rows });
      },
    );
    await openFirst();
    fireEvent.click(button(COPY.markDone));
    // The panel holds still mid-request, so the row is reached by URL.
    nav.set('?tab=feedback&item=f2');
    await screen.findByRole('heading', { name: 'Second one' });
    settle(json({ success: true }));
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(1));
    expect(
      screen.getByRole('heading', { name: 'Second one' }),
    ).toBeInTheDocument();
  });
});
