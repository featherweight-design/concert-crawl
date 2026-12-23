import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  doublePrecision,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const extractionStrategyEnum = pgEnum('extraction_strategy', [
  'structured_data',
  'llm',
  'manual',
]);

export const crawlWaitUntilEnum = pgEnum('crawl_wait_until', [
  'networkidle',
  'load',
  'domcontentloaded',
]);

export const ticketVendorEnum = pgEnum('ticket_vendor', [
  'axs',
  'ticketmaster',
  'seatgeek',
  'dice',
  'eventbrite',
  'venue_box_office',
  'unknown',
]);

export const apiProviderEnum = pgEnum('api_provider', ['venuepilot']);

// The setting a venue's hero art draws (admin redesign 3c).
export const heroSettingEnum = pgEnum('hero_setting', [
  'street',
  'outdoor',
  'arena',
  'theater',
  'club',
  'gallery',
]);

export const venues = pgTable(
  'venues',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    // Optional admin-set short name (B+ addendum 4, item 4). For the narrow
    // tiles (the Where tiles and the Venues collected grid; a6's tile PR wires
    // them, none reads it yet), which fall back to `name` under a 2-line clamp when NULL, and
    // by the first-timer guide's venueShortName, which prefers it over its
    // name heuristic. Other surfaces show `name`.
    shortName: text('short_name'),
    slug: text('slug').notNull().unique(),
    websiteUrl: text('website_url').notNull(),
    city: text('city').notNull().default('Denver'),
    timezone: text('timezone').notNull().default('America/Denver'),
    active: boolean('active').notNull().default(true),
    verified: boolean('verified').notNull().default(true),
    verifiedBy: text('verified_by'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    lastCrawledAt: timestamp('last_crawled_at', { withTimezone: true }),
    crawlNotes: text('crawl_notes'),
    crawlDelayMs: integer('crawl_delay_ms').notNull().default(3000),
    robotsTxtAllowed: boolean('robots_txt_allowed'),
    robotsTxtCheckedAt: timestamp('robots_txt_checked_at', {
      withTimezone: true,
    }),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    blockedAt: timestamp('blocked_at', { withTimezone: true }),
    // Set by an admin to stop crawling a venue while keeping its shows published:
    // a venue that asked us to stop, or one whose source we may not use yet.
    // Unlike blockedAt, which the crawler sets on a 403/429 and a manual trigger
    // clears, nothing but the admin resume action clears this, and every crawl
    // path refuses a paused venue, manual triggers included.
    crawlPausedAt: timestamp('crawl_paused_at', { withTimezone: true }),
    // Why an admin paused the crawl, and when it resumes by itself. Explanations
    // only: crawl_paused_at stays the switch every crawl path reads. A crawler
    // auto-pause sets none of these. crawl_resume_on is a Mountain Time calendar
    // date; a job resumes the venue before that morning's 3 AM crawl. NULL means
    // it waits for an admin ("When I say").
    crawlPauseReason: text('crawl_pause_reason'),
    crawlPauseNote: text('crawl_pause_note'),
    crawlResumeOn: date('crawl_resume_on', { mode: 'string' }),
    // Set by the admin removal action (a venue asked us to take its data down).
    // Such a venue is also inactive and crawl-paused; this marker additionally
    // takes its PAST shows off artist pages and search, which deactivation alone
    // keeps (#1299). Activating the venue clears it.
    removedAt: timestamp('removed_at', { withTimezone: true }),
    // Who paused the crawl (an admin's user id); NULL for a crawler auto-pause.
    crawlPausedBy: text('crawl_paused_by'),
    // Why, when and by whom a venue was hidden from the site (3a). Explanations
    // only: `active` stays the switch. NULL on a venue hidden before these
    // existed, or never hidden; showing it again clears them.
    hiddenAt: timestamp('hidden_at', { withTimezone: true }),
    hiddenBy: text('hidden_by'),
    hiddenReason: text('hidden_reason'),
    hiddenNote: text('hidden_note'),
    // When the venue went live (3c). NULL means a draft. Migration 0116
    // backfilled every venue that existed then to created_at. Every writer
    // that creates a live venue (the admin create route, the seed) stamps it,
    // so a NULL is only ever a draft the 3c draft flow made.
    wentLiveAt: timestamp('went_live_at', { withTimezone: true }),
    // When we last asked the venue for permission to crawl (Ask the venue,
    // with its 14-day reminder).
    permissionAskedAt: timestamp('permission_asked_at', { withTimezone: true }),
    heroSetting: heroSettingEnum('hero_setting'),
    glyphSvg: text('glyph_svg'),
    lastEventCountAlertAt: timestamp('last_event_count_alert_at', {
      withTimezone: true,
    }),
    // Cooldown marker for the capped-catalogue alert (#1185). Separate from
    // lastEventCountAlertAt so a went-dark incident can't silence a ceiling
    // alert, or vice versa — the two describe different failures and an
    // operator needs to hear about both.
    lastEventCeilingAlertAt: timestamp('last_event_ceiling_alert_at', {
      withTimezone: true,
    }),
    // Cooldown marker for the CTA URL-coverage alert. Its own column for the
    // same reason as the ceiling marker above: a venue can be simultaneously
    // capped and serving homepage-only ticket links, and silencing one because
    // the other fired would hide a live consumer-facing defect.
    lastUrlCoverageAlertAt: timestamp('last_url_coverage_alert_at', {
      withTimezone: true,
    }),
    // When the upcoming catalogue was last FULLY covered — every visible
    // upcoming event carrying a ticket or event URL. Distinct from the cooldown
    // marker above, which records when a gap was DETECTED: the two diverge by
    // however long the venue went uncrawled before the alert fired, and the
    // triage panel needs the completeness date to say "last fully covered
    // Jul 12" (#1266).
    lastUrlCoverageOkAt: timestamp('last_url_coverage_ok_at', {
      withTimezone: true,
    }),
    // Per-platform fetcher dispatch (#623). When set, the crawler routes
    // this venue to a platform-specific fetcher (e.g. AEG's JSON blob)
    // instead of the HTML → JSON-LD → LLM cascade. The platform value is
    // validated by Zod at the application layer (intentionally not a
    // Postgres enum, to avoid the ALTER TYPE pain when we add more
    // platforms in follow-up PRs).
    platform: text('platform').$type<
      'aeg' | 'livenation' | 'detail-page' | null
    >(),
    platformVenueId: text('platform_venue_id'),
    extractionStrategy: extractionStrategyEnum('extraction_strategy'),
    crawlWaitUntil: crawlWaitUntilEnum('crawl_wait_until')
      .notNull()
      .default('networkidle'),
    crawlWaitForSelector: text('crawl_wait_for_selector'),
    crawlMode: varchar('crawl_mode', { length: 10 }).$type<
      'http' | 'browser'
    >(),
    // Who set crawl_mode: 'admin' by hand, 'auto' on the crawler's first pick.
    // NULL = not recorded (rows before 0123, or mode cleared); read as Automatic.
    crawlModeSource: text('crawl_mode_source').$type<'admin' | 'auto'>(),
    address: text('address'),
    capacity: integer('capacity'),
    venueType: text('venue_type'),
    about: text('about'),
    neighborhood: text('neighborhood'),
    // #764 first-timer guide. The insider tip is 1:1 with the venue and renders
    // with its own treatment (it LEADS the guide) — it is not a chip, so it
    // lives here rather than in venue_guide_chips.
    insiderTip: text('insider_tip'),
    // Draft vs. live. NULL = never published, and the consumer endpoint serves
    // `guide: null` until the publish gate sets this.
    guidePublishedAt: timestamp('guide_published_at', { withTimezone: true }),
    featured: boolean('featured').notNull().default(false),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    contactEmail: text('contact_email'),
    priceUrl: text('price_url'),
    ticketVendor: ticketVendorEnum('ticket_vendor'),
    apiProvider: apiProviderEnum('api_provider'),
    apiAccountId: text('api_account_id'),
    debugCaptureHtml: boolean('debug_capture_html').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'venues_crawl_pause_reason_check',
      sql`${table.crawlPauseReason} IS NULL OR ${table.crawlPauseReason} IN ('waiting_on_permission', 'off_season', 'site_broken_or_moved', 'other')`,
    ),
    check(
      'venues_crawl_mode_source_check',
      sql`${table.crawlModeSource} IS NULL OR ${table.crawlModeSource} IN ('admin', 'auto')`,
    ),
    check(
      'venues_hidden_reason_check',
      sql`${table.hiddenReason} IS NULL OR ${table.hiddenReason} IN ('venue_closed', 'not_music_venue', 'other')`,
    ),
  ],
);

export type Venue = typeof venues.$inferSelect;
export type NewVenue = typeof venues.$inferInsert;
