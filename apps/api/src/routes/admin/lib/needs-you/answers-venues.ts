// Needs you answers: failing and blocked venues, venue notices and drafts. See answer-kit.ts for the handler shape.

import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db, venues } from '@concert-crawl/db';
import type { NeedsYouKind } from '@concert-crawl/types';
import { queueVenueCrawl } from '../crawl-trigger.js';
import {
  pauseBodySchema,
  pauseVenueCrawl,
  resolvePauseDetails,
} from '../venue-crawl-pause.js';
import { VENUE_REMOVED_CODE, VENUE_REMOVED_ERROR } from '../venue-hide.js';
import { define, fail, noParams } from './answer-kit.js';
import { LOOK_AT_EACH_SLUG } from './keys.js';

export const reCrawl = (
  slug: 're_crawl_now' | 're_crawl_once',
  ...kinds: NeedsYouKind[]
) =>
  define({
    slug,
    kinds,
    schema: noParams,
    run: async (item, _params, actorId) => {
      if (item.venueId === null) return fail(422, 'This item has no venue');
      const queued = await queueVenueCrawl(
        item.venueId,
        actorId,
        // A low read of an unchanged page would only be skipped as unchanged.
        // `force` never overrides robots.txt or a pause.
        item.kind === 'venue-quiet',
      );
      switch (queued.ok) {
        case 'queued':
          return {
            ok: true,
            params: {},
            before: null,
            result: { triggerId: queued.triggerId },
          };
        case 'not_found':
          return fail(404, 'Venue not found');
        case 'removed':
          return fail(409, VENUE_REMOVED_ERROR, VENUE_REMOVED_CODE);
        case 'not_crawlable':
          return fail(422, 'Venue must be active and verified to crawl');
        case 'paused':
          return fail(409, 'Crawling is paused for this venue');
        case 'robots_disallowed':
          return fail(409, 'robots.txt disallows crawling this venue');
        case 'failed':
          return fail(500, 'Failed to create crawl trigger');
      }
    },
  });

// Splits a venue notice into its show cards. Nothing is written but the
// answer's own audit row, which is what the queue reads to keep it split
// (`splitNoticeKeys`); undoing the answer groups the shows again.
export const lookAtEach = define({
  slug: LOOK_AT_EACH_SLUG,
  kinds: ['venue-notice'],
  schema: noParams,
  run: async () => ({ ok: true, params: {}, before: { split: false } }),
  undo: {
    schema: z.object({ split: z.literal(false) }),
    run: async (before) => ({ ok: true, restored: before }),
  },
});

export const pauseAnswer = (
  slug: 'keep_paused' | 'pause_crawling',
  kind: NeedsYouKind,
) =>
  define({
    slug,
    kinds: [kind],
    schema: pauseBodySchema,
    run: async (item, params, actorId) => {
      if (item.venueId === null) return fail(422, 'This item has no venue');
      const resolved = resolvePauseDetails(params, new Date());
      if (!resolved.ok) return fail(422, resolved.error);
      const paused = await pauseVenueCrawl(
        item.venueId,
        resolved.details,
        actorId,
      );
      if (!paused) return fail(404, 'Venue not found');
      return {
        ok: true,
        params: { ...resolved.details },
        before: null,
        result: { alreadyPaused: paused.existing.crawlPausedAt !== null },
      };
    },
  });

// The venue answered. The draft stays a draft: the admin goes on from where
// they left off, so this only ends the wait and the 14-day reminder.
export const theySaidYes = define({
  slug: 'they_said_yes',
  kinds: ['venue-no-reply'],
  schema: noParams,
  run: async (item) => {
    if (item.venueId === null) return fail(422, 'This item has no venue');
    const [venue] = await db
      .update(venues)
      .set({ permissionAskedAt: null })
      .where(
        and(
          eq(venues.id, item.venueId),
          isNull(venues.removedAt),
          isNotNull(venues.permissionAskedAt),
        ),
      )
      .returning({ id: venues.id });
    if (!venue) return fail(409, 'This venue is not waiting on an answer');
    return { ok: true, params: {}, before: null };
  },
});

// Ask again: the note goes out once more, so the 14 days start over.
export const askAgain = define({
  slug: 'ask_again',
  kinds: ['venue-no-reply'],
  schema: noParams,
  run: async (item) => {
    if (item.venueId === null) return fail(422, 'This item has no venue');
    const [venue] = await db
      .update(venues)
      .set({ permissionAskedAt: new Date() })
      .where(
        and(
          eq(venues.id, item.venueId),
          isNull(venues.removedAt),
          isNotNull(venues.permissionAskedAt),
        ),
      )
      .returning({ id: venues.id });
    if (!venue) return fail(409, 'This venue is not waiting on an answer');
    return { ok: true, params: {}, before: null };
  },
});
