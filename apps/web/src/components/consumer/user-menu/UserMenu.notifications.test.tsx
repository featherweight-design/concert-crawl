// @vitest-environment jsdom

// #737 PR-C — the notification chrome that hangs off the account menu.
//
// Two things this file exists to nail down, because both have failed silently
// before: (1) the pip must NEVER appear for an anonymous visitor on EITHER
// trigger, and (2) the panel states hold in the desktop popover. On the phone
// the panel is a page (NotificationsPage.test.tsx), not a mode of the sheet.

import React from 'react';
import '@testing-library/jest-dom';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import {
  render,
  screen,
  cleanup,
  act,
  within,
  waitFor,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type * as NotificationsModule from '@/lib/notifications';
import type {
  ConsumerNotification,
  NotificationListResult,
} from '@/lib/notifications';
import { AccountMenuProvider, UserMenu } from './UserMenu';
import { BottomNav } from '@/components/consumer/bottom-nav/BottomNav';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { NOTIFICATIONS_COPY } from '@/components/consumer/notifications/definitions/copy';

const REPLY_COPY = CONSUMER_COPY.feedback.reply;
const LABELS = CONSUMER_COPY.userMenu.ariaLabels;

const fetchMe = vi.fn();
const patchMe = vi.fn();

vi.mock('@/lib/users', () => ({
  fetchMe: (...args: unknown[]) => fetchMe(...args),
  patchMe: (...args: unknown[]) => patchMe(...args),
}));

const fetchNotifications = vi.fn();
const markNotificationRead = vi.fn();
const markAllNotificationsRead = vi.fn();
const markPanelSeen = vi.fn();

// Partial: the category map imports the real parsers from this module, so only
// the four network calls are replaced.
vi.mock('@/lib/notifications', async (importOriginal) => ({
  ...(await importOriginal<typeof NotificationsModule>()),
  fetchNotifications: (...args: unknown[]) => fetchNotifications(...args),
  markNotificationRead: (...args: unknown[]) => markNotificationRead(...args),
  markAllNotificationsRead: (...args: unknown[]) =>
    markAllNotificationsRead(...args),
  markPanelSeen: (...args: unknown[]) => markPanelSeen(...args),
}));

let mockNames: { fullName?: string | null; firstName?: string | null } = {};

let mockAuth: {
  isSignedIn: boolean;
  isLoaded: boolean;
  userId: string | null;
  getToken: () => Promise<string | null>;
  sessionClaims: null;
};

vi.mock('@clerk/nextjs', () => ({
  useAuth: () => mockAuth,
  useUser: () => ({
    user: mockAuth.userId
      ? {
          id: mockAuth.userId,
          ...mockNames,
          emailAddresses: [{ emailAddress: 'hugh@example.com' }],
        }
      : null,
  }),
  useClerk: () => ({ signOut: vi.fn() }),
}));

let mockPathname = '/events';
const routerPush = vi.fn();

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: routerPush }),
}));

// The About row's flag; no /v1/flags fetch from these tests.
vi.mock('@/lib/queries/use-feature-flags', () => ({
  useFeatureFlag: () => ({ isLoading: false, enabled: true }),
}));

vi.mock('@/theme', () => ({
  useTheme: () => ({ theme: 'electric', setTheme: vi.fn() }),
}));

const notification = (
  over: Partial<ConsumerNotification> = {},
): ConsumerNotification => ({
  id: 'n1',
  category: 'watch.cancelled',
  title: 'The price for Geese at Bluebird Theater dropped from $41 to $28.',
  body: "Cheapest it's been since the on-sale.",
  actionUrl: '/events/e1',
  readAt: null,
  createdAt: '2026-07-24T18:10:00-06:00',
  metadata: null,
  ...over,
});

const page = (
  items: ConsumerNotification[],
  unreadCount: number,
  seenAt: string | null = null,
): NotificationListResult => ({
  items,
  unreadCount,
  seenAt,
  hasMore: false,
  nextCursor: null,
});

/** Widen (false) or narrow (true) the viewport around the `sm` breakpoint. */
function setViewport(isMobile: boolean): void {
  window.matchMedia = (query: string) => ({
    matches: isMobile,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  });
}

function signIn(): void {
  mockAuth = {
    isSignedIn: true,
    isLoaded: true,
    userId: 'user_1',
    getToken: async () => 'token',
    sessionClaims: null,
  };
}

beforeEach(() => {
  mockAuth = {
    isSignedIn: false,
    isLoaded: true,
    userId: null,
    getToken: async () => null,
    sessionClaims: null,
  };
  mockPathname = '/events';
  routerPush.mockReset();
  fetchMe.mockReset();
  fetchMe.mockResolvedValue({
    handle: 'hugh',
    avatarColor: 'signal',
    submissionCount: 0,
    submissionCounts: {
      total: 0,
      live: 0,
      pending: 0,
      priceChecks: 0,
      closed: 0,
    },
    theme: 'electric',
  });
  patchMe.mockReset();
  fetchNotifications.mockReset();
  fetchNotifications.mockResolvedValue(page([notification()], 1));
  markNotificationRead.mockReset();
  markNotificationRead.mockResolvedValue(undefined);
  markAllNotificationsRead.mockReset();
  markAllNotificationsRead.mockResolvedValue(0);
  markPanelSeen.mockReset();
  markPanelSeen.mockResolvedValue(new Date().toISOString());
  localStorage.clear();
  sessionStorage.clear();
  setViewport(false);
});

afterEach(cleanup);

function makeClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchInterval: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
}

async function renderChrome(
  ui: React.ReactNode = (
    <>
      <UserMenu />
      <BottomNav />
    </>
  ),
): Promise<void> {
  await act(async () => {
    render(
      <QueryClientProvider client={makeClient()}>
        <AccountMenuProvider>{ui}</AccountMenuProvider>
      </QueryClientProvider>,
    );
  });
}

const desktopTrigger = (): HTMLElement => {
  const [first] = screen.getAllByRole('button', {
    name: (name) => name.startsWith('Account menu'),
  });
  if (!first) throw new Error('no account-menu trigger rendered');
  return first;
};

const navTrigger = (): HTMLElement =>
  within(
    screen.getByRole('navigation', {
      name: CONSUMER_COPY.bottomNav.nav.ariaLabel,
    }),
  ).getByRole('button', { name: (name) => name.startsWith('Account menu') });

async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.click();
  });
}

/** Every pip in the tree, found by the class the reduced-motion rule targets. */
const pips = (): Element[] =>
  Array.from(document.querySelectorAll('.notif-pip'));

describe('#737 pip — anonymous visitors', () => {
  it('never renders a pip on either trigger when signed out', async () => {
    // Even if a stale cache handed the provider a count, `isSignedIn` is the
    // hard gate: notifications belong to an account that does not exist here.
    fetchNotifications.mockResolvedValue(page([notification()], 5));
    await renderChrome();

    expect(pips()).toHaveLength(0);
    // The query itself must stay disabled — no token, no request.
    expect(fetchNotifications).not.toHaveBeenCalled();
    expect(desktopTrigger().getAttribute('aria-label')).toBe(
      LABELS.accountMenuSignedOut,
    );
    expect(navTrigger().getAttribute('aria-label')).toBe(
      LABELS.accountMenuSignedOut,
    );
  });

  it('gives a signed-out visitor no inbox strip in the menu body', async () => {
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());

    expect(screen.queryByText(NOTIFICATIONS_COPY.menuRow)).toBeNull();
    expect(screen.queryByText(NOTIFICATIONS_COPY.panelTitle)).toBeNull();
  });
});

describe('#737 pip — signed in', () => {
  it('rides both triggers and puts the count in each accessible name', async () => {
    signIn();
    fetchNotifications.mockResolvedValue(page([notification()], 3));
    await renderChrome();

    expect(pips()).toHaveLength(2);
    for (const trigger of [desktopTrigger(), navTrigger()]) {
      expect(trigger.getAttribute('aria-label')).toBe(
        LABELS.accountMenuUnread(3),
      );
    }
  });

  it('uses the singular noun for a single unread', async () => {
    signIn();
    fetchNotifications.mockResolvedValue(page([notification()], 1));
    await renderChrome();

    expect(desktopTrigger().getAttribute('aria-label')).toBe(
      'Account menu, 1 unread notification',
    );
  });

  it('drops the pip and the count label at zero unread', async () => {
    signIn();
    fetchNotifications.mockResolvedValue(page([], 0));
    await renderChrome();

    expect(pips()).toHaveLength(0);
    expect(desktopTrigger().getAttribute('aria-label')).toBe(
      LABELS.accountMenu,
    );
  });

  it('still shows the pip while the bottom-nav avatar is a skeleton', async () => {
    signIn();
    // A profile fetch that never settles is exactly the window where a pip
    // would otherwise be swallowed — the one signal that something happened.
    fetchMe.mockReturnValue(new Promise(() => {}));
    await renderChrome(<BottomNav />);

    expect(screen.getByTestId('me-avatar-skeleton')).toBeInTheDocument();
    await waitFor(() => expect(pips()).toHaveLength(1));
  });

  it('announces the count in a polite live region, empty at zero', async () => {
    signIn();
    fetchNotifications.mockResolvedValue(page([notification()], 2));
    await renderChrome(<UserMenu />);

    const live = screen.getByRole('status');
    expect(live).toHaveAttribute('aria-live', 'polite');
    expect(live).toHaveTextContent(LABELS.unreadAnnouncement(2));

    cleanup();
    fetchNotifications.mockResolvedValue(page([], 0));
    await renderChrome(<UserMenu />);
    expect(screen.getByRole('status')).toHaveTextContent('');
  });
});

// SEEN ≠ READ. The dot answers "anything since you last looked?", so the
// watermark — not the read stamps — decides whether it is drawn. Before this,
// `notifications_seen_at` was written on every open and read by nothing, which
// meant opening the panel did not clear the pip at all.
// The tour runs after sign-up now, so this row is the only way back into it
// for an account that has already been through — or skipped it.
describe('the account menu carries a way back into the tour', () => {
  it('links a signed-in reader to the tour in its visiting mode', async () => {
    signIn();
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());

    const rows = CONSUMER_COPY.userMenu.rows;
    const link = screen.getByRole('link', { name: rows.howItWorks });
    // `entry=menu` is what turns the rail from "Skip" into "Close". Without
    // it the row still reaches the tour and reads as a funnel step.
    expect(link.getAttribute('href')).toBe(rows.howItWorksHref);
    expect(rows.howItWorksHref).toContain('entry=menu');
  });

  it('sends a signed-out visitor to sign-up instead, since the tour needs an account', async () => {
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());

    const signedOut = CONSUMER_COPY.userMenu.signedOut;
    expect(
      screen
        .getByRole('link', { name: signedOut.howItWorks })
        .getAttribute('href'),
    ).toBe('/sign-up');
  });
});

describe('#737 pip — the seen watermark', () => {
  const OLD = '2026-07-24T18:00:00Z';
  const NEW = '2026-07-24T20:00:00Z';
  const WATERMARK = '2026-07-24T19:00:00Z';

  it('shows NO pip when every unread row predates the watermark', async () => {
    signIn();
    fetchNotifications.mockResolvedValue(
      page([notification({ createdAt: OLD })], 1, WATERMARK),
    );
    await renderChrome();

    expect(fetchNotifications).toHaveBeenCalled();
    expect(pips()).toHaveLength(0);
    // The row is still UNREAD — only the dot is down. A sighted user can see
    // that row sitting in the panel; gating the LABEL on the dot would delete
    // that fact for a screen-reader user at the moment they went looking for
    // it. So the words survive the watermark even though the dot does not.
    expect(desktopTrigger().getAttribute('aria-label')).toBe(
      LABELS.accountMenuUnread(1),
    );
    expect(navTrigger().getAttribute('aria-label')).toBe(
      LABELS.accountMenuUnread(1),
    );
    // The live region is the one thing that DOES follow the dot: it announces
    // arrivals, and re-reading a standing count the user already heard is
    // noise, not news.
    expect(screen.getByRole('status')).toHaveTextContent('');
  });

  it('shows a pip when an unread row postdates the watermark', async () => {
    signIn();
    fetchNotifications.mockResolvedValue(
      page([notification({ createdAt: NEW })], 1, WATERMARK),
    );
    await renderChrome();

    await waitFor(() => expect(pips()).toHaveLength(2));
    // The dot says "something arrived"; the words still count what is waiting.
    expect(desktopTrigger().getAttribute('aria-label')).toBe(
      LABELS.accountMenuUnread(1),
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      LABELS.unreadAnnouncement(1),
    );
  });

  it('clears the pip when the panel is opened, without marking anything read', async () => {
    signIn();
    let seenAt: string | null = null;
    fetchNotifications.mockImplementation(async () =>
      page([notification({ createdAt: NEW })], 1, seenAt),
    );
    markPanelSeen.mockImplementation(async () => {
      seenAt = '2026-07-24T21:00:00Z';
      return seenAt;
    });
    await renderChrome();
    await waitFor(() => expect(pips()).toHaveLength(2));

    await click(desktopTrigger());
    await click(
      screen.getByRole('button', { name: NOTIFICATIONS_COPY.seeAll(1) }),
    );

    // The strip's own static pip lives inside the menu body, which the panel
    // has now replaced — so every remaining pip is a trigger pip.
    await waitFor(() => expect(pips()).toHaveLength(0));
    expect(markPanelSeen).toHaveBeenCalledTimes(1);
    expect(markNotificationRead).not.toHaveBeenCalled();
    expect(markAllNotificationsRead).not.toHaveBeenCalled();
  });
});

describe('account menu identity (addendum 2 item 25)', () => {
  beforeEach(() => {
    mockNames = {};
  });

  it('shows @handle with no founder eyebrow', async () => {
    signIn();
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());

    expect(screen.getByText('@hugh')).toBeInTheDocument();
    expect(screen.queryByText(/founder/i)).toBeNull();
  });

  it('draws the identity ring at the board size (46px)', async () => {
    signIn();
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());

    const dialog = screen.getByRole('dialog');
    const ring = Array.from(
      dialog.querySelectorAll<HTMLElement>('[aria-hidden="true"]'),
    ).find((el) => el.style.width === '46px' && el.style.height === '46px');
    expect(ring).toBeDefined();
  });

  it('leads Sign out with the board arrow glyph, not the door', async () => {
    signIn();
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());

    const row = screen.getByRole('button', { name: 'Sign out' });
    expect(row.querySelector('.lucide-arrow-down-left')).not.toBeNull();
    expect(row.querySelector('.lucide-log-out')).toBeNull();
  });

  it('reads Your account when there is no handle or display name', async () => {
    signIn();
    fetchMe.mockResolvedValue({
      handle: null,
      avatarColor: null,
      submissionCount: 0,
      submissionCounts: {
        total: 0,
        live: 0,
        pending: 0,
        priceChecks: 0,
        closed: 0,
      },
      theme: 'electric',
    });
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());

    expect(
      screen.getAllByText(CONSUMER_COPY.userMenu.identityFallback).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText('hugh@example.com')).toBeNull();
  });

  const noHandle = {
    handle: null,
    avatarColor: null,
    submissionCount: 0,
    submissionCounts: {
      total: 0,
      live: 0,
      pending: 0,
      priceChecks: 0,
      closed: 0,
    },
    theme: 'electric',
  };

  it('shows the display name when there is no handle', async () => {
    signIn();
    mockNames = { fullName: 'Hugh Hartigan', firstName: 'Hugh' };
    fetchMe.mockResolvedValue(noHandle);
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());

    expect(screen.getByText('Hugh Hartigan')).toBeInTheDocument();
  });

  it('shows the first name when there is no handle or full name', async () => {
    signIn();
    mockNames = { fullName: null, firstName: 'Hugh' };
    fetchMe.mockResolvedValue(noHandle);
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());

    expect(screen.getByText('Hugh')).toBeInTheDocument();
  });

  it('falls through an empty full name to Your account', async () => {
    signIn();
    mockNames = { fullName: '', firstName: '' };
    fetchMe.mockResolvedValue(noHandle);
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());

    expect(
      screen.getAllByText(CONSUMER_COPY.userMenu.identityFallback).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText('hugh@example.com')).toBeNull();
  });
});

describe('#737 inbox strip', () => {
  it('previews at most two unread rows and links to the rest', async () => {
    signIn();
    fetchNotifications.mockResolvedValue(
      page(
        [
          notification({ id: 'a', title: 'Alpha dropped' }),
          notification({ id: 'bb', title: 'Bravo dropped' }),
          notification({ id: 'cc', title: 'Charlie dropped' }),
        ],
        3,
      ),
    );
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());

    expect(screen.getByText(NOTIFICATIONS_COPY.panelTitle)).toBeInTheDocument();
    expect(screen.getByText('Alpha dropped')).toBeInTheDocument();
    expect(screen.getByText('Bravo dropped')).toBeInTheDocument();
    expect(screen.queryByText('Charlie dropped')).toBeNull();
    expect(
      screen.getByRole('button', { name: NOTIFICATIONS_COPY.seeAll(3) }),
    ).toBeInTheDocument();
  });

  it('collapses to one all-caught-up row at zero unread', async () => {
    signIn();
    fetchNotifications.mockResolvedValue(page([], 0));
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());

    const row = screen.getByRole('button', {
      name: NOTIFICATIONS_COPY.bellLabel(0),
    });
    expect(
      within(row).getByText(NOTIFICATIONS_COPY.menuRow),
    ).toBeInTheDocument();
    expect(
      within(row).getByText(NOTIFICATIONS_COPY.markedAll),
    ).toBeInTheDocument();
  });

  it('never claims "All caught up." while the count says otherwise', async () => {
    signIn();
    // The window-wide count is the truth; the LOADED page can hold no unread
    // rows while the account still has five. Saying "All caught up." here
    // contradicts the same row's own "5 unread" label — and the pip that sent
    // them here.
    fetchNotifications.mockResolvedValue(
      page([notification({ readAt: '2026-07-24T19:00:00-06:00' })], 5),
    );
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());

    const row = screen.getByRole('button', {
      name: NOTIFICATIONS_COPY.bellLabel(5),
    });
    expect(within(row).queryByText(NOTIFICATIONS_COPY.markedAll)).toBeNull();
  });

  // Enter/Space activation is NOT asserted by driving synthetic key events:
  // these rows are native `<button>`s now, and jsdom does not implement a
  // button's activation behaviour, so such a test would only be measuring
  // jsdom. What is worth locking is the thing that would silently take the
  // keyboard away — the element regressing to a `div role="button"`.
  it('draws the menu rows as native buttons, not faux ones', async () => {
    signIn();
    fetchNotifications.mockResolvedValue(page([], 0));
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());

    const row = screen.getByRole('button', {
      name: NOTIFICATIONS_COPY.bellLabel(0),
    });
    expect(row.tagName).toBe('BUTTON');
    // Inside a menu, a button that defaults to type="submit" would post any
    // ancestor form it ever ends up in.
    expect(row.getAttribute('type')).toBe('button');
    expect(row.getAttribute('role')).toBeNull();

    await click(row);
    const back = screen.getByRole('button', {
      name: NOTIFICATIONS_COPY.menuBack,
    });
    expect(back.tagName).toBe('BUTTON');
    expect(back.getAttribute('type')).toBe('button');
    expect(back.getAttribute('role')).toBeNull();
  });
});

describe('#737 notifications mode — one shell, one escape', () => {
  async function enterPanel(): Promise<void> {
    await click(desktopTrigger());
    await click(
      screen.getByRole('button', {
        name: (name) =>
          name === NOTIFICATIONS_COPY.seeAll(1) ||
          name === NOTIFICATIONS_COPY.bellLabel(0),
      }),
    );
  }

  it('swaps into the SAME dialog rather than opening a second one', async () => {
    signIn();
    await renderChrome(<UserMenu />);
    const before = screen.queryAllByRole('dialog');
    await enterPanel();

    expect(screen.queryAllByRole('dialog')).toHaveLength(1);
    expect(before).toHaveLength(0);
    expect(screen.queryByText(CONSUMER_COPY.userMenu.sections.app)).toBeNull();
  });

  it('renames the dialog when the body swaps', async () => {
    // The swap replaces the ENTIRE surface. A dialog that keeps announcing
    // "Account" tells a screen-reader user nothing happened at the one moment
    // the accessible name is load-bearing.
    setViewport(false);
    signIn();
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());

    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBeNull();
    expect(dialog).toHaveAccessibleName(
      CONSUMER_COPY.userMenu.ariaLabels.menuTitle,
    );

    await click(
      screen.getByRole('button', { name: NOTIFICATIONS_COPY.seeAll(1) }),
    );
    expect(screen.getByRole('dialog')).toHaveAccessibleName(
      NOTIFICATIONS_COPY.panelTitle,
    );
  });

  it('on the phone, the Notifications row opens the page and closes the sheet', async () => {
    setViewport(true);
    signIn();
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());
    await click(
      screen.getByRole('button', { name: NOTIFICATIONS_COPY.seeAll(1) }),
    );

    expect(routerPush).toHaveBeenCalledWith('/me/notifications');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sessionStorage.getItem('cc_notifs_from_menu')).toBe('1');
  });

  it("reopens the menu where the page's ‹ Menu lands, once", async () => {
    sessionStorage.setItem('cc_reopen_account_menu', '1');
    signIn();
    await renderChrome(<UserMenu />);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(sessionStorage.getItem('cc_reopen_account_menu')).toBeNull();
  });

  it('does not reopen the menu for a signed-out visitor, and clears nothing', async () => {
    sessionStorage.setItem('cc_reopen_account_menu', '1');
    await renderChrome(<UserMenu />);

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('marks the panel seen exactly once per entry', async () => {
    signIn();
    await renderChrome(<UserMenu />);
    await enterPanel();

    expect(markPanelSeen).toHaveBeenCalledTimes(1);
  });

  it('moves focus into the panel on entry', async () => {
    signIn();
    await renderChrome(<UserMenu />);
    await enterPanel();

    const back = screen.getByRole('button', {
      name: NOTIFICATIONS_COPY.menuBack,
    });
    expect(back.parentElement).toBe(document.activeElement);
  });

  it('returns to the menu body from the back row', async () => {
    signIn();
    await renderChrome(<UserMenu />);
    await enterPanel();
    await click(
      screen.getByRole('button', { name: NOTIFICATIONS_COPY.menuBack }),
    );

    expect(
      screen.getByText(CONSUMER_COPY.userMenu.sections.app),
    ).toBeInTheDocument();
  });

  it('keeps focus inside the dialog when the back row returns to the menu', async () => {
    // The panel surface that held focus unmounts on the way back, which drops
    // focus to <body> while the dialog is still open — a keyboard user is
    // stranded outside the surface they are looking at.
    signIn();
    await renderChrome(<UserMenu />);
    await enterPanel();
    await click(
      screen.getByRole('button', { name: NOTIFICATIONS_COPY.menuBack }),
    );

    const dialog = screen.getByRole('dialog');
    expect(document.activeElement).not.toBe(document.body);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('closes the WHOLE menu on Escape instead of popping back', async () => {
    signIn();
    await renderChrome(<UserMenu />);
    await enterPanel();

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(desktopTrigger());
  });

  it('reopens on the menu body, never on the panel it was closed from', async () => {
    signIn();
    await renderChrome(<UserMenu />);
    await enterPanel();
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    await click(desktopTrigger());

    expect(
      screen.getByText(CONSUMER_COPY.userMenu.sections.app),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: NOTIFICATIONS_COPY.menuBack }),
    ).toBeNull();
  });

  it('opens a reply to feedback in its own sheet, and a new note from there', async () => {
    fetchNotifications.mockResolvedValue(
      page(
        [
          notification({
            category: 'feedback.reply',
            title: 'Hugh replied to your feedback',
            body: 'Thanks Mira, found it.',
            actionUrl: null,
            metadata: {
              senderName: 'Hugh',
              message: 'Map button does nothing',
              messageSentAt: '2026-07-20T18:10:00-06:00',
            },
          }),
        ],
        1,
      ),
    );
    signIn();
    await renderChrome(<UserMenu />);
    await enterPanel();
    await click(
      screen.getByRole('tab', {
        name: new RegExp(NOTIFICATIONS_COPY.segments.alerts),
      }),
    );
    await click(screen.getByRole('button', { name: /Thanks Mira/ }));

    expect(markNotificationRead).toHaveBeenCalled();
    expect(routerPush).not.toHaveBeenCalled();
    const sheet = screen.getByRole('dialog', {
      name: REPLY_COPY.title('Hugh'),
    });
    expect(within(sheet).getByText('Thanks Mira, found it.')).toBeVisible();
    expect(within(sheet).getByText('You wrote · Jul 20')).toBeVisible();
    expect(within(sheet).getByText('“Map button does nothing”')).toBeVisible();

    await click(
      within(sheet).getByRole('button', { name: REPLY_COPY.sendMore }),
    );
    expect(
      screen.getByRole('dialog', {
        name: CONSUMER_COPY.feedback.modal.ariaLabel,
      }),
    ).toBeVisible();
    expect(screen.queryByTestId('feedback-reply-sheet')).toBeNull();
  });

  it('navigates and dismisses when a row is opened', async () => {
    signIn();
    await renderChrome(<UserMenu />);
    await enterPanel();

    const row = within(screen.getByRole('list')).getAllByRole('button')[0];
    if (!row) throw new Error('no notification row rendered');
    await act(async () => {
      row.click();
    });

    expect(markNotificationRead).toHaveBeenCalledWith('token', 'n1');
    expect(routerPush).toHaveBeenCalledWith('/events/e1');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

// Every panel state, in the desktop popover. (The phone's page runs the same
// NotifMenuPanel; its own behaviour is in NotificationsPage.test.tsx.)
describe('#737 panel states — desktop popover', () => {
  beforeEach(() => {
    setViewport(false);
  });

  async function openPanel(): Promise<void> {
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());
    const entry = screen.getByRole('button', {
      name: (name) =>
        name.startsWith('See ') || name === NOTIFICATIONS_COPY.bellLabel(0),
    });
    await click(entry);
  }

  it('renders the list state', async () => {
    signIn();
    await openPanel();
    expect(screen.getByRole('list')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: NOTIFICATIONS_COPY.markAll }),
    ).toBeInTheDocument();
  });

  it('renders the empty state', async () => {
    signIn();
    fetchNotifications.mockResolvedValue(page([], 0));
    await openPanel();
    expect(screen.getByText(NOTIFICATIONS_COPY.emptyTitle)).toBeInTheDocument();
  });

  it('renders the all-read state as a list with no mark-all affordance', async () => {
    signIn();
    fetchNotifications.mockResolvedValue(
      page([notification({ readAt: '2026-07-24T19:00:00-06:00' })], 0),
    );
    await openPanel();
    expect(screen.getByRole('list')).toBeInTheDocument();
    expect(screen.getByText(NOTIFICATIONS_COPY.markedAll)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: NOTIFICATIONS_COPY.markAll }),
    ).toBeNull();
  });

  it('renders the error state with a retry', async () => {
    signIn();
    fetchNotifications.mockRejectedValue(new Error('offline'));
    await openPanel();
    expect(screen.getByRole('alert')).toHaveTextContent(
      NOTIFICATIONS_COPY.error,
    );
    expect(
      screen.getByRole('button', { name: NOTIFICATIONS_COPY.errorAction }),
    ).toBeInTheDocument();
  });

  it('never claims "All caught up." in the header while erroring', async () => {
    // Observed live: the header read "ALL CAUGHT UP." directly above a body
    // reading "Couldn't reach the crawl." Zero unread is not what a failed
    // poll knows — it knows nothing.
    signIn();
    fetchNotifications.mockRejectedValue(new Error('offline'));
    await openPanel();
    expect(screen.queryByText(NOTIFICATIONS_COPY.markedAll)).toBeNull();
  });

  it('never claims "All caught up." in the header while still loading', async () => {
    signIn();
    fetchNotifications.mockReturnValue(new Promise(() => {}));
    await openPanel();
    expect(screen.queryByText(NOTIFICATIONS_COPY.markedAll)).toBeNull();
  });

  it('says so out loud when a read mutation fails and rolls back', async () => {
    // The optimistic decrement makes the count walk 1 NEW → ALL CAUGHT UP. →
    // 1 NEW on its own. Silent, it reads as a button that undid itself.
    signIn();
    markAllNotificationsRead.mockRejectedValue(new Error('boom'));
    await openPanel();
    await click(
      screen.getByRole('button', { name: NOTIFICATIONS_COPY.markAll }),
    );

    await waitFor(() =>
      expect(
        screen.getByText(NOTIFICATIONS_COPY.actionFailed),
      ).toBeInTheDocument(),
    );
    // Rolled back, not left optimistically zeroed.
    expect(
      screen.getByText(NOTIFICATIONS_COPY.panelSub(1)),
    ).toBeInTheDocument();
  });

  it('renders the loading state as a polite status region', async () => {
    signIn();
    fetchNotifications.mockReturnValue(new Promise(() => {}));
    await openPanel();
    const status = screen
      .getAllByRole('status')
      .find((el) => el.textContent === NOTIFICATIONS_COPY.loading);
    expect(status).toBeTruthy();
    expect(status?.getAttribute('aria-live')).toBe('polite');
    expect(status?.hasAttribute('aria-busy')).toBe(false);
    expect(screen.getAllByRole('tab').length).toBeGreaterThan(0);
    expect(screen.queryByRole('list')).toBeNull();
  });
});

// On the phone the panel is a page, not a sheet mode, so the popover is the
// only shell that renders it.
describe('#737 panel — the popover', () => {
  async function openPanel(): Promise<void> {
    signIn();
    await renderChrome(<UserMenu />);
    await click(desktopTrigger());
    await click(
      screen.getByRole('button', {
        name: (name) =>
          name.startsWith('See ') || name === NOTIFICATIONS_COPY.bellLabel(0),
      }),
    );
  }

  it('grows to content — Escape is its way out', async () => {
    setViewport(false);
    await openPanel();

    const popover = screen.getByRole('dialog');
    expect(popover.style.height).toBe('');
  });

  it('omits the close button, which Escape makes redundant', async () => {
    setViewport(false);
    await openPanel();

    expect(
      screen.queryByRole('button', { name: NOTIFICATIONS_COPY.closeLabel }),
    ).toBeNull();
  });
});

describe('the desktop account menu dims the page (bp-account)', () => {
  const scrim = (): HTMLElement | null =>
    document.body.querySelector('[data-testid="account-menu-scrim"]');

  it('draws a dim behind the open popover and removes it on close', async () => {
    signIn();
    setViewport(false);
    await renderChrome();
    expect(scrim()).toBeNull();

    await click(desktopTrigger());
    expect(scrim()).not.toBeNull();
    // The dim is visual only: the page stays reachable, so no aria-modal.
    expect(screen.getByRole('dialog')).not.toHaveAttribute('aria-modal');

    await click(desktopTrigger());
    expect(scrim()).toBeNull();
  });

  it('leaves the phone sheet to its own scrim', async () => {
    signIn();
    setViewport(true);
    await renderChrome();
    await click(navTrigger());
    expect(scrim()).toBeNull();
  });
});
