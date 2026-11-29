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

  // With no browser DSN the browser sends nothing: the route refuses every
  // request rather than fall back to the server SDK's DSN.
  it('refuses everything when no browser DSN is set', async () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', '  ');
    const { POST } = await import('./route');
    expect(createRoute).not.toHaveBeenCalled();
    const res = await POST(
      new Request('http://localhost/sentry-tunnel', { method: 'POST' }),
    );
    expect(res.status).toBe(404);
  });
});
