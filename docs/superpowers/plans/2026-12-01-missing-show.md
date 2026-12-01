# Missing a show? (build plan): fan report flow and admin review

**Brief.** A fan tells us about a show at a venue we already check that is not listed. Design's handoff `design/design_handoff_missing_show/` draws the entry points, the form, every state, signed-out, duplicate and the admin panel. READINESS is Yellow (`READINESS.md`, #967), with no Design gaps and nine eng clarifications, all recorded below as decisions. Hugh ranked this work to start (via the orchestrator, 2026-12-01).

## Open for Hugh (planned on the recommendation, Hugh may override)

The README's five "decisions only Hugh can make" are drawn on the recommendation and none is ruled yet. Each is built so flipping it is one small removal.

1. **Members only.** Default, Hugh may override. Feedback already posts to a members-only endpoint. Override: let guests send; that needs an anonymous-safe endpoint and a rate limit by IP, so it is a new piece, not a flag.
2. **Also a kind in Send feedback.** Default, Hugh may override. The chip is wired separately from the entry-point links, so removing it is one component.
3. **Upcoming dates only.** Default.
4. **Only venues we check.** Default; anything else goes to Suggest a venue.
5. **Done by itself, the fan is not told.** Default, Hugh may override.

## What exists (read from `origin/main` at a228f75b2)

- `feedback` (`packages/db/src/schema/social.ts`) has `category` (enum `feedback_category`), `message` and `metadata jsonb`. `FAN_FEEDBACK_CATEGORIES` (`packages/types/src/index.ts`) has no show kind and `feedbackSchema` in `apps/api/src/routes/feedback.ts` accepts only those. Suggest a venue packs its fields into `message` (`venueMessage` in `FeedbackModal.tsx`). The route limits `feedback:{userId}` at 10 per hour.
- Admin `apps/api/src/routes/admin/feedback.ts` audits status changes; the list has `bugs | ideas | venues` chips (`feedback-list-rules.ts`) and no phone Venues chip. `FeedbackItemView`, `FeedbackRow`, `FeedbackView` live in `components/admin/feedback/`. Add a show lives in `components/admin/events/add/` (`add-show-api.ts`, `VenuePicker.tsx`).
- Fan: `consumer/feedback/FeedbackModal.tsx` (sheet on phone, 520 modal on desktop), `consumer/events-list/EventsList.tsx`, `consumer/search/SearchEmptyState.tsx`, `EmptyStateSecondary` and the `secondaryCta` slot, `consumer/user-menu/UserMenu.tsx`. `lib/feedback-draft.ts` stores the draft. `lib/auth/intent.ts` accepts only `watch:<uuid>` and `follow:<slug>`; `lib/auth/intent-subject.ts` has `show | artist | page | generic`; `components/auth/flow/IntentCard.tsx` draws the card.
- `pg_trgm` is enabled (migration 0128). `venues.last_crawled_at` exists. The latest migration on `main` is `0135_events_bill_merged_names.sql`; **0136 belongs to lane a6 (series) and this plan's enum migration is 0137, reserved.**

## Decisions (the nine clarifications)

1. **Storage.** Add `missing_show` to `feedback_category` as a standalone expand-only `ADD VALUE` (migration 0137, nothing else in the file, since a new enum value cannot be used in the transaction that adds it). Add it to `FEEDBACK_CATEGORIES` and `FAN_FEEDBACK_CATEGORIES`. Extend `feedbackSchema` with a Zod-validated `show` object stored in `metadata`: `venueId` uuid, `artist` trimmed max 200, `eventDate` `YYYY-MM-DD`, `link` optional through `isSafeHttpUrl` plus a Zod `url`. `message` holds the optional note. Nothing is packed into `message`.
2. **Grouping key.** An expression index on `metadata` for (`venueId`, `eventDate`) groups repeat reports and drives Done by itself; no new table and no column unless a query proves it needs one. "Also told us" groups by that key plus a fuzzy artist match, and shows other reporters to admins only.
3. **Duplicate check on Send.** Server side: events at that venue on that date, `pg_trgm` `similarity` on the normalized headliner and bill names, the threshold one constant tuned on staging data. A match returns 200 with the matched event id and a `duplicate` flag and stores nothing. "No, it's a different show" resends with `forceNearMatch: true`; the row is stored with a `nearMatchOf` event id so admin sees the flag. The rate limit counts both sends.
4. **Done by itself.** A matcher runs at the end of each crawl for that venue (not on event insert): it compares open `missing_show` items at the venue to the events the crawl just inserted. A hit sets `resolved`, `resolvedAt`, `resolvedBy` NULL, and stores the event id and crawl date in `metadata` for "The Dec 1 crawl listed it". The admin list and `kindOf` tolerate a NULL `resolvedBy` on a Done item. Reopen clears them as today. The fan is not told (default 5).
5. **"Venues we check".** Active, published and not hidden. A crawl-paused venue stays pickable (it stays published). The server enforces the same predicate and answers 422 to anything else, since a stale draft may carry an unlisted venue.
6. **Draft.** Widen `FeedbackDraft` and its type guard in `lib/feedback-draft.ts` with the show fields, keyed per user as today. A restored draft with a past date shows "That date has passed." as drawn.
7. **Signed-out intent.** Add a `missing-show:<venueId>` intent to `decodeIntent`, an `IntentSubject` kind for the card, and reopen the sheet on return, with the `watch` intent replay as the pattern. With no venue it uses the generic card.
8. **Admin chips.** Add `shows` to the kind counts and a `kind=shows` filter. The phone draws no Shows chip (the existing no-Venues-chip rule; `admin-missing-show-m`). MISSING SHOW label in the warning tone. **Add the show** opens `add-show-api` prefilled with venue, artist and date and never fetches the link. No GitHub button on this kind.
9. **Dates and the end-of-list line.** The date input's `min` and the past-date check use Mountain Time today, validated as a calendar day server-side too. "That's every show we have" and the link show only at the end of an unfiltered or non-empty list; a filtered-to-nothing list uses the Crickets `secondaryCta`, as drawn.

Resolved from drawn patterns (🔸 for the Design review table): the venue picker takes its rows and its load and error states from the venue filter's list (skeleton rows, then the live inline retry); "No, it's a different show" in flight uses the live Sending state, then Sent; a signed-out guest on an entry point goes to sign-in with the venue carried.

## Invariants

- **A fan report never queues a crawl and never fetches a URL.** The link is stored and shown to admins as a link (host only, `rel="noopener noreferrer"`) and is never fetched; Add the show never auto-fetches it; Done by itself matches only events the normal crawl already inserted. A test asserts the report path imports no fetch or crawl-queue helper.
- No analytics events in v1. Any later one joins the closed typed registry with no free text (never an artist or venue name as a property).
- The structured payload is covered by `USER_DATA_REGISTRY` anonymization on account delete, as feedback is.
- Send is never disabled; the live `FieldError` pattern; focus moves to the first invalid field; no screenshot row; 44px fields, 16px on the phone.
- Locked vocabulary holds (Watching, Concerts, and the rest). Migrations are expand-only. No new feature switch.

## Copy (through `copy-review`, in each build PR)

All strings are draft. Consumer strings live in the feedback and entry-point `definitions/copy.ts` files (no em-dashes); admin strings in the admin copy file (exempt). Items copy-review must settle:

- **"That's every show we have"** may overclaim: the crawl does not guarantee every show. Candidate: a softer line that says what is listed. Copy-review decides.
- "Missing a show?", the one line under it, "Pick the venue.", "Tell us who's playing.", "Pick the date.", "That date has passed.", "That link doesn't look right.", "Helps us find it faster."
- Sent: "Thanks. We got it." plus the venue line ("We'll check {venue}'s calendar."). Duplicate: "We already have it", "Good news, it's listed.", Open the show, "No, it's a different show".
- The sign-in card: "Sign in to tell us about a show" and "We'll bring you back with {venue} picked."
- Admin: MISSING SHOW, Shows, Add the show, Mark done, Also told us, Listed that night, "The {date} crawl listed it".

## Route by viewport inventory

| Route / surface                    | State                                                                  | 390 | 320 | Desktop |
| ---------------------------------- | ---------------------------------------------------------------------- | --- | --- | ------- |
| `/browse`                          | end of list with the link; filtered-to-nothing Crickets `secondaryCta` | yes | yes | yes     |
| search page and ⌘K palette         | no results with the link, artist prefilled                             | yes | yes | yes     |
| `/venues/[slug]`                   | link under Upcoming; the zero-shows rail `secondaryCta`                | yes | yes | yes     |
| Send feedback sheet / modal        | empty, filled, errors, past date, prefill, picker, kind-chip path      | yes | yes | yes     |
| same                               | sending, failed with draft saved, sent, duplicate                      | yes | yes | yes     |
| sign-in page                       | the missing-show intent card; returns to the open sheet                | yes | yes | yes     |
| `/admin/feedback` list and panel   | MISSING SHOW item, Shows chip (desktop only), crawl-found Done          | yes | n/a | yes     |

Sheets are `docs/superpowers/inventories/missing-show-consumer.json` and `missing-show-admin.json`, run per UI PR on the lane's dev server and again against staging after merge. They need a scratch venue with a listed show (for the duplicate case) and seeded feedback items. `check-shared.mjs` confirms every entry point imports the one link component and the one sheet.

## PR boundaries (named before any build; no stacked PRs)

Each PR branches from `main` after its prerequisite merges and stays under about 20 files and 800 lines; if one passes that, it splits at its own seam and this plan is updated first.

- **PR 1 (this plan):** docs only.
- **PR 2, data and API (about 14 files, under 750 lines): the migration path, flag for an Opus check.** Migration 0137 (`ADD VALUE` only) with its journal entry; `FEEDBACK_CATEGORIES` and `FAN_FEEDBACK_CATEGORIES`; the Zod `show` payload; the venue predicate and the Mountain Time date check server-side; the duplicate check and `forceNearMatch`; the grouping index and key; `USER_DATA_REGISTRY` coverage; integration tests including the never-fetch invariant. Risky (DB, migration, an API route): `/code-review medium` plus the risk-checklist pass, `## Claude review` and `## Copilot off`. No UI.
- **PR 3, fan form and states (about 16 files, under 800 lines).** `FeedbackModal` show kind and chip, the venue picker step, fields and validation, `feedback-draft.ts`, sending, failed, sent and duplicate states, the `missing-show` sign-in intent and card, copy. Needs PR 2. Carries `## Design review` and the consumer contact sheet.
- **PR 4, entry points (about 10 files, under 500 lines).** The dashed link at Browse end and the Crickets `secondaryCta`, search no-results (page and ⌘K), the venue page and its zero-shows rail, copy. Needs PR 3. Carries `## Design review` and the contact sheet.
- **PR 5, admin (about 12 files, under 600 lines).** MISSING SHOW label, the Shows count and filter, the panel fields, Also told us, Add the show prefill, copy. Needs PR 2. Independent of PR 3 and PR 4. Carries `## Design review` and the admin contact sheet.
- **PR 6, Done by itself (about 6 files, under 400 lines).** The end-of-crawl matcher in the crawl path, the metadata write, admin tolerance for a NULL `resolvedBy` and the "The {date} crawl listed it" line. Needs PR 2 and PR 5. It touches the crawl path, so it is risky: full review plus the checklist, and a test that the matcher never queues a crawl or fetches.

Order: PR 2 first; then PR 3 and PR 5 in either order; PR 4 after PR 3; PR 6 last.

## Per-PR acceptance

UI PRs carry `## Design review` (a row per drawn property, 🔸 for details resolved from a drawn pattern, none resolving itself on a UI difference), the contact sheet at phone and desktop, typecheck and lint, and `## Claude review` with `## Copilot off`. After each merge, staging is checked read-only and the commit staging ran is named. At feature close, a walk against the README brief (feature-acceptance).

## Stop-and-report triggers

A real Design gap or a product call: stop that piece and report to the orchestrator with a recommendation. A flip of any open decision from Hugh changes only the piece named above.

## Out of scope

Series (separate plan), the Save-bar bug, a fan notification when a crawl finds the show, guest sending, any GitHub issue creation for this kind, and any new vocabulary.

## Next

Merge this plan, then wait for the orchestrator's go. PR 2 (`feat/missing-show-data`) branches from fresh `origin/main` and takes migration 0137.
