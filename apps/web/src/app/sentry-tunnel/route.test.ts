// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

const { createRoute } = vi.hoisted(() => ({
  createRoute: vi.fn((_options: unknown) => ({ POST: vi.fn() })),
}));

vi.mock('@sentry/nextjs/tunnel', () => ({
  createSentryTunnelRoute: createRoute,
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  createRoute.mockClear();
});

describe('sentry-tunnel route', () => {
  // Pinned to the browser's DSN, so the tunnel cannot relay events into
  // anyone else's Sentry project.
  it('forwards only for the DSN the browser SDK reports to', async () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'https://key@o1.ingest.sentry.io/2');
    await import('./route');
    expect(createRoute).toHaveBeenCalledWith({
      allowedDsns: ['https://key@o1.ingest.sentry.io/2'],
    });
  });

  // With no browser DSN the SDK falls back to the server's, and refuses
  // every event when that is unset too.
  it('leaves the allow-list to the SDK when no browser DSN is set', async () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', '');
    await import('./route');
    expect(createRoute).toHaveBeenCalledWith({});
  });
});
