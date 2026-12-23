// @vitest-environment jsdom

// The account menu's About row (B+ addendum 16): in App after How Concert
// Crawl works, signed in and out, a link to /about, a New pill until this
// device has opened /about, and gated on the release-notes flag like the page.

import React from 'react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import { hasSeenAbout, markAboutSeen } from '@/lib/about-seen';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type * as NotificationsModule from '@/lib/notifications';
import { AccountMenuProvider, UserMenu } from './UserMenu';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';

const ROWS = CONSUMER_COPY.userMenu.rows;
const GUEST = CONSUMER_COPY.userMenu.signedOut;

const fetchMe = vi.fn();

vi.mock('@/lib/users', () => ({
  fetchMe: (...args: unknown[]) => fetchMe(...args),
  patchMe: vi.fn(),
}));

vi.mock('@/lib/notifications', async (importOriginal) => ({
  ...(await importOriginal<typeof NotificationsModule>()),
  fetchNotifications: async () => ({
    items: [],
    unreadCount: 0,
    seenAt: null,
    hasMore: false,
    nextCursor: null,
  }),
}));

vi.mock('@/components/consumer/share-app/lazy', () => ({
  ShareAppSheet: () => null,
}));

vi.mock('@/components/consumer/feedback/FeedbackModal', () => ({
  FeedbackModal: () => null,
}));

// Hoisted: the factory runs before module-scope consts.
const { useFeatureFlag } = vi.hoisted(() => ({ useFeatureFlag: vi.fn() }));
vi.mock('@/lib/queries/use-feature-flags', () => ({ useFeatureFlag }));

const setReleaseNotes = (enabled: boolean) =>
  useFeatureFlag.mockImplementation((key: string) => ({
    isLoading: false,
    enabled: key === 'release-notes' ? enabled : true,
  }));

let signedIn = false;

vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({
    isSignedIn: signedIn,
    isLoaded: true,
    userId: signedIn ? 'user_1' : null,
    getToken: async () => (signedIn ? 'token' : null),
    sessionClaims: null,
  }),
  useUser: () => ({
    user: signedIn
      ? { id: 'user_1', emailAddresses: [{ emailAddress: 'a@example.com' }] }
      : null,
  }),
  useClerk: () => ({ signOut: vi.fn() }),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/events',
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('@/theme', () => ({
  useTheme: () => ({ theme: 'electric', setTheme: vi.fn() }),
}));

/** Desktop: the popover, not the phone sheet. */
function setViewport(): void {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  });
}

beforeEach(() => {
  signedIn = false;
  setReleaseNotes(true);
  fetchMe.mockReset();
  fetchMe.mockResolvedValue({
    handle: 'hugh',
    avatarColor: 'signal',
    avatarSecondColor: null,
    submissionCount: 0,
    theme: 'electric',
  });
  localStorage.clear();
  setViewport();
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

async function openMenu(): Promise<void> {
  await act(async () => {
    render(
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { queries: { retry: false, gcTime: 0 } },
          })
        }
      >
        <AccountMenuProvider>
          <UserMenu />
        </AccountMenuProvider>
      </QueryClientProvider>,
    );
  });
  const trigger = screen.getByRole('button', {
    name: (name) => name.startsWith('Account menu'),
  });
  await act(async () => {
    trigger.click();
  });
}

/** True when `first` comes before `second` in document order. */
const before = (first: Element, second: Element): boolean =>
  Boolean(
    first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING,
  );

const aboutRow = (label: string): HTMLElement =>
  screen.getByRole('link', { name: (name) => name.startsWith(label) });

describe('About row', () => {
  it('sits between How it works and Settings when signed in, linking to /about', async () => {
    signedIn = true;
    await openMenu();

    const row = aboutRow(ROWS.about);
    expect(row.getAttribute('href')).toBe(ROWS.aboutHref);
    expect(before(screen.getByText(ROWS.howItWorks), row)).toBe(true);
    expect(before(row, screen.getByText(ROWS.settings))).toBe(true);
  });

  it('sits between How it works and Terms when signed out', async () => {
    await openMenu();

    const row = aboutRow(GUEST.about);
    expect(row.getAttribute('href')).toBe(GUEST.aboutHref);
    expect(before(screen.getByText(GUEST.howItWorks), row)).toBe(true);
    expect(before(row, screen.getByText(GUEST.terms))).toBe(true);
  });

  it('carries the New pill until /about has been opened', async () => {
    signedIn = true;
    await openMenu();
    expect(aboutRow(ROWS.about).textContent).toContain(ROWS.newPill);
  });

  it('drops the pill once /about has been opened on this device', async () => {
    markAboutSeen();
    signedIn = true;
    await openMenu();
    expect(aboutRow(ROWS.about).textContent).not.toContain(ROWS.newPill);
  });

  it('marks About seen on the press, so the pill is gone at once', async () => {
    signedIn = true;
    await openMenu();
    await act(async () => {
      aboutRow(ROWS.about).click();
    });
    expect(hasSeenAbout()).toBe(true);
  });

  it('reads the key again when the menu opens, so a visit made since clears the pill', async () => {
    signedIn = true;
    await openMenu();
    expect(aboutRow(ROWS.about).textContent).toContain(ROWS.newPill);

    // The About page marks the key; the next open reads it.
    markAboutSeen();
    const trigger = screen.getByRole('button', {
      name: (name) => name.startsWith('Account menu'),
    });
    await act(async () => {
      trigger.click();
    });
    await act(async () => {
      trigger.click();
    });
    expect(aboutRow(ROWS.about).textContent).not.toContain(ROWS.newPill);
  });

  it('is absent in both branches when the release-notes flag is off', async () => {
    setReleaseNotes(false);
    signedIn = true;
    await openMenu();
    // Positive control: the row before it rendered.
    expect(screen.getByText(ROWS.howItWorks)).toBeTruthy();
    expect(screen.queryByText(ROWS.about)).toBeNull();
    cleanup();

    signedIn = false;
    await openMenu();
    expect(screen.getByText(GUEST.howItWorks)).toBeTruthy();
    expect(screen.queryByText(GUEST.about)).toBeNull();
  });
});

describe('Theme row', () => {
  // Three tiles at 320px cut "Electric" and "Light" to "Ele…" and "Li…".
  it('draws two columns under 360px and three from there up', async () => {
    signedIn = true;
    await openMenu();
    await act(async () => {
      screen.getByText(ROWS.theme).closest('button')?.click();
    });
    const { classList } = screen.getByTestId('menu-theme-grid');
    expect(classList.contains('grid-cols-2')).toBe(true);
    expect(classList.contains('min-[360px]:grid-cols-3')).toBe(true);
  });
});
