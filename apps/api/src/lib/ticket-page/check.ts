// "Check now" on a price check (admin addendum 12): the stored state of a
// show's last ticket page check, and starting a new one.

import { and, desc, eq, inArray, lt, ne, sql } from 'drizzle-orm';
import { db, events, ticketPageChecks, venues } from '@concert-crawl/db';
import type { TicketPageCheck } from '@concert-crawl/types';
import { denverDate } from '../../routes/admin/lib/needs-you/keys.js';
import { runBackgroundTask } from '../background-tasks.js';
import { apiLogger } from '../logger.js';
import {
  HeldError,
  isRefusal,
  readTicketPage,
  type TicketPageOutcome,
} from './read.js';

/**
 * How long a check may say Checking. Longer than the longest budget a check
 * can have (a 30 second Crawl-delay and every redirect), so only a check
 * whose process died outlives it.
 */
export const STALE_CHECK_MS = 5 * 60_000;

type CheckRow = typeof ticketPageChecks.$inferSelect;

const NOT_CHECKED: TicketPageCheck = {
  state: 'not_checked',
  checkedAt: null,
  priceMin: null,
  priceMax: null,
  priceLabel: null,
  fees: null,
  httpStatus: null,
};

const hostOf = (url: string | null): string | null => {
  if (url === null) return null;
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' || protocol === 'http:'
      ? hostname.replace(/^www\./, '')
      : null;
  } catch {
    return null;
  }
};

interface CheckTarget {
  eventId: string;
  ticketUrl: string | null;
  /** The venue's own site, and whether we may ask it for anything now. */
  venueWebsite: string | null;
  venueCrawlable: boolean;
}

/** A page on the venue's own site (or under it) that we may not ask now. */
const isStoppedVenueSite = (target: CheckTarget, host: string): boolean => {
  const site = hostOf(target.venueWebsite);
  return (
    !target.venueCrawlable &&
    site !== null &&
    (host === site || host.endsWith(`.${site}`))
  );
};

/** Today's 401, 403 or 429 from this seller, on any show, or null. */
const refusalToday = async (
  host: string,
  now: Date,
): Promise<CheckRow | null> => {
  const [refusal] = await db
    .select()
    .from(ticketPageChecks)
    .where(
      and(
        eq(ticketPageChecks.host, host),
        eq(ticketPageChecks.state, 'refused'),
      ),
    )
    .orderBy(desc(ticketPageChecks.finishedAt))
    .limit(1);
  return refusal?.finishedAt &&
    denverDate(refusal.finishedAt) === denverDate(now)
    ? refusal
    : null;
};

/**
 * The same two holds for the page and every redirect hop, asked right before
 * each request: another show's check may have been refused since this one
 * started, and a link can lead to a site it doesn't name.
 */
const mayAsk =
  (target: CheckTarget) =>
  async (url: string): Promise<void> => {
    const host = hostOf(url);
    if (host === null) return;
    if (isStoppedVenueSite(target, host)) {
      throw new HeldError({ state: 'failed', httpStatus: null });
    }
    const refusal = await refusalToday(host, new Date());
    if (refusal) {
      throw new HeldError({
        state: 'refused',
        httpStatus: isRefusal(refusal.httpStatus) ? refusal.httpStatus : 403,
        url,
      });
    }
  };

/**
 * The host to check, or null when there is nothing we may check: no usable
 * link, or a link on the venue's own site while its crawl is paused, blocked
 * or the venue is removed. "Check now" is not a way round any of those.
 */
const checkableHost = (target: CheckTarget): string | null => {
  const host = hostOf(target.ticketUrl);
  if (host === null) return null;
  return isStoppedVenueSite(target, host) ? null : host;
};

const wire = (
  row: CheckRow | undefined,
  ticketUrl: string | null,
  now: Date,
): TicketPageCheck => {
  if (!row || row.ticketUrl !== ticketUrl) return NOT_CHECKED;
  const checkedAt = (row.finishedAt ?? row.startedAt).toISOString();
  if (row.state === 'checking') {
    return now.getTime() - row.startedAt.getTime() < STALE_CHECK_MS
      ? { ...NOT_CHECKED, state: 'checking' }
      : { ...NOT_CHECKED, state: 'failed', checkedAt };
  }
  // A seller's no holds for the day it was given; then it can be asked again.
  if (
    (row.state === 'refused' || row.state === 'not_allowed') &&
    denverDate(row.finishedAt ?? row.startedAt) !== denverDate(now)
  ) {
    return NOT_CHECKED;
  }
  return {
    state: row.state,
    checkedAt,
    priceMin: row.priceMin,
    priceMax: row.priceMax,
    priceLabel: row.priceLabel,
    fees: row.fees,
    httpStatus: row.httpStatus,
  };
};

const targetsOf = async (
  eventIds: string[],
): Promise<(CheckTarget & { date: string })[]> => {
  const rows = await db
    .select({
      eventId: events.id,
      date: events.date,
      ticketUrl: events.ticketUrl,
      venueWebsite: venues.websiteUrl,
      active: venues.active,
      blockedAt: venues.blockedAt,
      crawlPausedAt: venues.crawlPausedAt,
      removedAt: venues.removedAt,
    })
    .from(events)
    .leftJoin(venues, eq(venues.id, events.venueId))
    .where(inArray(events.id, eventIds));
  return rows.map((row) => ({
    eventId: row.eventId,
    date: row.date,
    ticketUrl: row.ticketUrl,
    venueWebsite: row.venueWebsite,
    venueCrawlable:
      row.active === true &&
      row.blockedAt === null &&
      row.crawlPausedAt === null &&
      row.removedAt === null,
  }));
};

/** Each show's last check; null for a show whose page we may not check. */
export const ticketPageChecksFor = async (
  eventIds: string[],
  now = new Date(),
): Promise<Map<string, TicketPageCheck | null>> => {
  const unique = [...new Set(eventIds)];
  if (unique.length === 0) return new Map();
  const [targets, rows] = await Promise.all([
    targetsOf(unique),
    db
      .select()
      .from(ticketPageChecks)
      .where(inArray(ticketPageChecks.eventId, unique)),
  ]);
  const byEvent = new Map(rows.map((row) => [row.eventId, row]));
  return new Map(
    targets.map((target) => [
      target.eventId,
      checkableHost(target) === null
        ? null
        : wire(byEvent.get(target.eventId), target.ticketUrl, now),
    ]),
  );
};

const stored = (outcome: TicketPageOutcome) => ({
  state: outcome.state,
  priceMin: outcome.state === 'price' ? outcome.min.toFixed(2) : null,
  priceMax:
    outcome.state === 'price' && outcome.max !== null
      ? outcome.max.toFixed(2)
      : null,
  priceLabel: outcome.state === 'price' ? outcome.label : null,
  fees: outcome.state === 'price' ? outcome.fees : null,
  httpStatus:
    outcome.state === 'refused' || outcome.state === 'failed'
      ? outcome.httpStatus
      : null,
});

export type StartedCheck =
  | { ok: true; check: TicketPageCheck; started: boolean }
  | { ok: false; reason: 'not_found' | 'not_checkable' };

/**
 * Starts a check of the show's ticket page and answers at once; the page is
 * read after the response. Nothing is requested when a check is already
 * running, or when the seller turned us away (on any show) or refused this
 * page today: the answer is then the one already held.
 */
export const startTicketPageCheck = async (
  eventId: string,
): Promise<StartedCheck> => {
  const [target] = await targetsOf([eventId]);
  if (!target) return { ok: false, reason: 'not_found' };
  const host = checkableHost(target);
  const { ticketUrl, date } = target;
  if (host === null || ticketUrl === null) {
    return { ok: false, reason: 'not_checkable' };
  }

  const now = new Date();
  const [existing] = await db
    .select()
    .from(ticketPageChecks)
    .where(eq(ticketPageChecks.eventId, eventId));
  const current = wire(existing, ticketUrl, now);
  if (
    current.state === 'checking' ||
    current.state === 'refused' ||
    current.state === 'not_allowed'
  ) {
    return { ok: true, check: current, started: false };
  }

  // Another show's page on this seller was refused today: same seller, same
  // answer, without asking again.
  const held = await refusalToday(host, now);

  const next = {
    ticketUrl,
    host,
    state: held ? ('refused' as const) : ('checking' as const),
    priceMin: null,
    priceMax: null,
    priceLabel: null,
    fees: null,
    httpStatus: held?.httpStatus ?? null,
    startedAt: now,
    // The seller's own answer, so the hold ends the day after it, not later.
    finishedAt: held?.finishedAt ?? null,
  };
  const [claimed] = await db
    .insert(ticketPageChecks)
    .values({ eventId, ...next })
    .onConflictDoUpdate({
      target: ticketPageChecks.eventId,
      set: next,
      // Two admins pressing together start one check, not two.
      setWhere: sql`${ne(ticketPageChecks.state, 'checking')}
        OR ${ne(ticketPageChecks.ticketUrl, ticketUrl)}
        OR ${lt(ticketPageChecks.startedAt, new Date(now.getTime() - STALE_CHECK_MS))}`,
    })
    .returning();
  if (!claimed) {
    return {
      ok: true,
      check: { ...NOT_CHECKED, state: 'checking' },
      started: false,
    };
  }
  if (held) {
    return { ok: true, check: wire(claimed, ticketUrl, now), started: false };
  }

  runBackgroundTask(async () => {
    const outcome = await readTicketPage(ticketUrl, date, mayAsk(target));
    apiLogger.info(
      { eventId, host, state: outcome.state },
      'ticket page checked',
    );
    // Only this check's own row: a newer check, or a newer link, wins.
    await db
      .update(ticketPageChecks)
      .set({
        ...stored(outcome),
        // The site that refused, which a redirect can make another one.
        ...(outcome.state === 'refused'
          ? { host: hostOf(outcome.url) ?? host }
          : {}),
        finishedAt: new Date(),
      })
      .where(
        and(
          eq(ticketPageChecks.eventId, eventId),
          eq(ticketPageChecks.state, 'checking'),
          eq(ticketPageChecks.startedAt, now),
        ),
      );
  });
  return { ok: true, check: wire(claimed, ticketUrl, now), started: true };
};
