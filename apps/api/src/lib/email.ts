import { Resend } from 'resend';
import { z } from 'zod';
import { eq, sql } from 'drizzle-orm';
import { createClerkClient } from '@clerk/backend';
import * as Sentry from '@sentry/hono/node';
import { db, emailSendLog, emailTemplateConfig } from '@concert-crawl/db';
import { getTemplateRenderer } from '../emails/registry.js';
import { renderInviteCode } from '../emails/templates/invite-code.js';
import type {
  EmailTemplateVars,
  LiveEmailTemplateKey,
} from '../emails/types.js';
import {
  buildTestEmail,
  testEmailSubject,
  type TestEmailFromCategory,
  type TestEmailKey,
} from '../emails/test-fixtures.js';
import type { AdminTestEmailFailureReason } from '@concert-crawl/types';
import { apiLogger } from './logger.js';
import { countLiveVenues } from './live-venue-count.js';
import {
  checkRecipientLimits,
  claimDailySend,
  countAlertSend,
} from './email-limits.js';

const ADMIN_EMAIL_FROM = 'Concert Crawl Alerts <alerts@concertcrawl.app>';
const TRANSACTIONAL_EMAIL_FROM = 'Concert Crawl <hello@concertcrawl.app>';
const TRANSACTIONAL_REPLY_TO = 'support@concertcrawl.app';
const INVITE_EMAIL_FROM = 'Concert Crawl <noreply@concertcrawl.app>';

/**
 * Where replies to the digest and the invite go. EMAIL_REPLY_TO (optional)
 * overrides; unset, the digest keeps support@ and the invite sets no Reply-To,
 * as before. Alerts never take it: they go to admins.
 */
const emailReplyTo = (): string | undefined => {
  const configured = process.env.EMAIL_REPLY_TO?.trim();
  if (!configured) return undefined;
  // A malformed value would make Resend reject every digest and invite, so it
  // is ignored (with a warning) and the sends fall back to their defaults.
  if (!z.email().safeParse(configured).success) {
    apiLogger.warn('EMAIL_REPLY_TO is not a valid email address; ignoring it');
    return undefined;
  }
  return configured;
};

function testEmailFrom(category: TestEmailFromCategory): string {
  if (category === 'transactional') return TRANSACTIONAL_EMAIL_FROM;
  if (category === 'invite') return INVITE_EMAIL_FROM;
  return ADMIN_EMAIL_FROM;
}

// Standard result envelope for email sends — callers can branch on .sent
// instead of relying on thrown exceptions.
export type EmailSendResult =
  | { sent: true; resendId: string | null }
  | {
      sent: false;
      reason: AdminTestEmailFailureReason;
      error?: unknown;
    };

interface AdminAlertEmailInput {
  subject: string;
  html: string;
  text?: string;
}

/**
 * Send an alert email to the admin (ADMIN_EMAIL env). Used by the admin
 * test endpoint and any code that needs to surface an operational signal
 * (e.g. event-count drops in #624).
 *
 * Returns a structured result instead of throwing — most callers want to
 * log/audit the outcome but not blow up the request.
 *
 * Logs a warning when env vars are missing so that misconfigurations are
 * visible in the API log stream (not silently dropped).
 */
export async function sendAdminAlertEmail(
  input: AdminAlertEmailInput,
): Promise<EmailSendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const adminEmail = process.env.ADMIN_EMAIL;

  if (!apiKey) {
    apiLogger.warn('RESEND_API_KEY not set — admin alert email skipped');
    return { sent: false, reason: 'missing_api_key' };
  }

  if (!adminEmail) {
    apiLogger.warn('ADMIN_EMAIL not set — admin alert email skipped');
    return { sent: false, reason: 'missing_admin_email' };
  }

  const resend = new Resend(apiKey);

  try {
    const response = await resend.emails.send({
      from: ADMIN_EMAIL_FROM,
      to: adminEmail,
      subject: input.subject,
      html: input.html,
      ...(input.text ? { text: input.text } : {}),
    });

    // Resend's send() can return either { data, error } or throw. When
    // it returns a structured error, surface that as a send failure.
    if (response.error) {
      apiLogger.error(
        { resendError: response.error },
        'Resend rejected admin alert email',
      );
      return { sent: false, reason: 'send_failed', error: response.error };
    }

    await countAlertSend();
    return { sent: true, resendId: response.data?.id ?? null };
  } catch (err) {
    apiLogger.error({ err }, 'Admin alert email send threw');
    return { sent: false, reason: 'send_failed', error: err };
  }
}

// Outcome of a transactional send attempt. Only 'sent' means an email
// actually left via Resend — callers that count deliveries (e.g. the
// spotify-weekly summary) must check for it rather than assuming a resolved
// promise implies a send.
export type TransactionalSendOutcome =
  | 'sent'
  | 'not-registered'
  | 'suppressed'
  | 'deduped'
  | 'failed'
  // The account-wide daily cap was reached (email-limits.ts).
  | 'capped';

// Staging runs every cron on the same schedule as production against its own
// database, so a user who exists in both environments receives each
// transactional email twice. The email_send_log dedupe key cannot catch that:
// it is unique per database, so each environment sees a clean slate.
//
// Unset counts as production deliberately. render.yaml is descriptive rather
// than blueprint-synced, and the live prod API service carries no environment
// marker — failing closed here would silence prod digests and invites. Only an
// environment that positively identifies as something other than production is
// suppressed.
const isNonProductionEnvironment = (): boolean => {
  const environment = process.env['SENTRY_ENVIRONMENT']?.trim().toLowerCase();
  if (environment === undefined || environment === '') return false;
  return environment !== 'production';
};

// RFC 2369 List-Unsubscribe plus RFC 8058 one-click, for subscribed mail.
export const listUnsubscribeHeaders = (
  url: string,
): Record<string, string> => ({
  'List-Unsubscribe': `<${url}>`,
  'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
});

/**
 * Transactional send pipeline (eng infra spec Part 2 §4.3): non-production
 * suppression → registry lookup → per-template kill switch → dedupe-key
 * idempotency → Clerk recipient resolution → Resend send.
 * NEVER throws — callers are jobs whose runs must not depend on email
 * delivery.
 */
export async function sendTransactionalEmail<
  K extends LiveEmailTemplateKey,
>(params: {
  templateKey: K;
  userId: string;
  dedupeKey: string;
  vars: EmailTemplateVars[K];
  /**
   * The signed unsubscribe URL for subscribed mail. When set, the send carries
   * RFC 2369 List-Unsubscribe and RFC 8058 List-Unsubscribe-Post, which mail
   * clients turn into a one-click Unsubscribe that POSTs to the same URL.
   */
  listUnsubscribeUrl?: string;
}): Promise<TransactionalSendOutcome> {
  const { templateKey, userId, dedupeKey, vars, listUnsubscribeUrl } = params;
  const logContext = { templateKey, userId, dedupeKey };
  // The day's cap claim while it is unspent: handed back unless Resend
  // accepts the send.
  let unspent: (() => Promise<void>) | null = null;
  // The claimed send-log row, once there is one, so a failure can say why.
  let claimedId: string | null = null;

  try {
    if (isNonProductionEnvironment()) {
      // No send-log row: the dedupe key belongs to production's database and
      // staging must not record a claim that hides a genuine gap there.
      apiLogger.info(
        logContext,
        'sendTransactionalEmail: non-production environment — suppressed',
      );
      return 'suppressed';
    }

    const renderer = getTemplateRenderer(templateKey);
    if (renderer === null) {
      apiLogger.info(
        logContext,
        'sendTransactionalEmail: template not registered — skipping without a send-log row',
      );
      return 'not-registered';
    }

    const [config] = await db
      .select({ enabled: emailTemplateConfig.enabled })
      .from(emailTemplateConfig)
      .where(eq(emailTemplateConfig.templateKey, templateKey))
      .limit(1);
    if (config !== undefined && !config.enabled) {
      // Suppression still consumes the dedupe key — re-enabling the template
      // must not replay every send it suppressed. A pre-existing 'failed'
      // claim flips to 'suppressed' so it reads as deliberate, not failed; a
      // 'sent' row is never rewritten.
      await db
        .insert(emailSendLog)
        .values({ templateKey, userId, dedupeKey, status: 'suppressed' })
        .onConflictDoUpdate({
          target: [emailSendLog.templateKey, emailSendLog.dedupeKey],
          set: { status: 'suppressed', errorReason: null },
          setWhere: sql`${emailSendLog.status} = 'failed'`,
        });
      apiLogger.info(
        logContext,
        'sendTransactionalEmail: template disabled (kill switch) — suppressed',
      );
      return 'suppressed';
    }

    // The day's cap is claimed before the dedupe key, so a capped send leaves
    // its key unspent and a later run can still deliver it. Every path below
    // that ends without a send hands the claim back (the `finally`).
    const slot = await claimDailySend();
    if (!slot.allowed) {
      apiLogger.warn(
        logContext,
        'sendTransactionalEmail: daily email cap reached — not sent',
      );
      return 'capped';
    }
    unspent = slot.release;

    // Claim-then-flip: the row is inserted as 'failed' to consume the dedupe
    // key before the send, then flipped to 'sent' on success — a crash
    // mid-send leaves 'failed'. Nothing retries it (the daily job that was
    // meant to was deleted going free); the next send under a new dedupe key
    // goes out as normal.
    const claimed = await db
      .insert(emailSendLog)
      .values({ templateKey, userId, dedupeKey, status: 'failed' })
      .onConflictDoNothing()
      .returning({ id: emailSendLog.id });
    const claimedRow = claimed[0];
    if (claimedRow === undefined) {
      apiLogger.info(
        logContext,
        'sendTransactionalEmail: dedupe key already consumed — skipping',
      );
      return 'deduped';
    }
    claimedId = claimedRow.id;

    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      apiLogger.warn(
        logContext,
        'sendTransactionalEmail: RESEND_API_KEY not set — send-log row left failed',
      );
      await recordSendFailure(claimedId, 'Resend API key not set');
      return 'failed';
    }

    const clerkSecretKey = process.env.CLERK_SECRET_KEY;
    if (!clerkSecretKey) {
      apiLogger.warn(
        logContext,
        'sendTransactionalEmail: CLERK_SECRET_KEY not set — send-log row left failed',
      );
      await recordSendFailure(claimedId, 'Clerk secret key not set');
      return 'failed';
    }

    const clerkClient = createClerkClient({ secretKey: clerkSecretKey });
    const clerkUser = await clerkClient.users.getUser(userId);
    const primaryAddress = clerkUser.emailAddresses.find(
      (address) => address.id === clerkUser.primaryEmailAddressId,
    );
    const recipient =
      primaryAddress?.emailAddress ??
      clerkUser.emailAddresses[0]?.emailAddress ??
      null;
    if (recipient === null) {
      apiLogger.warn(
        logContext,
        'sendTransactionalEmail: no Clerk email address — send-log row left failed',
      );
      await recordSendFailure(claimedId, 'No email address on the account');
      return 'failed';
    }

    const rendered = renderer(vars);
    const resend = new Resend(apiKey);
    const response = await resend.emails.send({
      from: TRANSACTIONAL_EMAIL_FROM,
      replyTo: emailReplyTo() ?? TRANSACTIONAL_REPLY_TO,
      to: recipient,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      ...(listUnsubscribeUrl === undefined
        ? {}
        : { headers: listUnsubscribeHeaders(listUnsubscribeUrl) }),
    });
    if (response.error) {
      apiLogger.error(
        { ...logContext, resendError: response.error },
        'sendTransactionalEmail: Resend rejected send — send-log row left failed',
      );
      await recordSendFailure(claimedId, resendFailureReason(response.error));
      return 'failed';
    }

    // Resend accepted it: the day's claim is spent, whatever the log says,
    // and a throw from here on is not a send failure to explain.
    unspent = null;
    claimedId = null;
    await db
      .update(emailSendLog)
      .set({ status: 'sent', resendId: response.data?.id ?? null })
      .where(eq(emailSendLog.id, claimedRow.id));
    return 'sent';
  } catch (err) {
    apiLogger.error(
      { err, ...logContext },
      'sendTransactionalEmail: send failed — send-log row (if claimed) left failed',
    );
    if (claimedId !== null) {
      const kind = err instanceof Error ? err.name : 'unknown error';
      await recordSendFailure(claimedId, `Send threw (${kind})`);
    }
    return 'failed';
  } finally {
    if (unspent) await unspent();
  }
}

// The longest reason `email_send_log.error_reason` keeps.
export const SEND_FAILURE_REASON_MAX = 200;

/**
 * Why Resend refused a send, for the admin Health tile ("Resend said 429").
 * Only the status code and Resend's error name: its `message` can quote the
 * recipient's address back, and the log row is read on an admin page.
 */
export function resendFailureReason(error: {
  name: string;
  statusCode: number | null;
}): string {
  if (typeof error.statusCode !== 'number')
    return `Resend refused (${error.name})`;
  return `Resend said ${error.statusCode} (${error.name})`;
}

/**
 * Write why a claimed send failed onto its send-log row. Best effort: the row
 * already reads `failed`, so a write that fails here is logged and dropped
 * rather than masking the send's own outcome.
 */
async function recordSendFailure(rowId: string, reason: string): Promise<void> {
  try {
    await db
      .update(emailSendLog)
      .set({ errorReason: reason.slice(0, SEND_FAILURE_REASON_MAX) })
      .where(eq(emailSendLog.id, rowId));
  } catch (err) {
    apiLogger.error(
      { err, rowId },
      'sendTransactionalEmail: could not record the failure reason',
    );
  }
}

/**
 * Send a rendered sample of any email the app can produce to ADMIN_EMAIL, for
 * pre-launch review of how each template lands in a real inbox. Backs the
 * Operations > Emails "Send me a test".
 *
 * Deliberately NOT the transactional pipeline: no email_send_log row, no Clerk
 * recipient lookup, no per-template kill switch — so the same template can be
 * re-sent freely and even a disabled one can be previewed. The subject is
 * prefixed with [TEST] and delivery always goes to the admin, never a user.
 *
 * Returns a structured result (never throws). A real send failure is captured
 * to Sentry so a broken Resend/domain config surfaces instead of failing
 * silently.
 */
export async function sendTestEmail(
  key: TestEmailKey,
): Promise<EmailSendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const adminEmail = process.env.ADMIN_EMAIL;

  if (!apiKey) {
    apiLogger.warn({ key }, 'RESEND_API_KEY not set — test email skipped');
    return { sent: false, reason: 'missing_api_key' };
  }
  if (!adminEmail) {
    apiLogger.warn({ key }, 'ADMIN_EMAIL not set — test email skipped');
    return { sent: false, reason: 'missing_admin_email' };
  }

  const resend = new Resend(apiKey);

  try {
    // Inside the try so a build failure (e.g. an unregistered template key)
    // returns { sent:false } like every other failure, honouring the
    // never-throws contract instead of bubbling up as a 500.
    const built = buildTestEmail(key);
    const response = await resend.emails.send({
      from: testEmailFrom(built.fromCategory),
      to: adminEmail,
      subject: testEmailSubject(built.subject),
      text: built.text,
      // Omit html entirely for a text-only sample: sending the plain text as
      // html collapses whitespace/newlines in many clients.
      ...(built.html.trim() === '' ? {} : { html: built.html }),
    });

    if (response.error) {
      apiLogger.error(
        { key, resendError: response.error },
        'Resend rejected test email',
      );
      Sentry.captureException(response.error, {
        tags: { email_test_send: 'resend_rejected' },
        extra: { key },
      });
      return { sent: false, reason: 'send_failed', error: response.error };
    }

    // Counted like an alert, never refused: it only reaches ADMIN_EMAIL, and
    // the route is admin-only and audited.
    await countAlertSend();
    return { sent: true, resendId: response.data?.id ?? null };
  } catch (err) {
    apiLogger.error({ err, key }, 'Test email send threw');
    Sentry.captureException(err, {
      tags: { email_test_send: 'threw' },
      extra: { key },
    });
    return { sent: false, reason: 'send_failed', error: err };
  }
}

/**
 * What became of an invite email, said honestly to the caller: only `sent`
 * means Resend accepted it. `refused` is a limit (the recipient's, the
 * network's or the day's), `failed` is a missing key or a rejected send.
 */
export type InviteEmailOutcome = 'sent' | 'refused' | 'failed';

/**
 * Email an invite code to an address an admin typed. Never throws. The
 * per-recipient and per-network limits come first, then the account-wide
 * daily cap (email-limits.ts).
 */
export async function sendInviteCodeEmail(
  recipientEmail: string,
  code: string,
  expiresAt: Date | null,
  ip: string,
): Promise<InviteEmailOutcome> {
  const apiKey = process.env.RESEND_API_KEY;

  if (!apiKey) {
    apiLogger.warn('RESEND_API_KEY not set — skipping invite code email');
    return 'failed';
  }

  try {
    const limits = await checkRecipientLimits(recipientEmail, ip);
    if (!limits.allowed) {
      apiLogger.warn(
        { reason: limits.reason },
        'Invite code email refused by a send limit',
      );
      return 'refused';
    }
    // Past here, a send that doesn't happen wasn't the requester's doing, so
    // their recipient and network budget is handed back with the day's.
    const slot = await claimDailySend();
    if (!slot.allowed) {
      await limits.release();
      return 'refused';
    }
    const unsent = async () => {
      await Promise.all([slot.release(), limits.release()]);
    };

    const resend = new Resend(apiKey);
    let response: Awaited<ReturnType<typeof resend.emails.send>>;
    try {
      const rendered = renderInviteCode({
        code,
        email: recipientEmail,
        expiresAt,
        venueCount: await countLiveVenues(),
      });
      const replyTo = emailReplyTo();
      response = await resend.emails.send({
        from: INVITE_EMAIL_FROM,
        ...(replyTo ? { replyTo } : {}),
        to: recipientEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
    } catch (err) {
      await unsent();
      throw err;
    }
    if (response.error) {
      await unsent();
      apiLogger.error(
        { resendError: response.error },
        'Resend rejected invite code email',
      );
      return 'failed';
    }
    return 'sent';
  } catch (err) {
    apiLogger.error({ err }, 'Invite code email send threw');
    return 'failed';
  }
}
