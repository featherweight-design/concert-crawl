import type { TestCrawlResult } from '@concert-crawl/types';
import { z } from 'zod';
import { ApiError } from '@/lib/api';
import {
  isFeedSeller,
  type FeedSeller,
} from '@/components/admin/venues/source/source-rules';

/**
 * The refusals `POST /v1/admin/crawl/:id` sends a draft's test crawl
 * (`{ test: true }`): the venue has already gone live (`not_draft`), a test is
 * already queued (`test_pending`), or robots.txt disallows the page. Any
 * other failure, a 400 included, is not a refusal and throws.
 */
const CODED_REFUSALS = [
  'not_draft',
  'test_pending',
  'robots_disallowed',
] as const;
export type TestRefusal = (typeof CODED_REFUSALS)[number];

export type TestOutcome =
  { ok: true; triggerId: string } | { ok: false; code: TestRefusal };

const isCodedRefusal = (code: unknown): code is TestRefusal =>
  CODED_REFUSALS.some((known) => known === code);

/** A test crawl's refusal, or null for any other failure. */
export const testRefusalOf = (err: unknown): TestRefusal | null => {
  if (!(err instanceof ApiError)) return null;
  if (err.status === 409 && isCodedRefusal(err.code)) return err.code;
  return null;
};

const pendingBody = z.object({ triggerId: z.string().min(1) });

/**
 * The test already queued, when a `test_pending` refusal names it. The page was
 * left mid-test and reopened: it reads that trigger instead of showing a
 * refusal. An API that predates the field sends none, and the refusal stands.
 */
export const pendingTriggerOf = (err: unknown): string | null => {
  if (!(err instanceof ApiError) || err.code !== 'test_pending') return null;
  const parsed = pendingBody.safeParse(err.body);
  return parsed.success ? parsed.data.triggerId : null;
};

/** What Source's test card is showing. */
export type TestState =
  | { kind: 'idle' }
  | { kind: 'running' }
  | { kind: 'found'; result: TestCrawlResult }
  | { kind: 'none'; durationMs?: number }
  | { kind: 'failed' }
  | { kind: 'timedOut' }
  | { kind: 'robots' }
  | { kind: 'refused'; code: Exclude<TestRefusal, 'robots_disallowed'> };

/** A settled trigger's card: its `testResult`, read for the state to draw. */
export const testStateOf = (
  result: TestCrawlResult | null | undefined,
): TestState => {
  if (!result) return { kind: 'failed' };
  if (result.status === 'found') return { kind: 'found', result };
  if (result.status === 'none') {
    return result.durationMs === undefined
      ? { kind: 'none' }
      : { kind: 'none', durationMs: result.durationMs };
  }
  return { kind: 'failed' };
};

/** Samples shown on the card; the rest are counted. */
export const SAMPLE_LIMIT = 3;

/** The seller a feed test's `platform:<seller>` strategy names, else null. */
export const feedSellerOfStrategy = (
  strategy: string | null,
): FeedSeller | null => {
  const name = strategy?.startsWith('platform:') ? strategy.slice(9) : null;
  return isFeedSeller(name) ? name : null;
};
