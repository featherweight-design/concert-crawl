// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const captureMessage = vi.fn();
vi.mock('@sentry/nextjs', () => ({ captureMessage }));

const { markSignupStage, reportSignupTiming } = await import('./signup-timing');

const KEY = 'cc.signupTiming';

describe('signup timing (temporary)', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    captureMessage.mockClear();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('stamps and sends nothing outside staging', () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_ENVIRONMENT', 'production');
    markSignupStage('done');
    reportSignupTiming();
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    expect(captureMessage).not.toHaveBeenCalled();
  });

  it('sends the gaps once, from the tour, on staging', () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_ENVIRONMENT', 'staging');
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    markSignupStage('done');
    vi.setSystemTime(1_400);
    markSignupStage('navigate');
    vi.setSystemTime(2_000);
    reportSignupTiming();
    expect(captureMessage).toHaveBeenCalledTimes(1);
    expect(captureMessage).toHaveBeenCalledWith(
      'signup-timing',
      expect.objectContaining({
        tags: { site: 'signup-timing' },
        extra: expect.objectContaining({
          doneToNavigateMs: 400,
          navigateToPaintMs: 600,
          doneToPaintMs: 1_000,
        }),
      }),
    );
    // The record is spent: a later tour visit sends nothing.
    reportSignupTiming();
    expect(captureMessage).toHaveBeenCalledTimes(1);
  });

  it('drops a record with no success stamp', () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_ENVIRONMENT', 'staging');
    markSignupStage('navigate');
    reportSignupTiming();
    expect(captureMessage).not.toHaveBeenCalled();
  });
});
