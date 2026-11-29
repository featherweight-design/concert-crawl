// @vitest-environment jsdom

import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import {
  render,
  screen,
  cleanup,
  act,
  waitFor,
  fireEvent,
} from '@testing-library/react';

// Leaving the tour is a full page load (`leave-tour.ts`). The router mock
// stays so a regression back to `router.push` fails loudly here.
const leaveTour = vi.fn(async (_href: string, _sent?: Promise<void>) => {});
vi.mock('./lib/leave-tour', () => ({
  leaveTour: (href: string, sent?: Promise<void>) => leaveTour(href, sent),
}));
const routerPush = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush }),
}));

// The mark itself is its own module's business (use-mark-onboarded). Here it
// only has to happen before Finish navigates.
const sent = Promise.resolve();
const markOnboarded = vi.fn(() => sent);
vi.mock('./lib/use-mark-onboarded', () => ({
  useMarkOnboarded: () => markOnboarded,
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

// The tour now reaches two steps that talk to the network and to Clerk. None of
// that is what these tests are about, so the boundaries are stubbed and the
// picker steps get their own suites.
// Held in a box so a test can take the token away: the suggestions read has to
// fail rather than fall back to the anonymous client, which answers
// `following: null` and would re-offer artists the visitor already follows.
const token: { current: string | null } = { current: 'test-token' };

vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({
    getToken: async () => token.current,
    isSignedIn: false,
    userId: null,
  }),
}));

const fetchArtistSuggestions =
  vi.fn<
    (
      limit?: number,
      genres?: readonly string[],
      token?: string | null,
    ) => Promise<unknown[]>
  >();

const followArtistsBulk = vi.fn<() => Promise<unknown>>();

vi.mock('@/lib/following', () => ({
  fetchArtistSuggestions: (
    limit?: number,
    genres?: readonly string[],
    token?: string | null,
  ) => fetchArtistSuggestions(limit, genres, token),
  followArtistsBulk: () => followArtistsBulk(),
}));

// The tour is post-auth, so the real hook's `enabled: !!isSignedIn` would leave
// plan state undefined forever behind the signed-out Clerk stub above. Held in
// a box so a test can decide whether the plan has landed yet.
const FREE_PLAN: PlanState = {
  plan: 'free',
  onTrial: false,
  trialEndsAt: null,
  status: null,
  cancelAtPeriodEnd: false,
  currentPeriodEnd: null,
  roleComped: false,
};

const planState: { current: PlanState | undefined } = { current: FREE_PLAN };

vi.mock('@/lib/queries/use-plan-state', () => ({
  usePlanState: () => ({ data: planState.current }),
  planStateQueryKey: (userId: string | null) => ['plan-state', userId],
}));

const SUGGESTIONS = [
  {
    slug: 'geese',
    name: 'Geese',
    photoUrl: null,
    nextShow: {
      eventId: 'ev1',
      iso: '2026-09-12',
      venue: 'Hi-Dive',
      venueSlug: 'hi-dive',
    },
    following: false,
  },
  {
    slug: 'ekko',
    name: 'Ekko Astral',
    photoUrl: null,
    nextShow: {
      eventId: 'ev2',
      iso: '2026-09-20',
      venue: 'Larimer Lounge',
      venueSlug: 'larimer-lounge',
    },
    following: false,
  },
  {
    slug: 'wednesday',
    name: 'Wednesday',
    photoUrl: null,
    nextShow: {
      eventId: 'ev3',
      iso: '2026-09-28',
      venue: 'Gothic',
      venueSlug: 'gothic',
    },
    following: true,
  },
];

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PlanState } from '@concert-crawl/types';
import { ApiError } from '@/lib/api';
import { OnboardingShell, type OnboardingShellProps } from './OnboardingShell';
import { ONBOARDING_COPY } from './definitions/copy';
import { ARTIST_PICKER_COPY } from '@/components/consumer/artist-picker/definitions/copy';
import { ThemeProvider } from '@/theme/ThemeProvider';

const nav = ONBOARDING_COPY.nav;
const EVENT_ID = '3f1a9c62-8d4b-4e17-9f2a-1b6c7d8e9f01';

// The theme step reads a media query; jsdom ships neither matchMedia nor
// scrollTo.
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })),
});

beforeEach(() => {
  leaveTour.mockClear();
  routerPush.mockClear();
  markOnboarded.mockClear();
  fetchArtistSuggestions.mockReset();
  fetchArtistSuggestions.mockResolvedValue(SUGGESTIONS);
  followArtistsBulk.mockReset();
  followArtistsBulk.mockResolvedValue(undefined);
  planState.current = FREE_PLAN;
  token.current = 'test-token';
  // jsdom implements no scrolling; the shell resets scroll on every step change.
  Element.prototype.scrollTo = vi.fn();
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

// The theme step reads the theme context.
const renderShell = (props: OnboardingShellProps = {}) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ThemeProvider>
        <OnboardingShell {...props} />
      </ThemeProvider>
    </QueryClientProvider>,
  );

// Both layouts render at once; the desktop half is display:none, so anything
// that should exist in both is queried with `hidden: true`.
const primaryCtas = () =>
  screen.getAllByRole('button', {
    name: /next|back to|start browsing|continue without following|^follow /i,
    hidden: true,
  });

const next = () => act(() => primaryCtas()[0]!.click());

/**
 * FLOW.length - 1 presses. Derived, not typed: the whole point of the counter
 * reading FLOW.length is that adding a step is a one-line change.
 */
const STEP_COUNT = Object.keys(nav.stepLabels).length;

const advanceToEnd = () => {
  for (let i = 0; i < STEP_COUNT - 1; i += 1) next();
};

describe('OnboardingShell — post-auth tour (#794)', () => {
  it('puts Make it yours before What it does not do yet', () => {
    renderShell();
    const labels = Object.values(nav.stepLabels);
    const seen: string[] = [];
    for (let i = 0; i < STEP_COUNT; i += 1) {
      seen.push(
        screen.getAllByText((text) => labels.includes(text), {
          ignore: false,
        })[0]!.textContent!,
      );
      if (i < STEP_COUNT - 1) next();
    }
    expect(seen).toEqual([
      nav.stepLabels.welcome,
      nav.stepLabels.how,
      nav.stepLabels.today,
      nav.stepLabels.theme,
      nav.stepLabels.notyet,
      nav.stepLabels.genres,
      nav.stepLabels.artists,
      nav.stepLabels.done,
    ]);
  });

  it('carries no beta framing — the tour is a public welcome now', () => {
    const { container } = renderShell();
    const text = container.textContent ?? '';
    expect(text.toLowerCase()).not.toContain('beta');
    expect(text).not.toContain('Code accepted');
    expect(text).toContain(nav.railLabel);
  });

  it('offers a skip on every step, in both layouts', () => {
    renderShell();
    for (let i = 0; i < STEP_COUNT; i += 1) {
      expect(
        screen.getAllByRole('link', { name: /^skip$/i, hidden: true }),
      ).toHaveLength(2);
      if (i < STEP_COUNT - 1) next();
    }
  });

  it('ends on Start browsing when there is nothing pending', () => {
    renderShell();
    advanceToEnd();
    expect(primaryCtas()[0]!.textContent).toBe(nav.finishButton(null));
    next();
    expect(markOnboarded).toHaveBeenCalledTimes(1);
    expect(leaveTour).toHaveBeenCalledWith('/events', sent);
  });

  it('leaves with a full page load, never the client router (bounce replay)', () => {
    // Next's client router remembers a mid-tour bounce from the destination
    // back to /onboarding and replays it on `router.push`, sending no request:
    // Start browsing did nothing (Hugh's staging walk, 2026-11-28).
    renderShell();
    advanceToEnd();
    next();
    expect(leaveTour).toHaveBeenCalledWith('/events', sent);
    expect(routerPush).not.toHaveBeenCalled();
  });

  it('sends one leave for a double press on Start browsing', () => {
    renderShell();
    advanceToEnd();
    next();
    next();
    expect(markOnboarded).toHaveBeenCalledTimes(1);
    expect(leaveTour).toHaveBeenCalledTimes(1);
  });

  it('records the tour as done before Finish leaves (onboarding required)', () => {
    // The proxy sends an unmarked new account back to the tour, so the mark
    // must come first or the visitor bounces straight back here.
    renderShell();
    advanceToEnd();
    next();
    expect(markOnboarded).toHaveBeenCalledTimes(1);
    expect(leaveTour).toHaveBeenCalledWith('/events', sent);
    expect(markOnboarded.mock.invocationCallOrder[0]).toBeLessThan(
      leaveTour.mock.invocationCallOrder[0]!,
    );
  });

  it('ends on the destination a plain return path names, with no intent', () => {
    // A new account that signed up from the front door arrives here with
    // `?return=` and nothing else — a pending watch or follow carries its own
    // intent and label, and has its own case below. Falling back to /events
    // for the plain shape would drop the show they signed up to reach.
    renderShell({ returnPath: '/events/e1' });
    advanceToEnd();
    expect(primaryCtas()[0]!.textContent).toBe(nav.finishButton(null));
    next();
    expect(markOnboarded).toHaveBeenCalledTimes(1);
    expect(leaveTour).toHaveBeenCalledWith('/events/e1', sent);
  });

  it('sends an unsafe return path to the default instead of following it', () => {
    renderShell({ returnPath: '//evil.com' });
    advanceToEnd();
    next();
    expect(markOnboarded).toHaveBeenCalledTimes(1);
    expect(leaveTour).toHaveBeenCalledWith('/events', sent);
  });

  it('ends by returning the visitor to their pending show, intent attached', () => {
    renderShell({
      intent: `watch:${EVENT_ID}`,
      returnPath: '/events/e1',
      destinationLabel: 'Geese',
    });
    advanceToEnd();
    expect(primaryCtas()[0]!.textContent).toBe(nav.finishButton('Geese'));
    next();
    expect(markOnboarded).toHaveBeenCalledTimes(1);
    expect(leaveTour).toHaveBeenCalledWith(
      `/events/e1?intent=watch%3A${EVENT_ID}&label=Geese`,
      sent,
    );
  });

  it('carries a tier chosen before sign-up past the tour (#1284)', () => {
    // The tour is a stop on the way, not the destination. Dropping the tier
    // here means the picker never reopens on the far side.
    renderShell({
      intent: `watch:${EVENT_ID}`,
      returnPath: '/events/e1',
      destinationLabel: 'Geese',
      pendingTier: 'premium',
    });
    advanceToEnd();
    next();
    expect(markOnboarded).toHaveBeenCalledTimes(1);
    expect(leaveTour).toHaveBeenCalledWith(
      `/events/e1?intent=watch%3A${EVENT_ID}&label=Geese&tier=premium`,
      sent,
    );
  });

  it('carries the tier out through the skip as well (#1284)', () => {
    renderShell({ pendingTier: 'supporter' });
    for (const link of screen.getAllByRole('link', {
      name: /^skip$/i,
      hidden: true,
    })) {
      expect(link.getAttribute('href')).toBe('/events?tier=supporter');
    }
  });

  it('names the pending show in the skip rail mid-intent', () => {
    renderShell({
      intent: `watch:${EVENT_ID}`,
      returnPath: '/events/e1',
      destinationLabel: 'Geese',
    });
    expect(
      screen.getAllByRole('link', {
        name: /skip: back to geese/i,
        hidden: true,
      }),
    ).toHaveLength(2);
  });

  it('carries the pending watch out through the skip, not just the finish', () => {
    renderShell({
      intent: `watch:${EVENT_ID}`,
      returnPath: '/events/e1',
      destinationLabel: 'Geese',
    });
    // Leaving early is a choice about the tour, not about the watch.
    for (const link of screen.getAllByRole('link', {
      name: /skip: back to geese/i,
      hidden: true,
    })) {
      expect(link.getAttribute('href')).toBe(
        `/events/e1?intent=watch%3A${EVENT_ID}&label=Geese`,
      );
    }
  });

  it('reads Close, not Skip, when opened from the account menu', () => {
    renderShell({ entry: 'menu' });
    expect(
      screen.getAllByRole('link', { name: /^close$/i, hidden: true }),
    ).toHaveLength(2);
  });

  it('ignores a label with no intent — there is nothing to hand back', () => {
    renderShell({ destinationLabel: 'Geese', returnPath: '/events/e1' });
    expect(
      screen.getAllByRole('link', { name: /^skip$/i, hidden: true }),
    ).toHaveLength(2);
    advanceToEnd();
    expect(primaryCtas()[0]!.textContent).toBe(nav.finishButton(null));
  });
});

const pickCopy = ONBOARDING_COPY.pickArtists;
const ARTISTS_STEP_INDEX = Object.keys(nav.stepLabels).indexOf('artists');

/** Walk to the artists step and wait for its suggestions to land. */
const goToArtists = async () => {
  for (let i = 0; i < ARTISTS_STEP_INDEX; i += 1) next();
  await waitFor(() =>
    expect(
      screen.getAllByRole('checkbox', { name: /geese/i, hidden: true }).length,
    ).toBeGreaterThan(0),
  );
};

const tile = (name: RegExp) =>
  screen.getAllByRole('checkbox', { name, hidden: true })[0]!;

/** `tile`, for a tile that may not be drawn yet. */
const findTile = async (name: RegExp) =>
  (await screen.findAllByRole('checkbox', { name, hidden: true }))[0]!;

describe('OnboardingShell — genres then artists', () => {
  it('offers the two picker steps before the send-off, both skippable', async () => {
    renderShell();
    await goToArtists();
    // Nothing picked is a legitimate way through: the CTA is a skip, not a wall.
    expect(primaryCtas()[0]!.textContent).toBe(pickCopy.skip);
    next();
    expect(
      screen.getAllByText(nav.stepLabels.done, { ignore: false }).length,
    ).toBeGreaterThan(0);
  });

  it('counts the picks in the CTA, pluralised for real', async () => {
    renderShell();
    await goToArtists();

    act(() => fireEvent.click(tile(/geese/i)));
    expect(primaryCtas()[0]!.textContent).toMatch(/\b1 artist\b/);

    act(() => fireEvent.click(tile(/ekko/i)));
    expect(primaryCtas()[0]!.textContent).toMatch(/\b2 artists\b/);
  });

  it('mirrors the selection so an upgrade can come back to it', async () => {
    renderShell();
    await goToArtists();
    act(() => fireEvent.click(tile(/geese/i)));

    // The picker unmounts this tree on some platforms; sessionStorage is what
    // survives it (PK-18, OB-06).
    expect(
      JSON.parse(
        window.sessionStorage.getItem('cc.onboarding.artistPicks') ?? '[]',
      ),
    ).toEqual(['geese']);
  });

  it('asks as the signed-in reader, so the followed can be left out', async () => {
    renderShell();
    await goToArtists();

    // Anonymously the route answers `following: null` on every row and the
    // exclusion below quietly does nothing.
    await waitFor(() =>
      expect(fetchArtistSuggestions).toHaveBeenCalledWith(
        expect.any(Number),
        expect.any(Array),
        'test-token',
      ),
    );
    // No unchecked tile for someone you already follow — it would let you
    // "select" something the commit could not change.
    expect(
      screen.queryAllByRole('checkbox', { name: /wednesday/i, hidden: true }),
    ).toHaveLength(0);
  });

  it('drops picks the refetched grid no longer offers', async () => {
    // Changing genres refetches, and a pick with no tile left has no way to be
    // unticked. Riding along in the count and the commit is the bug.
    window.sessionStorage.setItem(
      'cc.onboarding.artistPicks',
      JSON.stringify(['geese', 'ghost']),
    );
    renderShell();
    await goToArtists();

    await waitFor(() =>
      expect(primaryCtas()[0]!.textContent).toMatch(/\b1 artist\b/),
    );
    expect(
      JSON.parse(
        window.sessionStorage.getItem('cc.onboarding.artistPicks') ?? '[]',
      ),
    ).toEqual(['geese']);
  });

  // The prune keeps the selection to what the GRID shows, and a search pick
  // has no tile there by definition — so without an exemption it vanished the
  // moment the suggestions landed, taking the rail's count with it. Restored
  // from the mirror rather than clicked, because the same drop happens on the
  // upgrade round trip, which is the case the mirror exists for.
  it('keeps a pick made in search when the grid refetches without it', async () => {
    window.sessionStorage.setItem(
      'cc.onboarding.artistPicks',
      JSON.stringify(['geese', 'ghost']),
    );
    window.sessionStorage.setItem(
      'cc.onboarding.searchPicks',
      JSON.stringify(['ghost']),
    );
    renderShell();
    await goToArtists();

    // `ghost` is in neither the grid nor the suggestions, and survives.
    await waitFor(() =>
      expect(primaryCtas()[0]!.textContent).toMatch(/\b2 artists\b/),
    );
    expect(
      JSON.parse(
        window.sessionStorage.getItem('cc.onboarding.artistPicks') ?? '[]',
      ),
    ).toEqual(['geese', 'ghost']);
  });

  // The search marker follows the TRANSITION, not the mode. Marking on the
  // mode alone leaves a stale mark behind — untick a grid pick with the field
  // open and it is marked as a search pick — and that mark then exempts a real
  // grid pick from the prune the next time the grid refetches.
  it('clears the search mark on a grid click, however the pick was made', async () => {
    window.sessionStorage.setItem(
      'cc.onboarding.artistPicks',
      JSON.stringify(['geese']),
    );
    window.sessionStorage.setItem(
      'cc.onboarding.searchPicks',
      JSON.stringify(['geese']),
    );
    renderShell();
    await goToArtists();

    // `unknown`, not `as string[]`: the value comes out of storage the test
    // itself is asserting about, and a cast would make a malformed mirror
    // read as a clean one. `toEqual` compares it fine without the claim.
    const readMark = (): unknown =>
      JSON.parse(
        window.sessionStorage.getItem('cc.onboarding.searchPicks') ?? '[]',
      );

    // Unticking in the grid drops the mark with the pick.
    act(() => tile(/geese/i).click());
    await waitFor(() => expect(readMark()).toEqual([]));

    // And re-picking in the grid does not put it back: this is a grid pick
    // now, and the prune is entitled to it.
    act(() => tile(/geese/i).click());
    await waitFor(() =>
      expect(primaryCtas()[0]!.textContent).toMatch(/\b1 artist\b/),
    );
    expect(readMark()).toEqual([]);
  });

  // The picker appends a searched-for artist to the grid and keeps the tile
  // there, so a tile click can now land on an artist the suggestions do not
  // hold. Marked on the MODE, re-ticking that tile with the field closed left
  // it unprotected and the next refetch pruned it away — the silent drop the
  // marker exists to stop, arriving through the fix for it.
  //
  // The pick is MADE through the field rather than restored from the mirror:
  // the picker can only draw an artist it has seen, so a slug out of storage
  // has no tile to re-tick and the case would measure nothing.
  it('protects a re-ticked appended tile, which no suggestion holds', async () => {
    // A real `Response` over the bytes the route would send, never a cast
    // object with a `json` method: the reader validates this payload field by
    // field, and a stub shaped to satisfy the compiler is the one thing that
    // cannot tell us it still parses.
    // Built per call rather than resolved once: a `Response` body reads
    // exactly once, so a single instance serves the first fetch and hands
    // every later one an already-consumed stream.
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                slug: 'ghost',
                name: 'Ghost',
                photoUrl: null,
                following: false,
                nextShow: null,
              },
            ],
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    try {
      renderShell();
      await goToArtists();

      act(() =>
        fireEvent.click(
          screen.getAllByRole('button', {
            name: ARTIST_PICKER_COPY.searchEscape,
            hidden: true,
          })[0]!,
        ),
      );
      const field = screen.getAllByRole('textbox', { hidden: true })[0]!;
      act(() => fireEvent.change(field, { target: { value: 'ghost' } }));
      // Click the row on the commit that draws it, before React has flushed
      // that commit's effects. `waitFor` drains a timer first, which on a fast
      // machine lets the effects run and hides the race; on a loaded CI runner
      // the timer wins anyway, and the grid's prune, still holding the render
      // before the pick, dropped the pick while its search mark survived.
      await new Promise<void>((resolve, reject) => {
        const hasRow = () =>
          screen.queryAllByRole('checkbox', { name: /ghost/i, hidden: true })
            .length > 0;
        if (hasRow()) return resolve();
        const timeout = setTimeout(() => {
          observer.disconnect();
          reject(new Error('the ghost search row never rendered'));
        }, 3000);
        const observer = new MutationObserver(() => {
          if (!hasRow()) return;
          observer.disconnect();
          clearTimeout(timeout);
          resolve();
        });
        observer.observe(document.body, { subtree: true, childList: true });
      });

      act(() => fireEvent.click(tile(/ghost/i)));
      act(() =>
        fireEvent.click(
          screen.getAllByRole('button', {
            name: ARTIST_PICKER_COPY.searchCloseLabel,
            hidden: true,
          })[0]!,
        ),
      );

      const readMark = (): unknown =>
        JSON.parse(
          window.sessionStorage.getItem('cc.onboarding.searchPicks') ?? '[]',
        );
      await waitFor(() => expect(readMark()).toEqual(['ghost']));

      // Each click waits for the tile it clicks, not for the mark: the mark is
      // written on the pick itself, so it says nothing about the grid.

      // Unticked from its appended tile: no longer a pick, so no longer marked.
      const appended = await findTile(/ghost/i);
      act(() => fireEvent.click(appended));
      await waitFor(() => expect(readMark()).toEqual([]));

      // And re-ticked from the same tile, which the grid still draws. The
      // suggestions never held `ghost`, so the mark has to come back with it.
      const redrawn = await findTile(/ghost/i);
      act(() => fireEvent.click(redrawn));
      await waitFor(() => expect(readMark()).toEqual(['ghost']));
    } finally {
      fetchSpy.mockRestore();
    }
  });

  // A failed fetch also stops loading and also reports zero artists. Pruning
  // against that would wipe the selection the upgrade round-trip just restored.
  it('keeps a restored selection when the suggestions fetch fails', async () => {
    fetchArtistSuggestions.mockRejectedValue(new Error('offline'));
    window.sessionStorage.setItem(
      'cc.onboarding.artistPicks',
      JSON.stringify(['geese', 'ghost']),
    );
    renderShell();
    for (let i = 0; i < ARTISTS_STEP_INDEX; i += 1) next();

    // The failure notice only renders once the query has settled, so waiting on
    // it is what makes the assertions below land after the failure, not before.
    // The hook retries once, so settling outlasts waitFor's default window.
    await waitFor(
      () =>
        expect(
          screen.getAllByText(ARTIST_PICKER_COPY.errorTitle).length,
        ).toBeGreaterThan(0),
      { timeout: 5000 },
    );
    expect(primaryCtas()[0]!.textContent).toMatch(/\b2 artists\b/);
    expect(
      JSON.parse(
        window.sessionStorage.getItem('cc.onboarding.artistPicks') ?? '[]',
      ),
    ).toEqual(['geese', 'ghost']);
  });

  // Anonymously the route answers `following: null` on every row, so a
  // token-less read would re-offer artists the visitor already follows and the
  // tile has no way to say so. Failing is the better shape.
  it('does not read suggestions anonymously when the token is missing', async () => {
    token.current = null;
    renderShell();
    for (let i = 0; i < ARTISTS_STEP_INDEX; i += 1) next();

    await waitFor(
      () =>
        expect(
          screen.getAllByText(ARTIST_PICKER_COPY.errorTitle).length,
        ).toBeGreaterThan(0),
      { timeout: 5000 },
    );
    expect(fetchArtistSuggestions).not.toHaveBeenCalled();
  });

  // `advance()` steps relative to wherever the tour is when the write settles,
  // so a Back press mid-flight would drop the visitor a step and then the
  // settle would push them forward onto the step they had just committed.
  it('holds Back shut while the follow write is in flight', async () => {
    let settle: () => void = () => {};
    followArtistsBulk.mockReturnValue(
      new Promise<undefined>((resolve) => {
        settle = () => resolve(undefined);
      }),
    );
    renderShell();
    await goToArtists();
    act(() => tile(/geese/i).click());

    const back = () =>
      screen.getAllByRole('button', { name: /back/i, hidden: true })[0]!;
    expect(back().hasAttribute('disabled')).toBe(false);

    act(() => primaryCtas()[0]!.click());
    await waitFor(() => expect(back().hasAttribute('disabled')).toBe(true));

    await act(async () => {
      settle();
    });
    await waitFor(() => expect(followArtistsBulk).toHaveBeenCalled());
  });

  // Following is on every plan, so the commit reads as the write it is and an
  // entitlement 403 is just another failed write: the tour moves on to the
  // send-off rather than holding the step behind a tier picker.
  it('moves on to the send-off when the follow write comes back 403', async () => {
    followArtistsBulk.mockRejectedValue(
      new ApiError(403, 'Forbidden', 'entitlement_required'),
    );
    renderShell();
    await goToArtists();
    act(() => tile(/geese/i).click());
    expect(primaryCtas()[0]!.textContent).toBe(pickCopy.commit(1));
    expect(screen.getAllByText(pickCopy.subSelected).length).toBeGreaterThan(0);
    act(() => primaryCtas()[0]!.click());

    await waitFor(() =>
      expect(primaryCtas()[0]!.textContent).toBe(nav.finishButton(null)),
    );
    expect(followArtistsBulk).toHaveBeenCalledTimes(1);
  });

  it('never locks the tiles themselves', async () => {
    renderShell();
    await goToArtists();
    for (const box of screen.getAllByRole('checkbox', { hidden: true })) {
      expect(box.hasAttribute('disabled')).toBe(false);
      expect(box.getAttribute('aria-disabled')).toBeNull();
    }
  });
});
