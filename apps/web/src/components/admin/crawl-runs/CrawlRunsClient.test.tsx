// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import type { BatchPage, BatchRow, RunningCrawl } from './batch-data';
import type * as BatchData from './batch-data';

const mockReplace = vi.fn();
let mockSearch = '';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: mockReplace }),
  useSearchParams: () => new URLSearchParams(mockSearch),
}));

const getToken = vi.fn(async () => 'token');
vi.mock('@clerk/nextjs', () => ({ useAuth: () => ({ getToken }) }));
vi.mock('@/components/admin/crawl/CrawlAllDialog', () => ({
  CrawlAllButton: ({ hidden }: { hidden?: boolean }) =>
    hidden ? null : <button type="button">Crawl all venues…</button>,
}));

const fetchBatchPage =
  vi.fn<(getToken: unknown, path: string) => Promise<BatchPage>>();
const fetchCrawlSchedule = vi.fn(async () => ({
  nextCrawlAt: null,
  usualMs: 19 * 60_000,
}));
const fetchRunningCrawl = vi.fn<() => Promise<RunningCrawl | null>>();
const stopCrawl = vi.fn<(key: string) => Promise<void>>();
vi.mock('./batch-data', async (importOriginal) => ({
  ...(await importOriginal<typeof BatchData>()),
  fetchBatchPage: (getTokenFn: unknown, path: string) =>
    fetchBatchPage(getTokenFn, path),
  fetchCrawlSchedule: () => fetchCrawlSchedule(),
  fetchRunningCrawl: () => fetchRunningCrawl(),
  stopCrawl: (_getToken: unknown, key: string) => stopCrawl(key),
}));

import { CrawlRunsClient } from './CrawlRunsClient';
import { RUNNING_POLL_MS } from './useRunningCrawl';

const COUNTS = {
  ok: 1,
  low: 0,
  notOk: 0,
  unchanged: 0,
  skipped: 0,
  total: 1,
  failed: 0,
  blocked: 0,
};

const batch = (key: string, venueName: string): BatchRow => ({
  key,
  kind: 'by_hand',
  startedAt: '2026-11-10T21:14:00.000Z',
  endedAt: '2026-11-10T21:18:00.000Z',
  night: null,
  venueCount: 1,
  counts: COUNTS,
  eventsFound: 10,
  pending: 0,
  stopped: 0,
  didntStart: false,
  costUsd: 0.1,
  linkKey: `run:${key}`,
  crawlAll: false,
  trial: false,
  venueName,
  actorHandle: null,
  retry: null,
});

const page = (
  rows: BatchRow[],
  nextBefore: string | null = null,
): BatchPage => ({
  rows,
  hasMore: nextBefore !== null,
  nextBefore,
});

/** A promise the test settles by hand. */
const deferred = <T,>() => {
  let resolve: (value: T) => void = () => {};
  let reject: (err: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const rowNames = () =>
  screen
    .queryAllByTestId('crawl-batch-row')
    .map((row) => row.getAttribute('aria-label') ?? '');

beforeEach(() => {
  mockSearch = '';
  mockReplace.mockClear();
  fetchBatchPage.mockReset();
  fetchRunningCrawl.mockReset().mockResolvedValue(null);
  stopCrawl.mockReset().mockResolvedValue(undefined);
  window.matchMedia = vi.fn().mockImplementation(() => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('CrawlRunsClient', () => {
  it('lets only the newest load write', async () => {
    const slowAll = deferred<BatchPage>();
    fetchBatchPage
      .mockReturnValueOnce(slowAll.promise)
      .mockResolvedValueOnce(page([batch('b', 'Bluebird')]));
    const view = render(<CrawlRunsClient />);
    mockSearch = 'kind=by_hand';
    view.rerender(<CrawlRunsClient />);
    await screen.findByText('Re-crawl · Bluebird');
    await act(async () => slowAll.resolve(page([batch('a', 'Ball Arena')])));
    expect(rowNames().join()).toContain('Bluebird');
    expect(rowNames().join()).not.toContain('Ball Arena');
  });

  it('drops a Load more that lands after the filter changed', async () => {
    const more = deferred<BatchPage>();
    fetchBatchPage
      .mockResolvedValueOnce(
        page([batch('a', 'Ball Arena')], '2026-11-01T00:00:00.000Z'),
      )
      .mockReturnValueOnce(more.promise)
      .mockResolvedValueOnce(page([batch('b', 'Bluebird')]));
    const view = render(<CrawlRunsClient />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Load 25 more' }),
    );
    expect(fetchBatchPage.mock.calls[1]?.[1]).toContain(
      'before=2026-11-01T00%3A00%3A00.000Z',
    );
    mockSearch = 'kind=by_hand';
    view.rerender(<CrawlRunsClient />);
    await screen.findByText('Re-crawl · Bluebird');
    await act(async () => more.resolve(page([batch('c', 'Cervantes')])));
    expect(rowNames()).toHaveLength(1);
    expect(rowNames()[0]).toContain('Bluebird');
  });

  it('switches ?kind= from the pills and loads that filter', async () => {
    fetchBatchPage.mockResolvedValue(page([batch('a', 'Ball Arena')]));
    const view = render(<CrawlRunsClient />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nightly' }));
    expect(mockReplace).toHaveBeenCalledWith('/admin/crawl?kind=nightly', {
      scroll: false,
    });
    mockSearch = 'kind=nightly';
    view.rerender(<CrawlRunsClient />);
    await screen.findByRole('button', { name: 'Nightly', pressed: true });
    expect(fetchBatchPage.mock.calls.at(-1)?.[1]).toBe(
      '/v1/admin/crawl/batches?kind=nightly&limit=25',
    );
  });

  it('shows Couldn’t load, then the list after Try again', async () => {
    fetchBatchPage
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce(page([batch('a', 'Ball Arena')]));
    render(<CrawlRunsClient />);
    expect(await screen.findByTestId('couldnt-load')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText('Re-crawl · Ball Arena');
    expect(screen.queryByTestId('couldnt-load')).not.toBeInTheDocument();
  });

  it('keeps Load more, not the empty line, while older pages remain', async () => {
    fetchBatchPage.mockResolvedValueOnce(page([], '2026-11-01T00:00:00.000Z'));
    mockSearch = 'kind=by_hand';
    render(<CrawlRunsClient />);
    expect(
      await screen.findByRole('button', { name: 'Load 25 more' }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('runs-filter-empty')).not.toBeInTheDocument();
  });
});

describe('a running Crawl all', () => {
  const running: RunningCrawl = {
    key: 'run:1762809240:abcd1234',
    total: 19,
    done: 8,
    waiting: 10,
    skipped: 0,
    venueName: 'Gothic Theatre',
  };

  it('says where it is, and Stop ends it after the venue it is on', async () => {
    fetchBatchPage.mockResolvedValue(page([batch('a', 'Ball Arena')]));
    fetchRunningCrawl
      .mockResolvedValueOnce(running)
      .mockResolvedValue({ ...running, waiting: 0, skipped: 10 });
    render(<CrawlRunsClient />);
    const banner = await screen.findByTestId('running-crawl');
    expect(banner).toHaveTextContent('Crawling all venues · 8 of 19');
    expect(banner).toHaveTextContent(
      'Now: Gothic Theatre · about 11 min left · you can leave this page',
    );
    expect(screen.queryByText('Crawl all venues…')).toBeNull();

    fireEvent.click(
      screen.getByRole('button', { name: 'Stop crawling all venues' }),
    );
    await screen.findByText('Stopping · 10 venues skipped');
    expect(stopCrawl).toHaveBeenCalledWith('run:1762809240:abcd1234');
    expect(banner).toHaveTextContent(
      'Gothic Theatre finishes first, then the crawl ends',
    );
    expect(
      screen.queryByRole('button', { name: 'Stop crawling all venues' }),
    ).toBeNull();
  });

  it('polls: a first read that fails tries again, and the list follows the crawl', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      fetchBatchPage.mockResolvedValue(page([batch('a', 'Ball Arena')]));
      fetchRunningCrawl
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce(running)
        .mockResolvedValueOnce({ ...running, done: 9, waiting: 9 })
        .mockResolvedValue(null);
      const tick = (ms = RUNNING_POLL_MS) =>
        act(async () => {
          await vi.advanceTimersByTimeAsync(ms);
        });
      render(<CrawlRunsClient />);
      await tick(0);
      expect(screen.queryByTestId('running-crawl')).toBeNull();
      await tick();
      expect(screen.getByTestId('running-crawl')).toHaveTextContent('8 of 19');
      expect(fetchBatchPage).toHaveBeenCalledTimes(1);
      await tick();
      expect(screen.getByTestId('running-crawl')).toHaveTextContent('9 of 19');
      expect(fetchBatchPage).toHaveBeenCalledTimes(2);
      await tick();
      expect(screen.queryByTestId('running-crawl')).toBeNull();
      expect(fetchBatchPage).toHaveBeenCalledTimes(3);
      // It ended: no more reads.
      await tick();
      expect(fetchRunningCrawl).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says so when Stop fails, and offers it again', async () => {
    fetchBatchPage.mockResolvedValue(page([]));
    fetchRunningCrawl.mockResolvedValue(running);
    stopCrawl.mockRejectedValue(new Error('offline'));
    render(<CrawlRunsClient />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Stop crawling all venues' }),
    );
    await screen.findByText('Couldn’t stop the crawl');
    expect(screen.getByText('It is still running.')).toBeInTheDocument();
  });

  it('shows Crawl all when nothing runs', async () => {
    fetchBatchPage.mockResolvedValue(page([]));
    render(<CrawlRunsClient />);
    await screen.findByText('No crawls yet.');
    expect(screen.queryByTestId('running-crawl')).toBeNull();
    expect(screen.getByText('Crawl all venues…')).toBeInTheDocument();
  });
});
