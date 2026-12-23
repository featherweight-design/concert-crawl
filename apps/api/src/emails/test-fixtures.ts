// apps/api/src/emails/test-fixtures.ts
//
// Backs the Operations > Emails list, its preview and "Send me a test". Enumerates every
// email the application can send and provides a realistic mock payload for
// each, so an admin can send any template to ADMIN_EMAIL and review how it
// renders in a real inbox before launch.
//
// Comprehensiveness guarantee: TRANSACTIONAL_TEST_VARS is a mapped type over
// LiveEmailTemplateKey, so adding a new transactional template without a
// fixture fails to compile. The billing and lifecycle templates were retired
// 2026-11-10 (go-free) and are no longer offered. The operational entries (admin alert, invite, crawler
// alerts) are enumerated explicitly below.

import { getTemplateRenderer } from './registry.js';
import { renderInviteCode } from './templates/invite-code.js';
import {
  FEEDBACK_REPLY_EMAILS,
  type AdminTestEmailOption,
} from '@concert-crawl/types';
import type { EmailTemplateVars, LiveEmailTemplateKey } from './types.js';

// Operational (non-transactional) sends the app makes outside the template
// registry. crawl_failure / event_count_drop mirror the crawler-side alerts
// in packages/crawler-core/src/lib/email.ts — kept as faithful samples here
// so the API doesn't need to depend on crawler-core (Playwright et al).
// Completeness is enforced by OPERATIONAL_BUILDERS below: it's a
// Record<OperationalTestKey, …>, so every key here needs a builder to compile.
type OperationalTestKey =
  | 'admin_alert'
  | 'invite_code'
  | 'crawl_failure'
  | 'event_count_drop'
  | 'run_degraded';

export type TestEmailKey = LiveEmailTemplateKey | OperationalTestKey;

// From-address category — sendTestEmail maps this to the real sender so the
// test exercises the same domain/identity the live send would use.
export type TestEmailFromCategory = 'transactional' | 'alert' | 'invite';

export interface BuiltTestEmail {
  subject: string;
  html: string;
  text: string;
  fromCategory: TestEmailFromCategory;
}

/** The subject a fixture test send delivers: every test is marked as one. */
export const testEmailSubject = (subject: string): string =>
  `[TEST] ${subject}`;

// The shared shape the web reads, narrowed to the keys the send path can build.
export interface TestEmailOption extends AdminTestEmailOption {
  key: TestEmailKey;
}

// Drives the picker dropdown (via GET /v1/admin/notifications/test-email/options).
// Sourced from the same key set the send path validates, so the menu can never
// list a key the backend can't build, or omit one it can.
export const TEST_EMAIL_OPTIONS: readonly TestEmailOption[] = [
  {
    key: 'spotify_digest',
    label: 'Spotify weekly digest',
    group: 'Customer',
  },
  // Listed only while it is sent: the page says "Only emails we still send."
  ...(FEEDBACK_REPLY_EMAILS
    ? [
        {
          key: 'feedback_reply',
          label: 'Reply to feedback',
          group: 'Customer',
        } as const,
      ]
    : []),
  { key: 'admin_alert', label: 'Admin alert (generic)', group: 'Operational' },
  { key: 'invite_code', label: 'Invite code', group: 'Operational' },
  { key: 'crawl_failure', label: 'Crawl failure alert', group: 'Operational' },
  {
    key: 'event_count_drop',
    label: 'Event-count drop alert',
    group: 'Operational',
  },
  {
    key: 'run_degraded',
    label: 'Degraded crawl run alert',
    group: 'Operational',
  },
];

// Derived from the picker options (not spread from EMAIL_TEMPLATE_KEYS) so this
// module loads without evaluating a db export at import time — full-app tests
// mock @concert-crawl/db with partial factories, and a top-level spread of a
// missing export crashes them. Comprehensiveness is still enforced: the
// TRANSACTIONAL_TEST_VARS mapped type is a compile error if a template lacks a
// fixture, and test-fixtures.test.ts asserts every template key is listed here.
export const TEST_EMAIL_KEYS: readonly TestEmailKey[] = TEST_EMAIL_OPTIONS.map(
  (option) => option.key,
);

// Realistic sample vars for each transactional template. Mapped over
// LiveEmailTemplateKey so a new template without a fixture is a compile error.
const TRANSACTIONAL_TEST_VARS: {
  [K in LiveEmailTemplateKey]: EmailTemplateVars[K];
} = {
  feedback_reply: {
    senderName: 'Hugh',
    reply:
      'Thanks Mira, found it. Directions opened the wrong maps link on iPhone. Fixed in tonight’s update, so it should work tomorrow.',
    message:
      'Tapped Directions on the Vince Staples page and nothing happened. Tried twice.',
    messageSentAt: new Date('2026-11-09T04:14:00Z'),
  },
  spotify_digest: {
    weekLabel: 'Jul 17–23',
    shows: [
      {
        artist: 'Sleep Token',
        tourName: 'Even In Arcadia Tour',
        venue: 'Fillmore Auditorium',
        dateLabel: 'Thu, Jul 17',
        timeLabel: '8 PM',
        priceLabel: '$42',
        url: 'https://concertcrawl.app/events/sample-1',
        imageUrl: 'https://images.example/sample-1.jpg',
        genreBucket: 'metal',
        watching: true,
        soldOut: false,
      },
      {
        artist: 'Wednesday',
        tourName: 'with Lightning Bug',
        venue: 'Mission Ballroom',
        dateLabel: 'Fri, Jul 18',
        timeLabel: '7:30 PM',
        priceLabel: '$30',
        url: 'https://concertcrawl.app/events/sample-2',
        imageUrl: null,
        genreBucket: 'indie',
        watching: false,
        soldOut: false,
      },
      {
        artist: 'Geese',
        tourName: '3D Country Tour',
        venue: 'Ogden Theatre',
        dateLabel: 'Sat, Jul 19',
        timeLabel: '8 PM',
        priceLabel: '$25',
        url: 'https://concertcrawl.app/events/sample-3',
        imageUrl: 'https://images.example/sample-3.jpg',
        genreBucket: 'rock',
        watching: false,
        soldOut: true,
      },
      {
        artist: 'Mannequin Pussy',
        tourName: 'I Got Heaven Tour',
        venue: 'Bluebird Theater',
        dateLabel: 'Sun, Jul 20',
        timeLabel: '9 PM',
        priceLabel: '$28',
        url: 'https://concertcrawl.app/events/sample-4',
        imageUrl: null,
        genreBucket: 'punk',
        watching: false,
        soldOut: false,
      },
      {
        artist: 'Turnstile',
        tourName: null,
        venue: 'Mission Ballroom',
        dateLabel: 'Mon, Jul 21',
        timeLabel: null,
        priceLabel: null,
        url: 'https://concertcrawl.app/events/sample-5',
        imageUrl: 'https://images.example/sample-5.jpg',
        genreBucket: 'electronic',
        watching: false,
        soldOut: false,
      },
      {
        artist: 'Hop Along',
        tourName: null,
        venue: 'Larimer Lounge',
        dateLabel: 'Tue, Jul 22',
        timeLabel: '8 PM',
        priceLabel: '$22',
        url: 'https://concertcrawl.app/events/sample-6',
        imageUrl: null,
        genreBucket: null,
        watching: false,
        soldOut: false,
      },
    ],
    tastePicks: [],
    unsubscribeUrl: null,
  },
};

// Derived from the fixture map, not a runtime @concert-crawl/db export, so this
// module evaluates even when API route tests mock that package with partial
// factories — a missing named export would otherwise break module evaluation
// before the test runs. The mapped type on TRANSACTIONAL_TEST_VARS already
// guarantees these keys are exactly LiveEmailTemplateKey.
const TRANSACTIONAL_KEYS: ReadonlySet<string> = new Set(
  Object.keys(TRANSACTIONAL_TEST_VARS),
);

function isTransactionalKey(key: TestEmailKey): key is LiveEmailTemplateKey {
  return TRANSACTIONAL_KEYS.has(key);
}

// Faithful samples of the crawler-side admin alerts (source of truth:
// packages/crawler-core/src/lib/email.ts). Duplicated intentionally to keep
// the API decoupled from the crawler package.
// Env-driven so staging/dev test emails link to that environment's admin, not
// prod. Mirrors the ADMIN_URL ?? prod fallback in the notifications route.
const SAMPLE_ADMIN_URL = process.env.ADMIN_URL ?? 'https://concertcrawl.app';

function buildAdminAlertSample(): BuiltTestEmail {
  return {
    fromCategory: 'alert',
    subject: 'Concert Crawl — test alert',
    html: `
      <p>This is a test of the Concert Crawl admin notifications pipeline.</p>
      <p>If you received this, the alert pipeline is healthy end-to-end: Resend API key, sender domain, and delivery to ADMIN_EMAIL are all working.</p>
      <p><a href="${SAMPLE_ADMIN_URL}/admin/operations?tab=emails">Admin emails</a></p>
    `,
    text: [
      'This is a test of the Concert Crawl admin notifications pipeline.',
      '',
      'If you received this, the alert pipeline is healthy end-to-end.',
    ].join('\n'),
  };
}

// The real invite template (Emails v2), sent by sendInviteCodeEmail outside the
// per-user log, so it stays an operational key with the invite sender.
function buildInviteCodeSample(): BuiltTestEmail {
  const rendered = renderInviteCode({
    code: 'BETA-7KQ2-M9XD',
    email: 'sam@example.com',
    expiresAt: new Date('2026-12-01T19:00:00Z'),
    venueCount: 21,
  });
  return {
    fromCategory: 'invite',
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
  };
}

function buildCrawlFailureSample(): BuiltTestEmail {
  const venueName = 'Ogden Theatre';
  const url = `${SAMPLE_ADMIN_URL}/admin/crawl?venueId=sample-venue-id`;
  return {
    fromCategory: 'alert',
    subject: `Crawl failing: ${venueName}`,
    html: `
      <p><strong>${venueName}</strong> has failed 3 consecutive crawls.</p>
      <p>Its crawl is paused until you resume it. Visit the
      <a href="${url}">admin crawl dashboard</a>
      to investigate and take action.</p>
    `,
    text: `${venueName} has failed 3 consecutive crawls. Visit ${url} to investigate.`,
  };
}

// Mirrors sendRunDegradedEmail in packages/crawler-core/src/lib/email.ts.
function buildRunDegradedSample(): BuiltTestEmail {
  const url = `${SAMPLE_ADMIN_URL}/admin/crawl`;
  // The 2026-09-28 run exactly as describeDegradation renders it: the failure
  // rate line, then the shared cause naming every venue it hit.
  const lines = [
    '8 of 20 venues failed this run.',
    "8 venues failed on the LLM account's usage limit or the monthly LLM budget in admin settings. This is account-wide, not a venue problem: Ball Arena, Cervantes, Globe Hall, Hi-Dive, Larimer Lounge, Lost Lake Lounge, Meow Wolf Denver, Red Rocks Amphitheatre.",
  ];
  return {
    fromCategory: 'alert',
    subject: 'Daily crawl degraded: 8 of 20 venues failed',
    html: `${lines.map((line) => `<p>${line}</p>`).join('')}<p>Visit the <a href="${url}">admin crawl dashboard</a> to investigate.</p>`,
    text: `${lines.join(' ')} Visit ${url} to investigate.`,
  };
}

function buildEventCountDropSample(): BuiltTestEmail {
  const venueName = 'Ogden Theatre';
  const url = `${SAMPLE_ADMIN_URL}/admin/crawl?venueId=sample-venue-id`;
  return {
    fromCategory: 'alert',
    subject: `Event count dropped sharply: ${venueName}`,
    html: `
      <p><strong>${venueName}</strong> dropped sharply on the latest crawl.</p>
      <ul>
        <li>Events on this run: <strong>2</strong></li>
        <li>Rolling baseline: <strong>18.0</strong></li>
        <li>Drop: <strong>89%</strong></li>
      </ul>
      <p>This usually means the venue's site changed shape and the crawler is no longer pulling events.</p>
      <p><a href="${url}">Admin crawl dashboard</a></p>
    `,
    text: `${venueName} dropped sharply: 2 events vs 18.0 baseline (89% drop). See ${url}.`,
  };
}

const OPERATIONAL_BUILDERS: Record<OperationalTestKey, () => BuiltTestEmail> = {
  admin_alert: buildAdminAlertSample,
  invite_code: buildInviteCodeSample,
  crawl_failure: buildCrawlFailureSample,
  event_count_drop: buildEventCountDropSample,
  run_degraded: buildRunDegradedSample,
};

/**
 * Render a test email for the given key using its sample payload. Transactional
 * keys route through the shared template registry; operational keys use the
 * faithful samples above. Throws only if a transactional key is somehow not
 * registered (a wiring bug that should surface loudly).
 */
export function buildTestEmail(key: TestEmailKey): BuiltTestEmail {
  if (isTransactionalKey(key)) {
    const renderer = getTemplateRenderer(key);
    if (renderer === null) {
      throw new Error(`No renderer registered for template key: ${key}`);
    }
    const rendered = renderer(TRANSACTIONAL_TEST_VARS[key]);
    return {
      fromCategory: 'transactional',
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    };
  }
  return OPERATIONAL_BUILDERS[key]();
}
