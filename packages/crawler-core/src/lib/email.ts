import { Resend } from 'resend';
import { reportFailure } from '@concert-crawl/logger';
import {
  claimEmailCapWarning,
  countEmailSend,
  db,
  emailDailySendCap,
} from '@concert-crawl/db';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Log a missing-env-var warning for the email-skipping case (no key, no
// recipient). When the misconfig is non-blocking (e.g. ADMIN_URL unset but
// we can fall back to the prod default), use warnMisconfigured instead so
// metrics on `email.skipped` aren't polluted with non-skip events.
function warnMissingEnv(varName: string, context: string): void {
  reportFailure({
    event: 'email.skipped',
    severity: 'warn',
    reason: `${varName} not set`,
    context,
  });
}

// Misconfiguration warning that does NOT block the email send (the alert
// still goes out, just with a fallback). Kept as a distinct event so a
// dashboard counting 'email.skipped' won't false-alarm on these.
function warnMisconfigured(varName: string, context: string): void {
  reportFailure({
    event: 'email.misconfigured',
    severity: 'warn',
    reason: `${varName} missing or invalid`,
    context,
  });
}

const ALERT_FROM = 'Concert Crawl Alerts <alerts@concertcrawl.app>';

// Environment label drives the subject prefix + body banner on alert emails.
// Reuses SENTRY_ENVIRONMENT (already set per-service in Render: 'local' /
// 'staging' / 'production') so we don't add a new env var when an existing
// one carries the same signal. Anything other than 'production' is treated
// as non-prod and is qualified in the alert so admins know not to act on it
// in the prod admin UI.
//
// Normalisation:
//   - trim whitespace and CR/LF (the latter would otherwise flow into the
//     email subject header, where Resend would reject the message or — on
//     a less strict transport — open a header-injection seam)
//   - lowercase so 'Production'/'PRODUCTION' don't slip past isProduction
//   - default empty to 'local' (the safest non-prod case)
function getEnvironmentLabel(): string {
  const raw = (process.env.SENTRY_ENVIRONMENT ?? '')
    .replace(/[\r\n]/g, '')
    .trim()
    .toLowerCase();
  return raw === '' ? 'local' : raw;
}

function isProduction(): boolean {
  return getEnvironmentLabel() === 'production';
}

// Subject prefix: "[Staging] " / "[Local] " for non-prod, "" for prod.
function subjectPrefix(): string {
  if (isProduction()) return '';
  const label = getEnvironmentLabel();
  return `[${label.charAt(0).toUpperCase()}${label.slice(1)}] `;
}

// Body banner: a single yellow strip rendered above the alert content so
// the email is visually distinct from a prod alert in the inbox preview.
function envBanner(): string {
  if (isProduction()) return '';
  const label = getEnvironmentLabel();
  return `
    <div style="background:#fff4cd;border:1px solid #f0d878;padding:10px 14px;border-radius:6px;font-family:sans-serif;font-size:13px;color:#5c4400;margin-bottom:16px;">
      Sent from <strong>${escapeHtml(label)}</strong> — not production. Take action in the corresponding ${escapeHtml(label)} admin UI.
    </div>
  `;
}

// Build the admin-crawl deep-link. Uses the URL constructor so a trailing
// slash on ADMIN_URL (e.g. `https://concertcrawl.app/`) doesn't double-up
// into `//admin/crawl`, and searchParams handles query encoding.
// When a venueId is provided the dashboard pre-selects that venue's row
// (#608); without it the link lands on the full status list.
//
// Two failure modes are defended:
//   1. ADMIN_URL unset in a non-prod env → silently falling back to
//      concertcrawl.app would send admins to *prod* even though the email
//      is qualified [Staging] / [Local]. Log a warning so the missing
//      config surfaces (the email still sends — better an alert with a
//      slightly-wrong link than no alert).
//   2. ADMIN_URL set to a malformed value → `new URL()` would throw. Catch
//      and degrade to the production default rather than crash the entire
//      alert pipeline; the warning above already covers the diagnostic.
function adminCrawlUrl(venueId?: string): string {
  const PROD_DEFAULT = 'https://concertcrawl.app';
  const rawAdminUrl = process.env.ADMIN_URL;

  if ((!rawAdminUrl || rawAdminUrl.trim() === '') && !isProduction()) {
    warnMisconfigured('ADMIN_URL', 'adminCrawlUrl (non-prod env)');
  }

  const adminUrl = rawAdminUrl?.trim() || PROD_DEFAULT;

  let url: URL;
  try {
    url = new URL('/admin/crawl', adminUrl);
  } catch (err) {
    // Distinct event from email.skipped — the email still sends, we just
    // can't honour the configured ADMIN_URL.
    reportFailure({
      event: 'email.misconfigured',
      severity: 'warn',
      reason: 'ADMIN_URL is not a parseable URL',
      adminUrl,
      error: String(err),
    });
    url = new URL('/admin/crawl', PROD_DEFAULT);
  }
  if (venueId) url.searchParams.set('venueId', venueId);
  return url.toString();
}

// Shared sender for all crawl-side admin alerts. Returns void.
//
// Missing-env-var failures (no RESEND_API_KEY or no ADMIN_EMAIL) are
// swallowed with a structured warning log, since those are configuration
// states that shouldn't block the crawler from completing.
//
// Transport errors (network, Resend API rejection) from resend.emails.send
// DO propagate to the caller — every caller is expected to .catch() and
// log them so a Resend outage can't crash the crawl. The fire-and-forget
// invocation pattern at the call sites (e.g. event-count-alert.ts and the
// crawl.failed branch in crawl.ts) handles this.
async function sendAdminAlert(
  context: string,
  input: { subject: string; html: string },
): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const adminEmail = process.env.ADMIN_EMAIL;

  if (!apiKey) {
    warnMissingEnv('RESEND_API_KEY', context);
    return;
  }
  if (!adminEmail) {
    warnMissingEnv('ADMIN_EMAIL', context);
    return;
  }

  const resend = new Resend(apiKey);

  // Defense-in-depth on the subject header: strip CR/LF from the final
  // string so untrusted input flowing into input.subject (venue names,
  // status strings, etc) can't open a header-injection seam or trip a
  // strict SMTP transport. SENTRY_ENVIRONMENT is already normalised at
  // its source, but this catches everything else passed by callers.
  const safeSubject = `${subjectPrefix()}${input.subject}`.replace(
    /[\r\n]+/g,
    ' ',
  );

  const response = await resend.emails.send({
    from: ALERT_FROM,
    to: adminEmail,
    subject: safeSubject,
    html: `${envBanner()}${input.html}`,
  });
  // A rejection comes back as `error`, not a throw: raise it so the callers'
  // catch logs it, as it does a transport error.
  if (response.error) {
    throw new Error(
      `Resend rejected ${context} alert: ${response.error.name}: ${response.error.message}`,
    );
  }

  // Counted toward the account-wide daily email cap the API enforces (the
  // Resend account is shared), but never refused: an alert always goes out,
  // and a lost count never stops one.
  try {
    const count = await countEmailSend(db);
    const cap = emailDailySendCap();
    // The day's one 80% warning, numbers only, whichever app reaches it.
    if (await claimEmailCapWarning(db, count, cap)) {
      reportFailure({
        event: 'email.daily_cap_80',
        severity: 'warn',
        reason: 'daily send cap at 80%',
        context,
        tags: { area: 'email', cap: String(cap), count: String(count) },
      });
    }
  } catch {
    reportFailure({
      event: 'email.uncounted',
      severity: 'warn',
      reason: 'daily email count unavailable',
      context,
    });
  }
}

export interface CrawlFailureInput {
  venueName: string;
  venueId: string;
  consecutiveFailures: number;
}

export async function sendCrawlFailureEmail(
  input: CrawlFailureInput,
): Promise<void> {
  const url = adminCrawlUrl(input.venueId);
  await sendAdminAlert('sendCrawlFailureEmail', {
    subject: `Crawl failing: ${input.venueName}`,
    html: `
      <p><strong>${escapeHtml(input.venueName)}</strong> has failed ${input.consecutiveFailures} consecutive crawls.</p>
      <p>Its crawl is paused until you resume it. Visit the
      <a href="${url}">admin crawl dashboard</a>
      to investigate and take action.</p>
    `,
  });
}

export interface RobotsSkipInput {
  venueName: string;
  venueId: string;
  /** Crawls in a row skipped because robots.txt could not be read. */
  streak: number;
  /** Mountain Time date of the first of them, ready to show. */
  since: string;
  lastAnswer: string | null;
}

export async function sendRobotsSkipEmail(
  input: RobotsSkipInput,
): Promise<void> {
  const url = adminCrawlUrl(input.venueId);
  await sendAdminAlert('sendRobotsSkipEmail', {
    subject: `Not crawled since ${input.since}: ${input.venueName}`,
    html: `
      <p><strong>${escapeHtml(input.venueName)}</strong> has not been crawled on the last ${input.streak} tries, because we could not read the robots.txt that covers its calendar.</p>
      <p>Last answer: ${escapeHtml(input.lastAnswer ?? 'none recorded')}</p>
      <p>Its shows are still listed, but nothing about them has been checked since then. We keep asking on every crawl, and it picks up by itself once we get an answer. An HTTP 429 that lasts usually means the site is turning our crawler away, so the next step is to ask whoever runs it to allow us.</p>
      <p><a href="${url}">Admin crawl dashboard</a></p>
    `,
  });
}

export interface RunDegradedInput {
  title: string;
  lines: string[];
}

export async function sendRunDegradedEmail(
  input: RunDegradedInput,
): Promise<void> {
  const url = adminCrawlUrl();
  await sendAdminAlert('sendRunDegradedEmail', {
    subject: input.title,
    html: `
      ${input.lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('\n')}
      <p>Visit the <a href="${url}">admin crawl dashboard</a> to investigate.</p>
    `,
  });
}

export interface EventCountDropInput {
  venueName: string;
  venueId: string;
  crawlRunId: string;
  /** Raw extractor output, before the downstream presale + canonical guards. */
  eventsFound: number;
  /** Rows that survived those guards — what the alert is keyed on (#1167). */
  eventsUsable: number;
  baselineCount: number;
  dropPercent: number;
}

export async function sendEventCountDropEmail(
  input: EventCountDropInput,
): Promise<void> {
  const url = adminCrawlUrl(input.venueId);
  const severity = input.eventsUsable === 0 ? 'went dark' : 'dropped sharply';
  // Extraction worked and the guards dropped everything — a different
  // diagnosis from "the page gave us nothing", so it gets different copy.
  const guardsAteEverything = input.eventsUsable === 0 && input.eventsFound > 0;
  await sendAdminAlert('sendEventCountDropEmail', {
    subject: `Event count ${severity}: ${input.venueName}`,
    html: `
      <p><strong>${escapeHtml(input.venueName)}</strong> ${severity} on the latest crawl.</p>
      <ul>
        <li>Usable events on this run: <strong>${input.eventsUsable}</strong></li>
        <li>Events extracted before guards: <strong>${input.eventsFound}</strong></li>
        <li>Rolling baseline: <strong>${input.baselineCount.toFixed(1)}</strong></li>
        <li>Drop: <strong>${input.dropPercent.toFixed(0)}%</strong></li>
      </ul>
      ${
        guardsAteEverything
          ? `<p>Extraction succeeded — all ${input.eventsFound} rows were rejected downstream by the cross-venue presale filter or the empty canonical artist/title guards. Start with the guards and the extracted field values, not the venue's markup.</p>`
          : `<p>This usually means the venue's site changed shape (hydration, paywall, redesign) and the crawler is no longer pulling events.</p>`
      }
      <p>The crawl fetched and parsed the page without a hard failure, so nothing incremented the consecutive-failure counter and that alert path did <em>not</em> trigger — that's why you're getting this one instead.</p>
      <p><a href="${url}">Admin crawl dashboard</a></p>
    `,
  });
}
