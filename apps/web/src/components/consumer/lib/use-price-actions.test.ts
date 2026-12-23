// @vitest-environment jsdom

import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { usePriceActions } from './use-price-actions';

const copy = CONSUMER_COPY.priceActions;
const getToken = vi.fn<() => Promise<string | null>>();
const refresh = vi.fn();
vi.mock('@clerk/nextjs', () => ({ useAuth: () => ({ getToken }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

const fetchMock = vi.fn<typeof fetch>();
const seen = { id: 'sub-1', priceMin: '40.00', priceMax: null, tier: 'GA' };

const answer = (status: number, body: unknown = {}) =>
  fetchMock.mockResolvedValue(
    new Response(status === 204 ? null : JSON.stringify(body), { status }),
  );
const actions = () => renderHook(() => usePriceActions('evt-1')).result.current;
const lastToast = () => vi.mocked(toast.error).mock.calls.at(-1)?.[0];

beforeEach(() => {
  vi.clearAllMocks();
  getToken.mockResolvedValue('test-token');
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('confirmPrice', () => {
  it('sends the price on screen and stays quiet when it lands', async () => {
    answer(200);
    expect(await actions().confirmPrice(seen, 'same-vendor')).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toContain('/v1/events/evt-1/price-submissions/sub-1/confirm');
    expect(JSON.parse(String(init?.body))).toEqual({
      method: 'same-vendor',
      seen: { priceMin: 40, priceMax: null, tier: 'GA' },
    });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each([
    ['an edited price', 409, { code: 'price_edited' }, copy.confirmEdited],
    [
      'a second confirm',
      409,
      { code: 'already_confirmed' },
      copy.confirmAlready,
    ],
    ['any other refusal', 400, {}, copy.confirmRefused],
  ])('says so and refreshes on %s', async (_label, status, body, message) => {
    answer(status, body);
    expect(await actions().confirmPrice(seen, 'same-vendor')).toBe(false);
    expect(lastToast()).toBe(message);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('asks for another try when the request fails, without a refresh', async () => {
    answer(500);
    await actions().confirmPrice(seen, 'same-vendor');
    fetchMock.mockRejectedValue(new TypeError('offline'));
    await actions().confirmPrice(seen, 'same-vendor');
    getToken.mockResolvedValue(null);
    await actions().confirmPrice(seen, 'same-vendor');
    expect(vi.mocked(toast.error).mock.calls.map(([text]) => text)).toEqual([
      copy.confirmFailed,
      copy.confirmFailed,
      copy.confirmFailed,
    ]);
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('withdrawPrice', () => {
  it.each([204, 404])('counts %i as withdrawn', async (status) => {
    answer(status);
    expect(await actions().withdrawPrice('sub-1')).toBe(true);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('says why when it is refused or fails', async () => {
    answer(409);
    expect(await actions().withdrawPrice('sub-1')).toBe(false);
    expect(lastToast()).toBe(copy.withdrawRefused);
    expect(refresh).toHaveBeenCalledTimes(1);
    answer(500);
    expect(await actions().withdrawPrice('sub-1')).toBe(false);
    expect(lastToast()).toBe(copy.withdrawFailed);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
