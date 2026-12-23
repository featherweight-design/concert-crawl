// apps/api/src/emails/types.ts
//
// Template module contract (eng infra spec Part 2 §4.2) + the per-template
// vars shapes derived from the #783 design brief's variable lists.

import type { EmailTemplateKey } from '@concert-crawl/db';
import type { GenreBucket } from '@concert-crawl/types';

export interface RenderedEmail {
  subject: string;
  preheader: string;
  html: string;
  text: string;
}

export type TemplateRenderer<Vars> = (vars: Vars) => RenderedEmail;

// The templates that still have a sender. EMAIL_TEMPLATE_KEYS in
// @concert-crawl/db keeps the retired billing and lifecycle keys because
// email_template_config and email_send_log rows still carry them (no
// migration); the render and send side is typed against this narrower set,
// so a send for a retired template no longer typechecks. Retired 2026-11-10
// with the go-free ruling: welcome, receipts, dunning, card-expiry,
// cancellation, gift-ending and win-back.
export type LiveEmailTemplateKey = Extract<
  EmailTemplateKey,
  'spotify_digest' | 'feedback_reply'
>;

// Every template with a renderer. invite_code renders through the registry
// for previews, fixtures and tests, but it is not an EmailTemplateKey: the
// recipient has no account, so sendInviteCodeEmail sends it directly and it
// never enters email_send_log or email_template_config (no migration).
export type RegisteredEmailTemplateKey = LiveEmailTemplateKey | 'invite_code';

// Nullable fields are vars a trigger cannot always derive — templates own the
// fallback copy.
export interface EmailTemplateVars {
  feedback_reply: {
    // The admin's first name; null signs the reply as Concert Crawl.
    senderName: string | null;
    // The reply in the admin's words, line breaks kept.
    reply: string;
    // What the fan wrote, and when.
    message: string;
    messageSentAt: Date;
  };
  invite_code: {
    code: string;
    // The address the admin typed; the footer names it.
    email: string;
    // The code's expiry, printed on the ticket in Denver time; null is
    // "No expiry".
    expiresAt: Date | null;
    // Live venues at send time, for the lede's "N Denver venues".
    venueCount: number;
  };
  spotify_digest: {
    // The window as the kicker prints it ('Nov 16–22').
    weekLabel: string;
    // All of the week's matched shows — the template features the first 5 and
    // collapses the rest into "+N more this week". Empty = zero-week variant.
    shows: DigestEmailShow[];
    // Up to 2 taste-based picks shown ONLY on zero weeks (design lock: the
    // email always earns its open).
    tastePicks: DigestEmailShow[];
    // Signed one-click opt-out (#763 §8.2). Null when EMAIL_UNSUBSCRIBE_SECRET
    // is unset — the footer then falls back to the Settings link.
    unsubscribeUrl: string | null;
  };
}

// One digest show row (#763 spec §8.2, design mock digest-email.jsx). Labels
// arrive pre-formatted — the job owns Denver-timezone date and price display.
export interface DigestEmailShow {
  artist: string;
  tourName: string | null;
  venue: string;
  // 'Tue, Nov 17'
  dateLabel: string;
  // '8 PM' / '7:30 PM'; null when the venue lists no time.
  timeLabel: string | null;
  priceLabel: string | null;
  url: string;
  // Photo for the row; null renders a genre tile with the artist's initial.
  imageUrl: string | null;
  // Colors the row's edge, ring and tile; null reads as a neutral.
  genreBucket: GenreBucket | null;
  // The recipient is Watching this show.
  watching: boolean;
  // A fan-reported, promoted sold-out (isSoldOutForFansSql).
  soldOut: boolean;
}
