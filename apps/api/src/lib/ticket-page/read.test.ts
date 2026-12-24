import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { lookupMock } = vi.hoisted(() => ({ lookupMock: vi.fn() }));
vi.mock('node:dns/promises', () => ({ lookup: lookupMock }));
vi.mock('@concert-crawl/crawler-core/robots', async (original) => ({
  ...(await original<object>()),
  checkRobots: vi.fn(),
  getCrawlDelayMs: vi.fn(),
}));
// No real pauses; the delay asked for is asserted on the call instead.
vi.mock('@concert-crawl/crawler-core/jitter', () => ({
  jitter: vi.fn().mockReturnValue(0),
}));

import { jitter } from '@concert-crawl/crawler-core/jitter';
import {
  checkRobots,
  getCrawlDelayMs,
} from '@concert-crawl/crawler-core/robots';
import { CRAWLER_USER_AGENT } from '@concert-crawl/types';
import { HeldError, readTicketPage } from './read.js';

const URL_ = 'https://tickets.example/show';
const fetchMock = vi.fn();
const answer = (status: number, body = '', headers = {}) =>
  new Response(status === 204 ? null : body, { status, headers });

beforeEach(() => {
  lookupMock.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
  vi.mocked(checkRobots).mockResolvedValue({ status: 'allowed' });
  vi.mocked(getCrawlDelayMs).mockResolvedValue(null);
  vi.mocked(jitter).mockReturnValue(0);
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

const read = () => readTicketPage(URL_, '2027-06-02');

describe('readTicketPage', () => {
  it('reads the price with our own user agent, after the 3 second wait', async () => {
    fetchMock.mockResolvedValue(answer(200, '<p>GA ticket $45.50 + fees</p>'));
    expect(await read()).toEqual({
      state: 'price',
      min: 45.5,
      max: null,
      label: 'GA',
      fees: 'extra',
    });
    expect(jitter).toHaveBeenCalledWith(3000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(headers.get('user-agent')).toBe(CRAWLER_USER_AGENT);
  });

  it('says when the page has no price', async () => {
    fetchMock.mockResolvedValue(answer(200, '<p>On sale Friday</p>'));
    expect(await read()).toEqual({ state: 'no_price' });
  });

  it('does not call an empty answer a page without a price', async () => {
    fetchMock.mockResolvedValue(answer(202, ''));
    expect(await read()).toEqual({ state: 'failed', httpStatus: 202 });
  });

  it('never requests a page robots.txt disallows', async () => {
    vi.mocked(checkRobots).mockResolvedValue({ status: 'disallowed' });
    expect(await read()).toEqual({ state: 'not_allowed' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('waits a longer Crawl-delay, and won’t go faster than one it can’t wait', async () => {
    vi.mocked(getCrawlDelayMs).mockResolvedValue(10_000);
    fetchMock.mockResolvedValue(answer(200, ''));
    await read();
    expect(jitter).toHaveBeenCalledWith(10_000);
    fetchMock.mockClear();
    vi.mocked(getCrawlDelayMs).mockResolvedValue(600_000);
    expect(await read()).toEqual({ state: 'not_allowed' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([401, 403, 429] as const)(
    'stops at a %i, asked once',
    async (status) => {
      fetchMock.mockResolvedValue(answer(status));
      expect(await read()).toEqual({
        state: 'refused',
        httpStatus: status,
        url: URL_,
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it('takes a 429 on robots.txt as the refusal it is', async () => {
    vi.mocked(checkRobots).mockResolvedValue({
      status: 'unreachable',
      reason: 'robots.txt answered HTTP 429',
    });
    expect(await read()).toEqual({
      state: 'refused',
      httpStatus: 429,
      url: URL_,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fails on an error page, a network error and an unreachable robots.txt', async () => {
    fetchMock.mockResolvedValueOnce(answer(500));
    expect(await read()).toEqual({ state: 'failed', httpStatus: 500 });
    fetchMock.mockRejectedValueOnce(new Error('reset'));
    expect(await read()).toEqual({ state: 'failed', httpStatus: null });
    vi.mocked(checkRobots).mockResolvedValue({
      status: 'unreachable',
      reason: 'timed out',
    });
    expect(await read()).toEqual({ state: 'failed', httpStatus: null });
  });

  it('asks nothing of a link that is not on the public internet', async () => {
    lookupMock.mockResolvedValue([{ address: '10.0.0.5', family: 4 }]);
    expect(await read()).toEqual({ state: 'failed', httpStatus: null });
    expect(checkRobots).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('asks before each request, and names the site that refused', async () => {
    const seller = 'https://seller.example/x';
    const asked: string[] = [];
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/robots.txt')) return answer(404);
      asked.push(url);
      return url === URL_ ? answer(302, '', { location: seller }) : answer(403);
    });
    const mayAsk = vi.fn(async (_url: string) => {});
    expect(await readTicketPage(URL_, '2027-06-02', mayAsk)).toEqual({
      state: 'refused',
      httpStatus: 403,
      url: seller,
    });
    expect(mayAsk.mock.calls).toEqual([[URL_], [seller]]);

    asked.length = 0;
    const held = { state: 'failed', httpStatus: null } as const;
    mayAsk.mockImplementation(async (url) => {
      if (url === seller) throw new HeldError(held);
    });
    expect(await readTicketPage(URL_, '2027-06-02', mayAsk)).toEqual(held);
    expect(asked).toEqual([URL_]);
  });
});
