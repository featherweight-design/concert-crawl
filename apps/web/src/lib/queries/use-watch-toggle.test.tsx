// @vitest-environment jsdom

import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';

vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: async () => 'tok', userId: 'user_1' }),
}));

const { put, toastError } = vi.hoisted(() => ({
  put: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock('@/lib/api', () => ({ apiClient: { put } }));
vi.mock('sonner', () => ({ toast: { error: toastError } }));

const { useWatchToggle } = await import('./use-watch-toggle');
const { watchingQueryKey } = await import('./use-watching');

const COPY = CONSUMER_COPY.toggleFailures;

const setup = (options?: { silent?: boolean }) => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useWatchToggle(options), { wrapper });
  const watched = () =>
    (
      client.getQueryData<{ eventId: string }[]>(watchingQueryKey('user_1')) ??
      []
    ).map((show) => show.eventId);
  return { client, result, watched };
};

describe('useWatchToggle', () => {
  beforeEach(() => {
    put.mockReset();
    toastError.mockReset();
  });

  it.each([true, false])(
    'sends the state it wants (%s), so a stale page cannot flip it',
    async (watching) => {
      put.mockResolvedValue({ watching });
      const { result } = setup();
      act(() => result.current.mutate({ eventId: 'ev1', watching }));
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(put).toHaveBeenCalledWith('/v1/watching/ev1', 'tok', { watching });
    },
  );

  it('watching a show already in the list keeps one row, not none', async () => {
    put.mockResolvedValue({ watching: true });
    const { client, result, watched } = setup();
    client.setQueryData(watchingQueryKey('user_1'), [{ eventId: 'ev1' }]);
    act(() => result.current.mutate({ eventId: 'ev1', watching: true }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(watched()).toEqual(['ev1']);
  });

  it.each([
    [true, COPY.watchFailed, []],
    [false, COPY.unwatchFailed, ['ev1']],
  ] as const)(
    'puts the list back and says so when it fails (%s)',
    async (watching, text, before) => {
      put.mockRejectedValue(new Error('Failed to fetch'));
      const { client, result, watched } = setup();
      client.setQueryData(
        watchingQueryKey('user_1'),
        before.map((eventId) => ({ eventId })),
      );
      act(() => result.current.mutate({ eventId: 'ev1', watching }));
      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(watched()).toEqual(before);
      expect(toastError).toHaveBeenCalledWith(text, expect.anything());
    },
  );

  it('stays quiet for a caller that handles the failure itself', async () => {
    put.mockRejectedValue(new Error('gone'));
    const { result } = setup({ silent: true });
    act(() => result.current.mutate({ eventId: 'ev1', watching: true }));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(toastError).not.toHaveBeenCalled();
  });
});
