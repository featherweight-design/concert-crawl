// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STAMP_WAIT_MS, leaveTour } from './leave-tour';

const assign = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('location', { ...window.location, assign });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  assign.mockReset();
});

describe('leaveTour', () => {
  it("waits for the stamp's answer before the full load", async () => {
    let markSent = () => {};
    const sent = new Promise<void>((resolve) => {
      markSent = resolve;
    });
    const left = leaveTour('/events', sent);
    await vi.advanceTimersByTimeAsync(10);
    // A full load now would leave before the cookie that lets it through.
    expect(assign).not.toHaveBeenCalled();
    markSent();
    await left;
    expect(assign).toHaveBeenCalledWith('/events');
  });

  it('never holds the person on the tour past STAMP_WAIT_MS', async () => {
    const left = leaveTour('/events', new Promise<void>(() => {}));
    await vi.advanceTimersByTimeAsync(STAMP_WAIT_MS);
    await left;
    expect(assign).toHaveBeenCalledWith('/events');
  });
});
