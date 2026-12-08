// PRs that add a new consumer- or admin-facing surface should add a
// manifest entry in the same PR. When the ui-audit skill proves itself,
// this convention will move into CLAUDE.md's Code section.

/*
 * Concrete route manifest for the UI audit sweep engine.
 *
 * Import validateManifest from manifest-types to ensure every entry is
 * structurally valid at import time — a bad entry will throw loudly
 * before the sweep runner can start.
 *
 * The admin-operations entry (the Feedback tab) includes an expand-first-card interaction that
 * surfaces the motivating mobile-layout bug (CONTEXT column hidden on mobile).
 *
 * These routes reference stable staging data seeded by `pnpm db:seed:staging`:
 * event-detail is a hardcoded UUID and venue-detail a slug, both from the
 * prod→staging public-data sync (stable because the sync upserts by natural
 * key). artist-detail is the one exception — the
 * staging seeder does not populate `artists`, so it needs the separate backfill
 * noted on its entry. If an id or slug 404s, the sweep records a
 * load error (spec: "route fails to load → recorded as a sweep error in the
 * report"). All consumer routes live under Next's `(protected)` group, so they
 * require an authenticated user — auth:'user', not 'none'.
 */

import type { Page } from '@playwright/test';

import { waitForHydrated } from '../fixtures/hydration.js';
import { validateManifest } from './manifest-types.js';
import type { AuditManifest } from './manifest-types.js';

const manifest: AuditManifest = validateManifest([
  {
    id: 'browse',
    path: '/events',
    tags: ['consumer'],
    auth: 'user',
  },
  {
    // Consumer-visible event: the /v1/events/:id detail endpoint 404s any
    // event with hiddenFromConsumer=true or a non-null firstMissingAt, so this
    // id must be one that passes both filters (verified against seeded staging).
    id: 'event-detail',
    path: '/events/7324584c-9104-4760-8e88-94cd232ba035',
    tags: ['consumer'],
    auth: 'user',
    interactions: [
      {
        // The #72 share sheet is a component on this page, not a route, so it
        // is unreachable by a path-only sweep. The poster preview inside it is
        // a PNG rendered on demand from `/share/:id/:ratio` and takes
        // seconds, so this waits for the preview image itself: the sheet keeps
        // it hidden until it has loaded. A failed render never shows it, and
        // the timeout records that as an interaction error.
        id: 'open-share-sheet',
        description:
          'Open the share sheet from the event hero to capture the poster preview and its destinations',
        run: async (page: Page) => {
          const trigger = page.getByRole('button', {
            name: /share this show/i,
          });
          // A click on server HTML before hydration does nothing.
          await waitForHydrated(trigger);
          await trigger.click();
          await page
            .getByRole('dialog')
            .locator('img')
            .first()
            .waitFor({ state: 'visible', timeout: 30_000 });
        },
      },
    ],
  },
  // The public mirror `/e/:id` (#72 PR-0) has NO entry here, deliberately, and
  // the reason is worth writing down because an entry looks obviously correct
  // until you trace both auth modes:
  //
  //   auth: 'user' → `app/e/[id]/page.tsx` redirects a signed-in visitor to
  //     `/events/:id`, so the sweep captures the protected page a second time
  //     under a name that claims to be the mirror.
  //   auth: 'none' → the route sits in `isPublicOnceLaunched`, so before launch
  //     an anonymous visitor is bounced to the invite gate and the sweep
  //     screenshots that instead.
  //
  // Neither mode reaches the mirror, so an entry here would be coverage that
  // reports green while auditing nothing. It becomes sweepable as `none` once
  // the public-launch flag flips; until then the surface is walked by hand with
  // NEXT_PUBLIC_PUBLIC_BROWSE=true, tracked in #1359.
  {
    id: 'venue-detail',
    path: '/venues/cervantes-masterpiece-ballroom',
    tags: ['consumer'],
    auth: 'user',
  },
  {
    // Needs the `artists` projection populated. `db:seed:staging` syncs venues,
    // events and price_log but not `artists`, so after a staging reset this
    // route 404s until `pnpm --filter @concert-crawl/db db:backfill-artists`
    // is run against the target. Tracked in #1326.
    id: 'artist-detail',
    path: '/artists/andrea-bocelli',
    tags: ['consumer'],
    auth: 'user',
    interactions: [
      {
        // The Spotify player is a lazy iframe below the fold on a phone, so a
        // capture at rest shows only its reserved dark mat. Scrolling to it
        // and waiting for its load event shows what a visitor sees.
        id: 'scroll-to-player',
        description:
          'Scroll the lazy Spotify player into view and wait for it to load, so the capture shows it painted',
        run: async (page: Page) => {
          const player = page.locator('iframe[src*="open.spotify.com/embed"]');
          await player.first().scrollIntoViewIfNeeded();
          await player.first().evaluate(
            (el) =>
              new Promise<void>((resolve) => {
                el.addEventListener('load', () => resolve(), { once: true });
                setTimeout(resolve, 8000);
              }),
          );
        },
      },
    ],
  },
  {
    id: 'my-shows',
    path: '/watching',
    tags: ['consumer'],
    auth: 'user',
  },
  {
    id: 'admin-operations',
    path: '/admin/operations',
    tags: ['admin'],
    auth: 'admin',
    interactions: [
      {
        id: 'expand-first-card',
        description:
          'Expand the first feedback card to reveal the CONTEXT column (the motivating mobile-layout bug)',
        run: async (page: Page) => {
          const expand = page
            .getByRole('button', { name: /expand feedback/i })
            .first();
          await waitForHydrated(expand);
          await expand.click();
        },
      },
    ],
  },
  {
    id: 'admin-needs-you',
    path: '/admin/needs-you',
    tags: ['admin'],
    auth: 'admin',
  },
  {
    id: 'admin-events',
    path: '/admin/events',
    tags: ['admin'],
    auth: 'admin',
  },

  // --- Additional consumer routes -----------------------------------------
  {
    id: 'search',
    path: '/search',
    tags: ['consumer'],
    auth: 'user',
  },
  {
    // Shows the empty state until the audit user follows an artist. That is
    // the state a new user meets first, so it is worth sweeping either way.
    id: 'my-shows-artists',
    path: '/following',
    tags: ['consumer'],
    auth: 'user',
  },
  {
    id: 'venues-index',
    path: '/venues',
    tags: ['consumer'],
    auth: 'user',
  },
  {
    id: 'me',
    path: '/me',
    tags: ['consumer'],
    auth: 'user',
  },
  {
    // #1226 Concert Crews. The index is stable; crew detail keys on a UUID
    // created at runtime by whoever made the crew, so it is reached by
    // clicking the first crew card instead (same reasoning as
    // open-first-venue). When the audit user belongs to no crews the click
    // fails and the sweep records an interaction error — which is the honest
    // signal that staging has no crew data, not a false green.
    id: 'crews',
    path: '/crews',
    tags: ['consumer'],
    auth: 'user',
    interactions: [
      {
        id: 'open-first-crew',
        description:
          'Open the first crew from the crews index (UUID-stable coverage of /crews/[crewId])',
        run: async (page: Page) => {
          const link = page.locator('a[href^="/crews/"]:visible').first();
          // Short bound: an audit user with no crews is a fixture problem, and
          // the default 30s timeout would hide it behind a slow sweep.
          await link.waitFor({ state: 'visible', timeout: 5000 });
          await waitForHydrated(link);
          await link.click();
          // The crew home fetches after navigation, so the sweep's own
          // ready-state wait can still land on the skeleton. Waiting for the
          // skeleton to DETACH is a race — it is not mounted yet at the moment
          // the click returns, so the wait passes instantly against nothing.
          // Wait for a resolved-state control to appear instead. Crew options
          // is the one the whole roster sees, keeper or not, at cap or not.
          await page
            .getByRole('button', { name: /crew options/i })
            .first()
            .waitFor({ state: 'visible', timeout: 15000 });
        },
      },
      {
        // Runs on the page open-first-crew left behind. The tab that opens by
        // default depends on the data — a crew with nights opens on Coming up
        // — so this deliberately targets the roster, which never opens by
        // default once there is anything upcoming. Clicking the already-active
        // tab would produce a capture byte-identical to the previous one and
        // read as coverage of a surface nothing ever visited.
        id: 'crew-roster',
        description:
          "Switch the crew home to the Who's in tab to capture the roster",
        run: async (page: Page) => {
          const tab = page.getByRole('tab', { name: /who's in/i }).first();
          await waitForHydrated(tab);
          await tab.click();
        },
      },
    ],
  },
  // `/crew/join/[token]` has NO entry, deliberately. An invite token is a
  // capability minted per invite and consumed on join, so there is no stable
  // value to hardcode; any placeholder resolves to the `unknown` dead end and
  // the page calls notFound(), meaning the sweep would screenshot the 404 and
  // report it as coverage of the landing surface. It is walked by hand during
  // the journey gate instead.

  // --- Additional admin routes --------------------------------------------
  {
    // The Health page (admin 1c), which replaced the old dashboard. It no
    // longer renders the triage panel (#1215): no board draws it, and Needs
    // you plus the venue grid carry that information.
    id: 'admin-health',
    path: '/admin',
    tags: ['admin'],
    auth: 'admin',
  },
  {
    // The phone's More tab (admin 0a). It renders at every width.
    id: 'admin-more',
    path: '/admin/more',
    tags: ['admin'],
    auth: 'admin',
  },
  {
    // /admin/settings redirects here: its test-email tool moved to Emails.
    id: 'admin-operations-emails',
    path: '/admin/operations?tab=emails',
    tags: ['admin'],
    auth: 'admin',
  },
  {
    // Rows come from the code registry, so this one renders the same set of
    // flags on every environment without any seeded data behind it.
    id: 'admin-feature-flags',
    path: '/admin/feature-flags',
    tags: ['admin'],
    auth: 'admin',
  },
  {
    id: 'admin-prices-missing',
    path: '/admin/prices',
    tags: ['admin'],
    auth: 'admin',
  },
  {
    id: 'admin-prices-submitted',
    path: '/admin/prices?tab=submitted',
    tags: ['admin'],
    auth: 'admin',
  },
  {
    id: 'admin-venues',
    path: '/admin/venues',
    tags: ['admin'],
    auth: 'admin',
    interactions: [
      {
        // Admin venue-detail (`/admin/venues/[id]`) keys on the staging venue
        // UUID, which is NOT stable: the prod->staging sync strips the prod id
        // and lets staging generate its own (see sync-venues.ts — insert drops
        // `id`, ON CONFLICT targets `slug`), so a hardcoded UUID would 404 after
        // any staging rebuild. Reach the detail page by clicking the first real
        // venue row link on the stable index instead. The `:not(...)` filter
        // excludes the one non-detail link (`/admin/venues/robots-audit`); the venue
        // table renders both a mobile-card and desktop-table link set, so
        // `:visible` picks the one rendered at the current viewport.
        id: 'open-first-venue',
        description:
          'Open the first venue detail page from the admin venues index (UUID-stable coverage of /admin/venues/[id])',
        run: async (page: Page) => {
          const link = page
            .locator(
              'a[href^="/admin/venues/"]:not([href="/admin/venues/robots-audit"]):visible',
            )
            .first();
          // Unhydrated, the link still navigates, but as a full page load
          // rather than the client transition the page is built for.
          await waitForHydrated(link);
          await link.click();
          // `commit`: leaving the index is the signal here. The sweep's
          // ready-state wait then covers the detail page's loading skeleton.
          await page.waitForURL(
            (url) =>
              /^\/admin\/venues\/[^/]+$/.test(url.pathname) &&
              url.pathname !== '/admin/venues/robots-audit',
            { waitUntil: 'commit' },
          );
        },
      },
      // The venue page's tabs (3b part 1). Each runs on the page the step
      // before left behind, so the same venue is walked through
      // `?tab=runs|source|details|guide`; open-first-venue above captures
      // Overview, the tab the page opens on.
      ...(['runs', 'source', 'details', 'guide'] as const).map((key) => ({
        id: `venue-tab-${key}`,
        description: `Switch the venue page to its ${key} tab (?tab=${key})`,
        run: async (page: Page) => {
          const tab = page.locator(`#venue-tab-${key}`);
          await waitForHydrated(tab);
          await tab.click();
          await page.waitForURL((url) => url.searchParams.get('tab') === key);
        },
      })),
    ],
  },
  {
    id: 'admin-robots-audit',
    path: '/admin/venues/robots-audit',
    tags: ['admin'],
    auth: 'admin',
  },
  {
    id: 'admin-crawl',
    path: '/admin/crawl',
    tags: ['admin'],
    auth: 'admin',
  },
  {
    // The id stays so earlier audit runs still line up; the page moved to
    // /admin/people (admin 5a), and /admin/users redirects there.
    id: 'admin-users',
    path: '/admin/people',
    tags: ['admin'],
    auth: 'admin',
  },
  {
    // /admin/users/:userId keys on the Clerk user id (identity source of
    // truth); this is the seeded `alpha` fixture user from fixture-users.ts.
    id: 'admin-user-detail',
    path: '/admin/users/user_3GYqkhiaCasabdEYXqtsdiUYjnD',
    tags: ['admin'],
    auth: 'admin',
  },
  {
    id: 'admin-invite-codes',
    path: '/admin/people/invite-codes',
    tags: ['admin'],
    auth: 'admin',
  },
]);

export default manifest;
