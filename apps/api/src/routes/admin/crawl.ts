import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { validationHook } from '../../lib/validator.js';
import { z } from 'zod';
import { and, eq, desc, asc, inArray, isNull } from 'drizzle-orm';
import {
  db,
  venues,
  crawlRuns,
  crawlRunPages,
  crawlTriggers,
  notifications,
} from '@concert-crawl/db';
import type { ActiveCrawlAlert } from '@concert-crawl/types';
import { createLogger } from '@concert-crawl/logger';
import { getAuthUser } from '../../middleware/auth.js';
import { dispatchCrawlerInBackground } from '../../lib/crawler-dispatch.js';
import type { AdminVariables } from './index.js';
import { idSchema } from '../../lib/id-schema.js';
import {
  queueVenueCrawl,
  queueVenueTest,
  queueVenueTrial,
} from './lib/crawl-trigger.js';
import { venueRemovedBody } from './lib/venue-hide.js';
import { crawlAllSkipReason } from './lib/crawl-all.js';
import { readTriggerProgress } from './lib/crawl-trigger-progress.js';
import { lowReadingsOf, readingOf } from './lib/low-runs.js';

const logger = createLogger('admin:crawl');

const venueIdSchema = z.object({
  venueId: z.guid('venueId must be a UUID'),
});
const crawlRunIdSchema = z.object({ id: z.guid('id must be a UUID') });
const triggerIdSchema = z.object({ id: z.guid('id must be a UUID') });

// Optional trigger body. Both crawl-trigger endpoints historically take no
// body (the admin UI posts nothing), so we tolerate an empty/absent body and
// default force to false. When force=true the crawler bypasses both hash-skip
// short-circuits and re-extracts + re-upserts every event — used to reprocess
// legacy rows whose listings are unchanged (e.g. backfilling supportingArtists).
// `trial` (one venue only) queues a test re-crawl of a crawl-paused venue
// (lib/crawl-trigger.ts queueVenueTrial); Crawl all never reads it. `test`
// (one venue only) queues a draft venue's test crawl, which keeps nothing it
// finds (queueVenueTest).
//
// The body must be an object; each field is then validated on its own by
// `flagSchema`, so one bad field never resets the other.
const triggerBodySchema = z.object({
  force: z.unknown().optional(),
  trial: z.unknown().optional(),
  test: z.unknown().optional(),
});
const flagSchema = z.boolean().optional().default(false);

interface TriggerBody {
  force: boolean;
  trial: boolean;
  test: boolean;
}

const DEFAULT_TRIGGER_BODY: TriggerBody = {
  force: false,
  trial: false,
  test: false,
};

/** One body flag: a boolean or absent, else a warning and false. */
const readFlag = (name: keyof TriggerBody, value: unknown): boolean => {
  const result = flagSchema.safeParse(value);
  if (result.success) return result.data;
  logger.warn(
    { field: name, issues: result.error.issues },
    `crawl trigger: ${name} failed schema validation — defaulting ${name}=false`,
  );
  return false;
};

// Parse the request body without requiring one. The admin UI (and the Next.js
// proxy routes) POST no body — often with a `Content-Type: application/json`
// header but an empty payload — so an empty body silently resolves to
// force=false, trial=false. A *non-empty* body that is present but wrong is a
// caller/proxy bug worth surfacing: we warn (house rule: every catch logs) and
// default rather than 400-ing the trigger. Unparseable JSON or a non-object
// defaults both fields; a field of the wrong type (e.g. `{"force":"true"}`)
// defaults only that field. Anything but a literal `true` is never a trial.
async function parseTriggerBody(ctx: {
  req: { text: () => Promise<string> };
}): Promise<TriggerBody> {
  const body = (await ctx.req.text()).trim();
  if (body === '') return DEFAULT_TRIGGER_BODY;
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch (err: unknown) {
    logger.warn(
      { err },
      'crawl trigger: malformed JSON body — defaulting force=false, trial=false',
    );
    return DEFAULT_TRIGGER_BODY;
  }
  const result = triggerBodySchema.safeParse(raw);
  if (!result.success) {
    logger.warn(
      { issues: result.error.issues },
      'crawl trigger: body is not an object — defaulting force=false, trial=false',
    );
    return DEFAULT_TRIGGER_BODY;
  }
  return {
    force: readFlag('force', result.data.force),
    trial: readFlag('trial', result.data.trial),
    test: readFlag('test', result.data.test),
  };
}

// Subset of notification.metadata shape this route cares about (#804).
// Validated via Zod so a malformed metadata field doesn't poison the badge
// query — invalid rows just fall through to "no alert" instead of throwing.
// `severity` is only written for 'crawl.event_count_dropped' notifications;
// older rows predating that field parse as undefined, a row that
// explicitly sets `severity: null` parses as null, and a row that carries
// an UNKNOWN severity value (e.g. a future writer adding a new variant
// before the API code is updated) collapses to undefined via `.catch()`
// rather than dropping the whole notification. All three cases reach the
// consumer below as "no severity", so the UI falls back to a neutral
// "Event drop" label and the badge still surfaces.
//
// `kind` is the equivalent discriminator for 'crawl.event_ceiling_suspected'
// (#1185) and gets the same tolerant treatment for the same reasons.
//
// `coverage` is the equivalent discriminator for 'crawl.url_coverage_gap' and
// gets its own key rather than reusing `severity`, which is already bound to
// the went-dark enum above — a shared key would fail the enum on every
// coverage row and collapse the discriminator to undefined.
const alertMetadataSchema = z.object({
  crawlRunId: idSchema.optional(),
  severity: z.enum(['went_dark', 'dropped_sharply']).nullish().catch(undefined),
  kind: z.enum(['horizon_shrank', 'pinned_count']).nullish().catch(undefined),
  coverage: z.enum(['no_coverage', 'partial_gap']).nullish().catch(undefined),
});

// Cap the unread-notification scan. The list endpoint defaults to 10 runs
// per page; surfacing alerts for those rows never needs more than a few
// hundred unread notifications. Without this cap a growing unread inbox
// would slow down every admin Crawl History page view.
//
// When hasAlert=true the scan is also the WHERE clause for the
// crawl_runs query, so a too-small cap can drop older alerts off the
// end of the scan and make the "Show alerts only" filter look stale.
// We bump the cap in that mode — the cost is amortized because we'd be
// reading the rows anyway to satisfy the filter.
const ACTIVE_ALERT_SCAN_LIMIT_DEFAULT = 500;
const ACTIVE_ALERT_SCAN_LIMIT_FILTERED = 5000;

function parseAlertMetadata(
  raw: string | null,
): z.infer<typeof alertMetadataSchema> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = alertMetadataSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export const crawlAdminRouter = new Hono<AdminVariables>();

// POST /v1/admin/crawl — queue crawl triggers for every venue Crawl all takes
// (lib/crawl-all.ts: active, verified, not blocked, not paused). The estimate
// route counts by the same rule, so the confirm's numbers are these.
crawlAdminRouter.post('/', async (ctx) => {
  const candidates = await db
    .select({
      id: venues.id,
      active: venues.active,
      verified: venues.verified,
      blockedAt: venues.blockedAt,
      crawlPausedAt: venues.crawlPausedAt,
    })
    .from(venues)
    // Removal also hides and pauses, but a removed venue is never crawled
    // whatever those columns say.
    .where(isNull(venues.removedAt));
  const activeVenues = candidates.filter(
    (venue) => crawlAllSkipReason(venue) === null,
  );

  if (activeVenues.length === 0) {
    return ctx.json({ success: true, data: { triggerIds: [], count: 0 } }, 202);
  }

  const { force } = await parseTriggerBody(ctx);
  const actor = getAuthUser(ctx).userId;
  const inserted = await db.transaction(async (tx) => {
    // The read above takes no lock, so a removal can commit after it. This
    // share lock waits out one in flight and re-checks removed_at, holding
    // the rows until their triggers are written.
    const unremoved = await tx
      .select({ id: venues.id })
      .from(venues)
      .where(
        and(
          inArray(
            venues.id,
            activeVenues.map((venue) => venue.id),
          ),
          isNull(venues.removedAt),
        ),
      )
      .for('share');
    if (unremoved.length === 0) return [];
    return tx
      .insert(crawlTriggers)
      .values(
        unremoved.map((venue) => ({
          venueId: venue.id,
          triggeredBy: actor,
          force,
        })),
      )
      .returning({ id: crawlTriggers.id, venueId: crawlTriggers.venueId });
  });

  if (inserted.length === 0) {
    return ctx.json({ success: true, data: { triggerIds: [], count: 0 } }, 202);
  }

  ctx.set('auditAction', 'crawl.trigger_all');
  ctx.set('auditActorId', actor);

  // One dispatch: its run drains the rows one by one (up to the triggers
  // workflow's cap and time budget). Runs after the response; a failed
  // dispatch is reported with the trigger ids and leaves the rows pending for
  // a later run: the next daily crawl on production (if it runs), or the next
  // triggers dispatch.
  dispatchCrawlerInBackground({
    triggerIds: inserted.map((row) => row.id),
  });

  return ctx.json(
    {
      success: true,
      data: {
        triggerIds: inserted.map((row) => row.id),
        count: inserted.length,
      },
    },
    202,
  );
});

// POST /v1/admin/crawl/:venueId — queue a crawl trigger and wake the crawler
crawlAdminRouter.post(
  '/:venueId',
  zValidator('param', venueIdSchema, validationHook),
  async (ctx) => {
    const { venueId } = ctx.req.valid('param');

    const { force, trial, test } = await parseTriggerBody(ctx);
    const actor = getAuthUser(ctx).userId;
    // A test or a trial ignores `force`: neither is a backfill. A test wins
    // over a trial, since a draft is never paused.
    const queued = test
      ? await queueVenueTest(venueId, actor)
      : trial
        ? await queueVenueTrial(venueId, actor)
        : await queueVenueCrawl(venueId, actor, force);

    if (queued.ok === 'not_found') {
      return ctx.json({ success: false, error: 'Venue not found' }, 404);
    }
    if (queued.ok === 'removed') {
      return ctx.json(venueRemovedBody, 409);
    }
    if (queued.ok === 'not_crawlable') {
      return ctx.json(
        { success: false, error: 'Venue must be active and verified to crawl' },
        400,
      );
    }
    if (queued.ok === 'paused') {
      return ctx.json(
        { success: false, error: 'Crawling is paused for this venue' },
        409,
      );
    }
    if (queued.ok === 'not_paused') {
      return ctx.json(
        {
          success: false,
          error: 'A test re-crawl is only for a venue whose crawl is paused',
          code: 'not_paused',
        },
        409,
      );
    }
    if (queued.ok === 'not_draft') {
      return ctx.json(
        {
          success: false,
          error: 'A test crawl is only for a venue that has never gone live',
          code: 'not_draft',
        },
        409,
      );
    }
    if (queued.ok === 'test_pending') {
      return ctx.json(
        {
          success: false,
          error: 'A test crawl of this venue is already queued',
          code: 'test_pending',
          // The queued test, so a page that lost its handle can pick it up.
          triggerId: queued.triggerId,
        },
        409,
      );
    }
    if (queued.ok === 'blocked') {
      return ctx.json(
        {
          success: false,
          error:
            'This venue is blocked. Clear the block before a test re-crawl.',
          code: 'blocked',
        },
        409,
      );
    }
    if (queued.ok === 'trial_pending') {
      return ctx.json(
        {
          success: false,
          error: 'A test re-crawl of this venue is already queued',
          code: 'trial_pending',
        },
        409,
      );
    }
    if (queued.ok === 'robots_disallowed') {
      return ctx.json(
        {
          success: false,
          error:
            'robots.txt disallows crawling this venue. We never override it.',
          code: 'robots_disallowed',
        },
        409,
      );
    }
    if (queued.ok === 'failed') {
      return ctx.json(
        { success: false, error: 'Failed to create crawl trigger' },
        500,
      );
    }

    ctx.set(
      'auditAction',
      test
        ? 'crawl.trigger_test'
        : trial
          ? 'crawl.trigger_trial'
          : 'crawl.trigger',
    );
    ctx.set('auditTargetId', venueId);
    ctx.set('auditActorId', actor);

    return ctx.json(
      { success: true, data: { triggerId: queued.triggerId } },
      202,
    );
  },
);

// GET /v1/admin/crawl/triggers/:id — poll a single trigger by ID. The whole
// row (page progress and `startedAt` included) plus `progress`
// (lib/crawl-trigger-progress.ts): queue place, the venue's typical crawl
// time and the wait to start, for the re-crawl states.
crawlAdminRouter.get(
  '/triggers/:id',
  zValidator('param', triggerIdSchema, validationHook),
  async (ctx) => {
    const { id } = ctx.req.valid('param');
    const [trigger] = await db
      .select()
      .from(crawlTriggers)
      .where(eq(crawlTriggers.id, id));
    if (!trigger) {
      return ctx.json({ success: false, error: 'Trigger not found' }, 404);
    }
    const progress = await readTriggerProgress(trigger);
    return ctx.json({ success: true, data: { ...trigger, progress } });
  },
);

// GET /v1/admin/crawl/runs/:id — poll a single crawl run by ID
crawlAdminRouter.get(
  '/runs/:id',
  zValidator('param', crawlRunIdSchema, validationHook),
  async (ctx) => {
    const { id } = ctx.req.valid('param');

    const [crawlRun] = await db
      .select()
      .from(crawlRuns)
      .where(eq(crawlRuns.id, id));

    if (!crawlRun) {
      return ctx.json({ success: false, error: 'Crawl run not found' }, 404);
    }

    const readings = await lowReadingsOf([crawlRun]);
    return ctx.json({
      success: true,
      data: { ...crawlRun, ...readingOf(readings, crawlRun.id) },
    });
  },
);

// GET /v1/admin/crawl/runs/:id/pages — the pages a run fetched, oldest first.
// Metadata only (URL, status, mode, size, content hash, and whether a body is
// kept); never a body. `bodyExpiresAt` is set only on a page whose body was
// stored: the body is there while it is in the future, swept once it has
// passed. `bodyTruncated` marks a body over the size cap that was not kept.
// GET /v1/admin/crawl/pages/:id/body (crawl-pages.ts) serves the body.
const pagesQuerySchema = z.object({
  // A run stores up to 50 pages plus every failed request, so the default
  // reads them all.
  limit: z.coerce.number().int().min(1).max(200).default(200),
});

crawlAdminRouter.get(
  '/runs/:id/pages',
  zValidator('param', crawlRunIdSchema, validationHook),
  zValidator('query', pagesQuerySchema, validationHook),
  async (ctx) => {
    const { id } = ctx.req.valid('param');
    const { limit } = ctx.req.valid('query');

    const [crawlRun] = await db
      .select({ id: crawlRuns.id })
      .from(crawlRuns)
      .where(eq(crawlRuns.id, id));
    if (!crawlRun) {
      return ctx.json({ success: false, error: 'Crawl run not found' }, 404);
    }

    // Named columns, so a later column (a body pointer, say) can never reach
    // an endpoint that promises metadata only. `id` breaks ties between rows
    // flushed in one batch with the same timestamp.
    const pages = await db
      .select({
        id: crawlRunPages.id,
        crawlRunId: crawlRunPages.crawlRunId,
        url: crawlRunPages.url,
        finalUrl: crawlRunPages.finalUrl,
        httpStatus: crawlRunPages.httpStatus,
        fetchMode: crawlRunPages.fetchMode,
        bytes: crawlRunPages.bytes,
        contentHash: crawlRunPages.contentHash,
        fetchedAt: crawlRunPages.fetchedAt,
        bodyExpiresAt: crawlRunPages.bodyExpiresAt,
        bodyTruncated: crawlRunPages.bodyTruncated,
      })
      .from(crawlRunPages)
      .where(eq(crawlRunPages.crawlRunId, id))
      .orderBy(asc(crawlRunPages.fetchedAt), asc(crawlRunPages.id))
      .limit(limit);

    return ctx.json({ success: true, data: pages });
  },
);

// GET /v1/admin/crawl/runs?venueId=:id&limit=10&hasAlert=true — list crawl
// runs (optionally filtered by venue and/or to only those with an active
// admin_alert pointing at them). hasAlert is the surface that satisfies
// #804's "find suspicious runs quickly" workflow without forcing operators
// to scan the full list.
const listQuerySchema = z.object({
  venueId: idSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  hasAlert: z
    .union([z.literal('true'), z.literal('false')])
    .optional()
    .transform((value) => value === 'true'),
});

crawlAdminRouter.get(
  '/runs',
  zValidator('query', listQuerySchema, validationHook),
  async (ctx) => {
    const { venueId, limit, hasAlert } = ctx.req.valid('query');

    // Scan unread admin_alert notifications first. When hasAlert=true
    // the alert set determines which crawl_runs to return; when
    // hasAlert=false (the default — the Zod transform coerces missing
    // params to false) the list rows still need the badge annotation,
    // so we fetch alerts unconditionally. Scope is the categories a crawl
    // row surfaces (`crawl.event_count_dropped` for went-dark / sharp-drop,
    // `crawl.failed` for the consecutive-failure path and the first 403/429
    // or timeout-block,
    // `crawl.event_ceiling_suspected` for a capped catalogue) and only
    // unread rows — once an operator clears the notification, the badge
    // clears too.
    const rawAlerts = await db
      .select({
        id: notifications.id,
        category: notifications.category,
        metadata: notifications.metadata,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .where(
        and(
          eq(notifications.type, 'admin_alert'),
          inArray(notifications.category, [
            'crawl.event_count_dropped',
            'crawl.failed',
            'crawl.event_ceiling_suspected',
            'crawl.url_coverage_gap',
          ]),
          isNull(notifications.readAt),
        ),
      )
      // Newest-first + bounded scan. Without explicit ordering the
      // "first match wins" tie-break below would be non-deterministic;
      // newest-first is also the intuitive choice (most recent alert
      // is the operator's likely concern).
      .orderBy(desc(notifications.createdAt))
      .limit(
        hasAlert
          ? ACTIVE_ALERT_SCAN_LIMIT_FILTERED
          : ACTIVE_ALERT_SCAN_LIMIT_DEFAULT,
      );
    // Defensive guard: anything other than a row array (unexpected DB
    // driver state, a test mock that didn't override this path) collapses
    // to "no alerts" rather than throwing and 500-ing the whole list.
    const candidateAlerts = Array.isArray(rawAlerts) ? rawAlerts : [];

    // Pre-build the runId → ActiveCrawlAlert map. We do this before fetching
    // crawl_runs because when hasAlert=true we use this map to scope the
    // crawl_runs query — otherwise `hasAlert=true&limit=10` could return an
    // empty list even when older runs have unread alerts, because they fell
    // outside the first 10 rows by createdAt.
    const alertsByRunId = new Map<string, ActiveCrawlAlert>();
    for (const alert of candidateAlerts) {
      const meta = parseAlertMetadata(alert.metadata);
      if (!meta?.crawlRunId) continue;
      const category = alert.category as ActiveCrawlAlert['category'];
      // First match wins; multiple unread alerts on the same row would be
      // unusual and the operator's clearing one is enough to retest.
      if (!alertsByRunId.has(meta.crawlRunId)) {
        alertsByRunId.set(meta.crawlRunId, {
          notificationId: alert.id,
          category,
          // severity is only meaningful for 'crawl.event_count_dropped';
          // for 'crawl.failed' (and older event-count rows that predate
          // the field) it's null so the UI falls back to a neutral label.
          severity:
            category === 'crawl.event_count_dropped' && meta.severity
              ? meta.severity
              : null,
          ceilingKind:
            category === 'crawl.event_ceiling_suspected' && meta.kind
              ? meta.kind
              : null,
          coverageSeverity:
            category === 'crawl.url_coverage_gap' && meta.coverage
              ? meta.coverage
              : null,
        });
      }
    }

    // When hasAlert=true, restrict the crawl_runs query to ids we know
    // have an unread alert. This makes the "Show alerts only" filter look
    // back beyond the natural top-N window — a venue alerted three days
    // ago is still surfaced even if many newer runs have happened since.
    const alertedRunIds = Array.from(alertsByRunId.keys());
    const whereClauses = [
      venueId !== undefined ? eq(crawlRuns.venueId, venueId) : undefined,
      hasAlert ? inArray(crawlRuns.id, alertedRunIds) : undefined,
    ].filter((clause): clause is NonNullable<typeof clause> => Boolean(clause));

    // hasAlert=true with no matching ids → short-circuit; the inArray with
    // an empty array would be invalid SQL on some drivers and we already
    // know the answer is "no rows".
    if (hasAlert && alertedRunIds.length === 0) {
      return ctx.json({ success: true, data: [] });
    }

    const dbRuns = await db
      .select({
        id: crawlRuns.id,
        venueId: crawlRuns.venueId,
        venueName: venues.name,
        status: crawlRuns.status,
        reason: crawlRuns.reason,
        httpStatusCode: crawlRuns.httpStatusCode,
        robotsTxtBlocked: crawlRuns.robotsTxtBlocked,
        extractionStrategyUsed: crawlRuns.extractionStrategyUsed,
        eventsFound: crawlRuns.eventsFound,
        eventsInserted: crawlRuns.eventsInserted,
        eventsUpdated: crawlRuns.eventsUpdated,
        errorMessage: crawlRuns.errorMessage,
        durationMs: crawlRuns.durationMs,
        llmCostUsd: crawlRuns.llmCostUsd,
        // The list is a log, so a test re-crawl's run is in it, marked.
        trial: crawlRuns.trial,
        createdAt: crawlRuns.createdAt,
      })
      .from(crawlRuns)
      .leftJoin(venues, eq(crawlRuns.venueId, venues.id))
      .where(whereClauses.length > 0 ? and(...whereClauses) : undefined)
      .orderBy(desc(crawlRuns.createdAt))
      .limit(limit);

    const readings = await lowReadingsOf(dbRuns);
    const data = dbRuns.map((run) => ({
      ...run,
      ...readingOf(readings, run.id),
      activeAlert: alertsByRunId.get(run.id) ?? null,
    }));

    return ctx.json({ success: true, data });
  },
);

// GET /v1/admin/crawl/status — all venues with their most recent crawl run
crawlAdminRouter.get('/status', async (ctx) => {
  const venueList = await db
    .select({
      id: venues.id,
      name: venues.name,
      websiteUrl: venues.websiteUrl,
      active: venues.active,
      // Null is a draft (admin 3c), so its status chip says so.
      wentLiveAt: venues.wentLiveAt,
      verified: venues.verified,
      consecutiveFailures: venues.consecutiveFailures,
      blockedAt: venues.blockedAt,
      lastCrawledAt: venues.lastCrawledAt,
      // #1074 — Dashboard falls back to the configured strategy when a
      // venue hasn't produced a `lastRun.extractionStrategyUsed` yet
      // (never-crawled or crawl-failed venues), so surface it here.
      extractionStrategy: venues.extractionStrategy,
    })
    .from(venues)
    .orderBy(asc(venues.name));

  const venueIds = venueList.map((venue) => venue.id);

  const latestRuns =
    venueIds.length > 0
      ? await db
          .selectDistinctOn([crawlRuns.venueId], {
            id: crawlRuns.id,
            venueId: crawlRuns.venueId,
            status: crawlRuns.status,
            reason: crawlRuns.reason,
            httpStatusCode: crawlRuns.httpStatusCode,
            createdAt: crawlRuns.createdAt,
            eventsFound: crawlRuns.eventsFound,
            eventsInserted: crawlRuns.eventsInserted,
            eventsUpdated: crawlRuns.eventsUpdated,
            errorMessage: crawlRuns.errorMessage,
            extractionStrategyUsed: crawlRuns.extractionStrategyUsed,
            durationMs: crawlRuns.durationMs,
            llmCostUsd: crawlRuns.llmCostUsd,
          })
          .from(crawlRuns)
          // A venue's health is its own crawls: a test re-crawl of a paused
          // venue never stands in for its last run.
          .where(
            and(
              inArray(crawlRuns.venueId, venueIds),
              eq(crawlRuns.trial, false),
            ),
          )
          .orderBy(crawlRuns.venueId, desc(crawlRuns.createdAt))
      : [];

  const runsByVenueId = new Map(latestRuns.map((run) => [run.venueId, run]));

  // A blocked venue is skipped every night, so its newest run is not the one
  // that blocked it. Health's Blocked line reads the code of the newest
  // `blocked_http` run (admin addendum 7, item 1).
  const blockedIds = venueList
    .filter((venue) => venue.blockedAt !== null)
    .map((venue) => venue.id);
  const blockRuns =
    blockedIds.length > 0
      ? await db
          .selectDistinctOn([crawlRuns.venueId], {
            venueId: crawlRuns.venueId,
            httpStatusCode: crawlRuns.httpStatusCode,
          })
          .from(crawlRuns)
          .where(
            and(
              inArray(crawlRuns.venueId, blockedIds),
              eq(crawlRuns.reason, 'blocked_http'),
              eq(crawlRuns.trial, false),
            ),
          )
          .orderBy(crawlRuns.venueId, desc(crawlRuns.createdAt))
      : [];
  const blockCodeByVenueId = new Map(
    blockRuns.map((run) => [run.venueId, run.httpStatusCode]),
  );

  const data = venueList.map((venue) => {
    const lastRun = runsByVenueId.get(venue.id) ?? null;
    return {
      ...venue,
      lastRun,
      blockStatusCode: blockCodeByVenueId.get(venue.id) ?? null,
    };
  });

  return ctx.json({ success: true, data });
});
