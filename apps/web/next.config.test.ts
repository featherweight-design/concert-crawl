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
