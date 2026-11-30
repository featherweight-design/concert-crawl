// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

const { serwistInit, sentryConfig } = vi.hoisted(() => ({
  serwistInit: vi.fn(() => (config: unknown) => config),
  sentryConfig: vi.fn((config: unknown, _options: unknown) => config),
}));

vi.mock('@serwist/next', () => ({ default: serwistInit }));
vi.mock('@sentry/nextjs/config', () => ({
  withSentryConfig: sentryConfig,
}));

describe('next.config Serwist options', () => {
  // ServiceWorkerRegistration owns registration and catches its failures.
  // Serwist's own auto-register calls `window.serwist.register()` without a
  // catch, so a browser whose `register()` resolves to nothing threw an
  // unhandled "reading 'waiting'" rejection on every page (CONCERT-CRAWL-WEB-2).
  it('leaves service worker registration to the app', async () => {
    await import('./next.config');
    expect(serwistInit).toHaveBeenCalledWith(
      expect.objectContaining({ register: false }),
    );
  });
});

describe('next.config Sentry options', () => {
  // Browser events go through our own origin, so a blocker that drops
  // sentry.io requests does not drop them (the proxy matcher skips the path).
  it('tunnels browser events through SENTRY_TUNNEL_ROUTE', async () => {
    // A fresh module, so the call asserted on is this import's, not one left
    // over from an earlier test in the file.
    vi.resetModules();
    sentryConfig.mockClear();
    const { SENTRY_TUNNEL_ROUTE } = await import('./src/lib/sentry-tunnel');
    await import('./next.config');
    expect(sentryConfig).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ tunnelRoute: SENTRY_TUNNEL_ROUTE }),
    );
  });
});

describe('next.config redirects', () => {
  // The cutover moved the custom screens to the stock paths; a link to the
  // old /new path must still land on the form. The feature cards moved to
  // /about and the version timeline is gone, so an old link to either lands
  // there. All temporary, so a target can still change.
  it('sends the retired paths to their new homes', async () => {
    const { default: config } = await import('./next.config');
    expect(await config.redirects?.()).toEqual([
      { source: '/sign-in/new', destination: '/sign-in', permanent: false },
      { source: '/sign-up/new', destination: '/sign-up', permanent: false },
      { source: '/whats-new', destination: '/about', permanent: false },
      { source: '/changelog', destination: '/about', permanent: false },
    ]);
  });
});

describe('next.config server action body limit', () => {
  // Lane 9d finding 4: the limit is global, so it stays the smallest whole
  // size that fits the Icon step's glyph-drafts request (Next reads `mb` as
  // MiB). The Icon step sends at most REFERENCE_LIMIT references of
  // REFERENCE_MAX_CHARS each, and the API allows 16,000 bytes around them
  // (venue-glyph.ts, GLYPH_DRAFT_MAX_BODY_BYTES). Raising either web cap
  // fails this test until the limit follows.
  it('fits the glyph-drafts request and no more', async () => {
    const { default: config } = await import('./next.config');
    const { REFERENCE_LIMIT, REFERENCE_MAX_CHARS } =
      await import('./src/components/admin/add-venue/icon-rules');
    const glyphDraftMaxBytes = REFERENCE_LIMIT * REFERENCE_MAX_CHARS + 16_000;
    const limit = config.experimental?.serverActions?.bodySizeLimit;
    expect(limit).toBe('3mb');
    const mebibyte = 1024 * 1024;
    expect(3 * mebibyte).toBeGreaterThan(glyphDraftMaxBytes);
    expect(2 * mebibyte).toBeLessThan(glyphDraftMaxBytes);
  });
});
