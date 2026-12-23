// /v1/email/unsubscribe: per-family email opt-out (#763 §8.2).
//
// GET is the footer link: it renders the unsubscribe page. POST is RFC 8058
// one-click: mail clients send `List-Unsubscribe=One-Click` to the URL in the
// digest's List-Unsubscribe header and read only the status. No auth on
// either (email links must work logged-out); the signed HMAC token IS the
// authorization, recomputed server-side and compared in constant time. Both
// respond identically whether or not a preferences row exists (no account
// enumeration via unsubscribe links).
//
// The token is bound to the family, so a digest link cannot be replayed
// against the product family or the reverse.

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import {
  db,
  userNotificationPreferences,
  userSpotifyConnections,
} from '@concert-crawl/db';
import { isFeatureEnabled } from '../lib/feature-flags.js';
import { apiLogger } from '../lib/logger.js';
import {
  UNSUBSCRIBE_FAMILIES,
  isUnsubscribeConfigured,
  verifyUnsubscribeToken,
  type UnsubscribeFamily,
} from '../lib/email-unsubscribe.js';
import { renderUnsubscribePage } from '../emails/unsubscribe-page.js';

const unsubscribeQuerySchema = z.object({
  uid: z.string().min(1).max(256),
  family: z.enum(UNSUBSCRIBE_FAMILIES),
  token: z.string().min(1).max(256),
});

// RFC 8058 §3.1: the one-click POST body is exactly this pair.
const oneClickBodySchema = z.object({
  'List-Unsubscribe': z.literal('One-Click'),
});

type UnsubscribeOutcome = 'off' | 'bad' | 'unconfigured' | 'failed';

const applyUnsubscribe = async (
  uid: string,
  family: UnsubscribeFamily,
  token: string,
): Promise<UnsubscribeOutcome> => {
  if (!isUnsubscribeConfigured()) {
    apiLogger.error(
      { family },
      'EMAIL_UNSUBSCRIBE_SECRET not configured — unsubscribe unavailable',
    );
    return 'unconfigured';
  }

  if (!verifyUnsubscribeToken(uid, family, token)) {
    // uid is loggable for support tracing; the token never is.
    apiLogger.warn({ uid, family }, 'email unsubscribe token rejected');
    return 'bad';
  }

  try {
    switch (family) {
      case 'digest':
        // Both homes. The digest reads only the preferences table now, but
        // the legacy column is still exposed by the Spotify connection API,
        // so it keeps agreeing until the contract migration drops it.
        // One transaction, so a failure never leaves the legacy column off
        // while the preferences row (the one the digest reads) stays on.
        await db.transaction(async (tx) => {
          await tx
            .update(userSpotifyConnections)
            .set({ digestEnabled: false })
            .where(eq(userSpotifyConnections.userId, uid));
          await tx
            .insert(userNotificationPreferences)
            .values({ userId: uid, weeklyDigestEnabled: false })
            .onConflictDoUpdate({
              target: userNotificationPreferences.userId,
              set: { weeklyDigestEnabled: false, updatedAt: new Date() },
            });
        });
        break;
      case 'product':
        // Only the preferences table. There is no legacy column for this
        // family, and no Spotify connection is involved.
        await db
          .insert(userNotificationPreferences)
          .values({ userId: uid, productEmailsEnabled: false })
          .onConflictDoUpdate({
            target: userNotificationPreferences.userId,
            set: { productEmailsEnabled: false, updatedAt: new Date() },
          });
        break;
    }
  } catch (err) {
    apiLogger.error({ err, uid, family }, 'email unsubscribe DB update failed');
    return 'failed';
  }

  apiLogger.info({ uid, family }, 'email unsubscribe applied');
  return 'off';
};

const OUTCOME_STATUS = {
  off: 200,
  bad: 400,
  unconfigured: 503,
  failed: 500,
} as const satisfies Record<UnsubscribeOutcome, number>;

export const emailUnsubscribeRouter = new Hono();

emailUnsubscribeRouter.get(
  '/unsubscribe',
  // Custom hook: malformed links must render the same HTML page as a bad
  // token, not zValidator's default JSON error — humans land here from email
  // clients.
  zValidator('query', unsubscribeQuerySchema, (result, ctx) => {
    if (!result.success) {
      apiLogger.warn(
        { issues: result.error.issues },
        'email unsubscribe query rejected',
      );
      return ctx.html(renderUnsubscribePage({ kind: 'bad' }), 400);
    }
    return undefined;
  }),
  async (ctx) => {
    const { uid, family, token } = ctx.req.valid('query');
    const outcome = await applyUnsubscribe(uid, family, token);
    const page =
      outcome === 'off'
        ? renderUnsubscribePage({
            kind: 'off',
            family,
            // The page is signed out, so it offers the digest again only when
            // the flag puts its Settings switch in front of everyone.
            canTurnBackOn:
              family !== 'digest' || (await isFeatureEnabled('weekly-digest')),
          })
        : renderUnsubscribePage({ kind: outcome === 'bad' ? 'bad' : 'down' });
    return ctx.html(page, OUTCOME_STATUS[outcome]);
  },
);

// RFC 8058 one-click. The caller is a mail client, not a person, so the
// response is an empty body with a status: 200 done, 400 bad link or body,
// 503/500 try again.
emailUnsubscribeRouter.post(
  '/unsubscribe',
  zValidator('query', unsubscribeQuerySchema, (result, ctx) => {
    if (!result.success) {
      apiLogger.warn(
        { issues: result.error.issues },
        'email one-click unsubscribe query rejected',
      );
      return ctx.body(null, 400);
    }
    return undefined;
  }),
  zValidator('form', oneClickBodySchema, (result, ctx) => {
    if (!result.success) {
      apiLogger.warn('email one-click unsubscribe body rejected');
      return ctx.body(null, 400);
    }
    return undefined;
  }),
  async (ctx) => {
    const { uid, family, token } = ctx.req.valid('query');
    const outcome = await applyUnsubscribe(uid, family, token);
    return ctx.body(null, OUTCOME_STATUS[outcome]);
  },
);
