// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasSeenAbout, markAboutSeen } from './about-seen';

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('about-seen', () => {
  it('reads unseen until marked, then seen', () => {
    expect(hasSeenAbout()).toBe(false);
    markAboutSeen();
    expect(hasSeenAbout()).toBe(true);
  });

  it('reads blocked storage as unseen', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(hasSeenAbout()).toBe(false);
  });

  it('swallows a blocked write', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => markAboutSeen()).not.toThrow();
  });
});
