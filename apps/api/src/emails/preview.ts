// Dev-only email preview + test-send harness.
//
// The transactional templates (registry.ts) render to HTML from TypeScript —
// there's no route that renders them for a human. This script
// renders every template with representative sample vars so you can review the
// real output, and can test-send any one of them through Resend.
//
// Review all templates in a browser (writes HTML to apps/api/.email-preview/):
//   pnpm --filter @concert-crawl/api email:preview
//
// Test-send one template to yourself (needs RESEND_API_KEY in the shell):
//   RESEND_API_KEY=re_... pnpm --filter @concert-crawl/api email:preview -- \
//     --send you@example.com --only spotify_digest
//
// Omit --only with --send to send the whole set. This is a dev tool: it is not
// imported by the app and never runs in prod.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resend } from 'resend';
import { getTemplateRenderer } from './registry.js';
import type {
  EmailTemplateVars,
  RegisteredEmailTemplateKey,
  RenderedEmail,
} from './types.js';

const FROM = 'Concert Crawl <hello@concertcrawl.app>';
const REPLY_TO = 'support@concertcrawl.app';
// Anchor output to the api package dir (../../ from src/emails or dist/emails),
// not process.cwd(), so previews always land in apps/api/.email-preview/ —
// which is what .gitignore covers — regardless of where the script is run from.
const OUTPUT_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../.email-preview',
);

// One representative vars set per template, based on the fixtures in
// src/emails/templates/templates.test.ts so the preview closely tracks what the
// suite asserts.
// Exhaustive (non-optional) by design: adding a new RegisteredEmailTemplateKey breaks
// this at compile time until its sample vars are supplied here, so the harness
// can never silently drop a template.
const sampleVars: {
  [K in RegisteredEmailTemplateKey]: EmailTemplateVars[K];
} = {
  feedback_reply: {
    senderName: 'Hugh',
    reply:
      'Thanks Mira, found it. Directions opened the wrong maps link on iPhone. Fixed in tonight’s update, so it should work tomorrow.',
    message:
      'Tapped Directions on the Vince Staples page and nothing happened. Tried twice.',
    messageSentAt: new Date('2026-11-09T04:14:00Z'),
  },
  invite_code: {
    code: 'BETA-7KQ2-M9XD',
    email: 'sam@example.com',
    expiresAt: new Date('2026-12-01T19:00:00Z'),
    venueCount: 21,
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
    ],
    tastePicks: [],
    unsubscribeUrl: null,
  },
};

// Reads the value after a flag, failing fast if it's missing or is itself
// another flag — otherwise `--send --only x` would silently send to nobody and
// `--only` at the end would silently fall back to the whole set.
const readFlagValue = (argv: string[], idx: number, flag: string): string => {
  const value = argv[idx + 1];
  if (value === undefined || value.startsWith('--')) {
    process.stderr.write(`${flag} requires a value.\n`);
    process.exit(1);
  }
  return value;
};

const parseArgs = (
  argv: string[],
): { sendTo: string | null; only: string | null } => {
  let sendTo: string | null = null;
  let only: string | null = null;
  for (let idx = 0; idx < argv.length; idx += 1) {
    if (argv[idx] === '--send') sendTo = readFlagValue(argv, idx, '--send');
    if (argv[idx] === '--only') only = readFlagValue(argv, idx, '--only');
  }
  return { sendTo, only };
};

// Minimal HTML-entity escape for values interpolated into the index page —
// subjects can contain &, <, >, or quotes and would otherwise break the markup.
const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const renderOne = <K extends RegisteredEmailTemplateKey>(
  templateKey: K,
): RenderedEmail | null => {
  const renderer = getTemplateRenderer(templateKey);
  if (renderer === null) return null;
  return renderer(sampleVars[templateKey]);
};

const writePreviews = (keys: RegisteredEmailTemplateKey[]): void => {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  const indexRows: string[] = [];
  for (const templateKey of keys) {
    const rendered = renderOne(templateKey);
    if (rendered === null) {
      process.stderr.write(
        `No renderer registered for ${templateKey} in registry.ts — skipped.\n`,
      );
      process.exitCode = 1;
      continue;
    }
    const fileName = `${templateKey}.html`;
    writeFileSync(join(OUTPUT_DIR, fileName), rendered.html, 'utf8');
    indexRows.push(
      `<li><a href="./${encodeURIComponent(fileName)}">${escapeHtml(templateKey)}</a> — <em>${escapeHtml(rendered.subject)}</em></li>`,
    );
  }
  writeFileSync(
    join(OUTPUT_DIR, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Email previews</title><h1>Concert Crawl — email previews</h1><ul>${indexRows.join('')}</ul>`,
    'utf8',
  );
  process.stdout.write(
    `Rendered ${indexRows.length} templates → ${OUTPUT_DIR}\nOpen ${join(OUTPUT_DIR, 'index.html')} in a browser.\n`,
  );
};

const sendPreviews = async (
  keys: RegisteredEmailTemplateKey[],
  sendTo: string,
): Promise<void> => {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    process.stderr.write('RESEND_API_KEY not set — cannot test-send.\n');
    process.exitCode = 1;
    return;
  }
  const resend = new Resend(apiKey);
  for (const templateKey of keys) {
    const rendered = renderOne(templateKey);
    if (rendered === null) {
      process.stderr.write(
        `No renderer registered for ${templateKey} in registry.ts — skipped.\n`,
      );
      process.exitCode = 1;
      continue;
    }
    try {
      const response = await resend.emails.send({
        from: FROM,
        replyTo: REPLY_TO,
        to: sendTo,
        subject: `[preview] ${rendered.subject}`,
        html: rendered.html,
        text: rendered.text,
      });
      if (response.error) {
        process.stderr.write(
          `${templateKey}: Resend rejected — ${JSON.stringify(response.error)}\n`,
        );
        process.exitCode = 1;
        continue;
      }
      process.stdout.write(`${templateKey}: sent → ${sendTo}\n`);
    } catch (err) {
      process.stderr.write(`${templateKey}: send threw — ${String(err)}\n`);
      process.exitCode = 1;
    }
  }
};

const main = async (): Promise<void> => {
  const { sendTo, only } = parseArgs(process.argv.slice(2));
  const allKeys = Object.keys(sampleVars) as RegisteredEmailTemplateKey[];
  const keys =
    only === null
      ? allKeys
      : allKeys.filter((templateKey) => templateKey === only);
  if (keys.length === 0) {
    process.stderr.write(
      `Unknown --only template "${only}". Known: ${allKeys.join(', ')}\n`,
    );
    process.exitCode = 1;
    return;
  }
  if (sendTo !== null) {
    await sendPreviews(keys, sendTo);
  } else {
    writePreviews(keys);
  }
};

void main();
