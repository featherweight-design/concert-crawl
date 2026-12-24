import { createDeadline } from '@concert-crawl/crawler-core/deadline';
import { jitter } from '@concert-crawl/crawler-core/jitter';
import {
  CrawlSkipError,
  checkRobots,
  getCrawlDelayMs,
  resolveCrawlDelayMs,
} from '@concert-crawl/crawler-core/robots';
import {
  RobotsDisallowedError,
  fetchFollowingRobots,
  raceSignal,
} from '@concert-crawl/crawler-core/robots-fetch';
import { CRAWLER_USER_AGENT, MIN_CRAWL_DELAY_MS } from '@concert-crawl/types';
import { apiLogger } from '../logger.js';
import { assertPublicHttpUrl } from '../public-url.js';
import { readTicketPagePrice, type TicketPageFees } from './price.js';

/** Each request's network allowance: robots.txt, the page, or a redirect. */
const REQUEST_TIMEOUT_MS = 10_000;
/** Every hop costs a full pacing wait, so this is what bounds the budget. */
const MAX_REDIRECTS = 3;
/** A seller's page is mostly script; the price data sits well inside this. */
const MAX_BYTES = 2 * 1024 * 1024;

/**
 * A site telling us no. A 401 is one here: a public ticket page has nothing
 * to sign in to, so it is how some sellers answer a crawler.
 */
const REFUSALS = [401, 403, 429] as const;
type RefusalStatus = (typeof REFUSALS)[number];
export const isRefusal = (status: number | null): status is RefusalStatus =>
  REFUSALS.some((refusal) => refusal === status);

export type TicketPageOutcome =
  | {
      state: 'price';
      min: number;
      max: number | null;
      label: string | null;
      fees: TicketPageFees | null;
    }
  | { state: 'no_price' }
  /** The seller's robots.txt says no, to the page or to our pace. */
  | { state: 'not_allowed' }
  /** A 401, 403 or 429 from `url`: we stop, and don't ask that site again today. */
  | { state: 'refused'; httpStatus: RefusalStatus; url: string }
  | { state: 'failed'; httpStatus: number | null };

/** Thrown by `mayAsk`: a site we may not ask now, and what to say instead. */
export class HeldError extends Error {
  constructor(readonly outcome: TicketPageOutcome) {
    super(`held: ${outcome.state}`);
  }
}

/** Asked right before the page and each redirect hop is requested. */
type MayAsk = (url: string) => Promise<void>;

/** robots.txt, then the page and each hop, all at their longest waits. */
const budgetMs = (delayMs: number): number =>
  REQUEST_TIMEOUT_MS +
  (1 + MAX_REDIRECTS) * (delayMs + 1_000 + REQUEST_TIMEOUT_MS);

const readCapped = async (response: Response): Promise<string> => {
  if (!response.body) return response.text();
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    const room = MAX_BYTES - total;
    text += decoder.decode(value.subarray(0, room), { stream: true });
    total += value.byteLength;
    if (total >= MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      return text;
    }
  }
};

/** An unreachable robots.txt that was itself a 429 is the seller's refusal. */
const unreachable = (reason: string, url: string): TicketPageOutcome =>
  /\bHTTP 429\b/.test(reason)
    ? { state: 'refused', httpStatus: 429, url }
    : { state: 'failed', httpStatus: null };

/**
 * Reads one show's ticket page under the crawl's own rules: robots.txt first
 * and never overridden, our own user agent, at least 3 seconds before the
 * page and before each redirect hop (longer when robots.txt asks for it), and
 * no second try after a refusal. Never throws.
 */
export const readTicketPage = async (
  ticketUrl: string,
  eventDate: string,
  mayAsk: MayAsk = async () => {},
): Promise<TicketPageOutcome> => {
  try {
    // The link came from a crawl or an admin, so the page, its robots.txt and
    // every hop must be on the public internet.
    await assertPublicHttpUrl(ticketUrl);
    const guard = { onRedirect: assertPublicHttpUrl };
    const deadline = createDeadline({
      perRequestTimeoutMs: REQUEST_TIMEOUT_MS,
      overallTimeoutMs: budgetMs(MIN_CRAWL_DELAY_MS),
    });
    const robots = await deadline.run('robots.txt', (_timeoutMs, budget) =>
      raceSignal(
        checkRobots(ticketUrl, CRAWLER_USER_AGENT, guard),
        budget?.signal,
      ),
    );
    if (robots.status === 'unreachable') {
      return unreachable(robots.reason, ticketUrl);
    }
    if (robots.status !== 'allowed') return { state: 'not_allowed' };
    // Read from the robots.txt cached a moment ago, so no second request.
    const delayMs = resolveCrawlDelayMs(
      MIN_CRAWL_DELAY_MS,
      await getCrawlDelayMs(ticketUrl, CRAWLER_USER_AGENT, guard),
      { url: ticketUrl },
    );
    if (delayMs === null) return { state: 'not_allowed' };
    deadline.extend(budgetMs(delayMs) - budgetMs(MIN_CRAWL_DELAY_MS));
    await deadline.wait(jitter(delayMs));

    return await deadline.run(
      'page',
      async (timeoutMs, budget): Promise<TicketPageOutcome> => {
        const { response, finalUrl } = await fetchFollowingRobots(ticketUrl, {
          headers: {
            Accept: 'text/html,application/xhtml+xml,application/xml',
          },
          crawlDelayMs: delayMs,
          maxRedirects: MAX_REDIRECTS,
          guard: async (url) => {
            await assertPublicHttpUrl(url);
            await mayAsk(url);
          },
          ...(timeoutMs !== undefined ? { timeoutMs } : {}),
          ...(budget !== undefined ? { budget } : {}),
        });
        const { status } = response;
        if (!response.ok) {
          await response.body?.cancel().catch(() => undefined);
          return isRefusal(status)
            ? { state: 'refused', httpStatus: status, url: finalUrl }
            : { state: 'failed', httpStatus: status };
        }
        const html = await readCapped(response);
        // A bot challenge can come as an empty "202 Accepted" (Etix does):
        // we never saw the page, so we can't say what is on it.
        if (html.trim() === '') return { state: 'failed', httpStatus: status };
        const price = readTicketPagePrice(html, eventDate);
        return price ? { state: 'price', ...price } : { state: 'no_price' };
      },
    );
  } catch (err) {
    if (err instanceof HeldError) return err.outcome;
    if (err instanceof RobotsDisallowedError) return { state: 'not_allowed' };
    if (err instanceof CrawlSkipError) {
      return err.reason === 'robots_crawl_delay'
        ? { state: 'not_allowed' }
        : unreachable(err.message, ticketUrl);
    }
    apiLogger.warn({ err, ticketUrl }, 'ticket page check failed');
    return { state: 'failed', httpStatus: null };
  }
};
