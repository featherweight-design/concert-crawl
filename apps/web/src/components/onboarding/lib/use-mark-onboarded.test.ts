// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

interface AuthMock {
  userId: string | null;
  sessionClaims: unknown;
  getToken: Mock<() => Promise<string | null>>;
}
const auth = vi.hoisted((): AuthMock => ({
  userId: 'user_new',
  sessionClaims: undefined,
  getToken: vi.fn(async () => 'tok'),
}));
vi.mock('@clerk/nextjs', () => ({ useAuth: () => auth }));

const post = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock('@/lib/api', () => ({ apiClient: { post } }));

import { useMarkOnboarded } from './use-mark-onboarded';

// document.cookie reads back name=value only, so the writes are recorded to
// tell the session cookie (no Max-Age) from the long-lived one.
const cookieWrites: string[] = [];
const cookieAccessor = Object.getOwnPropertyDescriptor(
  Document.prototype,
  'cookie',
);
Object.defineProperty(document, 'cookie', {
  configurable: true,
  get: () => cookieAccessor?.get?.call(document),
  set: (value: string) => {
    cookieWrites.push(value);
    cookieAccessor?.set?.call(document, value);
  },
});
const persisted = (): boolean =>
  cookieWrites.some((write) =>
    /^cc_onboarded=user_new;.*Max-Age=\d*[1-9]/.test(write),
  );

const clearCookie = () => {
  document.cookie = 'cc_onboarded=; Path=/; Max-Age=0';
};

afterEach(() => {
  clearCookie();
  cookieWrites.length = 0;
  auth.userId = 'user_new';
  auth.sessionClaims = undefined;
  auth.getToken.mockClear();
  post.mockReset().mockResolvedValue({});
});

describe('useMarkOnboarded', () => {
  it('lets this session through at once, and persists once the write answers', async () => {
    let answer: (value: object) => void = () => {};
    post.mockImplementationOnce(
      () =>
        new Promise<object>((resolve) => {
          answer = resolve;
        }),
    );
    const { result } = renderHook(() => useMarkOnboarded());
    const done = result.current();
    // A slow stamp never holds the visitor: the session cookie is already set.
    expect(document.cookie).toContain('cc_onboarded=user_new');
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/v1/me/onboarded',
        'tok',
        {},
        {
          keepalive: true,
        },
      ),
    );
    // Lane 9d finding 2: the long-lived cookie stands for a stamp, so it must
    // not exist before the stamp has been confirmed.
    expect(persisted()).toBe(false);
    answer({});
    await done;
    expect(persisted()).toBe(true);
  });

  it('keeps only the session cookie, and never throws, when the stamp write fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    post.mockRejectedValueOnce(new Error('502'));
    const { result } = renderHook(() => useMarkOnboarded());
    await expect(result.current()).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
    // This visit gets out of the tour; the stamp stays owed.
    expect(document.cookie).toContain('cc_onboarded=user_new');
    expect(persisted()).toBe(false);
    error.mockRestore();
  });

  it('settles on the stamp answer, not before it', async () => {
    post.mockImplementationOnce(() => new Promise(() => {}));
    const { result } = renderHook(() => useMarkOnboarded());
    let settled = false;
    void result.current().then(() => {
      settled = true;
    });
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(settled).toBe(false);
  });

  it('settles, never rejects, when the token cannot be read', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    auth.getToken.mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => useMarkOnboarded());
    await expect(result.current()).resolves.toBeUndefined();
    expect(post).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
    expect(persisted()).toBe(false);
    error.mockRestore();
  });

  it('logs, and persists nothing, when there is no session token', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    auth.getToken.mockResolvedValueOnce(null);
    const { result } = renderHook(() => useMarkOnboarded());
    await expect(result.current()).resolves.toBeUndefined();
    expect(post).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
    expect(persisted()).toBe(false);
    error.mockRestore();
  });

  it('skips the write when the token already carries a stamp', async () => {
    auth.sessionClaims = { metadata: { onboardedAt: '2026-11-01T00:00:00Z' } };
    const { result } = renderHook(() => useMarkOnboarded());
    result.current();
    expect(persisted()).toBe(true);
    await Promise.resolve();
    expect(auth.getToken).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('does nothing when signed out', () => {
    auth.userId = null;
    const { result } = renderHook(() => useMarkOnboarded());
    result.current();
    expect(document.cookie).not.toContain('cc_onboarded');
    expect(post).not.toHaveBeenCalled();
  });
});
