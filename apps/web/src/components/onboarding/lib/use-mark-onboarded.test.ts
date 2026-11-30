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

const clearCookie = () => {
  document.cookie = 'cc_onboarded=; Path=/; Max-Age=0';
};

afterEach(() => {
  clearCookie();
  auth.userId = 'user_new';
  auth.sessionClaims = undefined;
  auth.getToken.mockClear();
  post.mockReset().mockResolvedValue({});
});

describe('useMarkOnboarded', () => {
  it('stamps first, then sets the cookie to the user once the write answers', async () => {
    let answer: (value: object) => void = () => {};
    post.mockImplementationOnce(
      () =>
        new Promise<object>((resolve) => {
          answer = resolve;
        }),
    );
    const { result } = renderHook(() => useMarkOnboarded());
    const done = result.current();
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
    // Lane 9d finding 2: the proxy trusts this cookie, so it must not exist
    // before the stamp it stands for has been confirmed.
    expect(document.cookie).not.toContain('cc_onboarded');
    answer({});
    await done;
    expect(document.cookie).toContain('cc_onboarded=user_new');
  });

  it('sets no cookie, and never throws, when the stamp write fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    post.mockRejectedValueOnce(new Error('502'));
    const { result } = renderHook(() => useMarkOnboarded());
    await expect(result.current()).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
    expect(document.cookie).not.toContain('cc_onboarded');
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
    expect(document.cookie).not.toContain('cc_onboarded');
    error.mockRestore();
  });

  it('logs, and sets no cookie, when there is no session token', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    auth.getToken.mockResolvedValueOnce(null);
    const { result } = renderHook(() => useMarkOnboarded());
    await expect(result.current()).resolves.toBeUndefined();
    expect(post).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
    expect(document.cookie).not.toContain('cc_onboarded');
    error.mockRestore();
  });

  it('skips the write when the token already carries a stamp', async () => {
    auth.sessionClaims = { metadata: { onboardedAt: '2026-11-01T00:00:00Z' } };
    const { result } = renderHook(() => useMarkOnboarded());
    result.current();
    expect(document.cookie).toContain('cc_onboarded=user_new');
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
