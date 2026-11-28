// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const captureMessage = vi.fn();
vi.mock('@sentry/nextjs', () => ({ captureMessage }));

const { markSignupStage, reportSignupTiming } = await import('./signup-timing');

const KEY = 'cc.signupTiming';

// The report waits a frame; frames run only when a test says so.
let frames: FrameRequestCallback[] = [];
const nextFrame = () => {
  const due = frames;
  frames = [];
  for (const callback of due) callback(0);
};

describe('signup timing (temporary)', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    captureMessage.mockClear();
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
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
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_000);
    markSignupStage('done');
    vi.setSystemTime(1_400);
    markSignupStage('navigate');
    vi.setSystemTime(2_000);
    reportSignupTiming();
    // Sent on the frame after mount, not during it.
    expect(captureMessage).not.toHaveBeenCalled();
    nextFrame();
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
    nextFrame();
    expect(captureMessage).toHaveBeenCalledTimes(1);
  });

  it('drops a record from a sign-up that never reached the tour', () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_ENVIRONMENT', 'staging');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_000);
    markSignupStage('done');
    vi.setSystemTime(1_000 + 3 * 60 * 1000);
    reportSignupTiming();
    nextFrame();
    expect(captureMessage).not.toHaveBeenCalled();
  });

  it('drops a record with no success stamp', () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_ENVIRONMENT', 'staging');
    vi.useFakeTimers({ toFake: ['Date'] });
    markSignupStage('navigate');
    reportSignupTiming();
    nextFrame();
    expect(captureMessage).not.toHaveBeenCalled();
  });
});
