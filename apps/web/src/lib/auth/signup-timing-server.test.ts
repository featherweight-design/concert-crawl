import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const captureMessage = vi.fn();
const flush = vi.fn(async () => true);
vi.mock('@sentry/nextjs', () => ({ captureMessage, flush }));
const after = vi.fn();
vi.mock('next/server', () => ({ after }));

const { reportSignupServerTiming } = await import('./signup-timing-server');

const split = { authMs: 40, redeemMs: 120, redeemStatus: 200, totalMs: 170 };

describe('signup server timing (temporary)', () => {
  beforeEach(() => {
    captureMessage.mockClear();
    after.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('does nothing outside staging', () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_ENVIRONMENT', 'production');
    reportSignupServerTiming(split);
    expect(after).not.toHaveBeenCalled();
  });

  it('sends the split after the response on staging', async () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_ENVIRONMENT', 'staging');
    reportSignupServerTiming(split);
    expect(after).toHaveBeenCalledTimes(1);
    expect(captureMessage).not.toHaveBeenCalled();
    await after.mock.calls[0]?.[0]();
    expect(captureMessage).toHaveBeenCalledWith(
      'signup-timing-server',
      expect.objectContaining({ extra: split }),
    );
    expect(flush).toHaveBeenCalled();
  });

  it('never throws when after() does', () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_ENVIRONMENT', 'staging');
    after.mockImplementation(() => {
      throw new Error('outside a request scope');
    });
    expect(() => reportSignupServerTiming(split)).not.toThrow();
  });
});
