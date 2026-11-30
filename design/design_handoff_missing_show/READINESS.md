# Readiness Review — Missing a show?

**Verdict:** 🟡 Yellow
**Audited:** 2026-11-30
**Related ticket(s):** none named (README names no issue; the older "missing events" crawl work is a different thing, see Data contract)
**Plan PR target:** TBD

## Summary

Buildable as drawn, with no Design round-trip. The handoff is unusually complete: 30 boards cover every entry point, the form, every state, signed-out, duplicate and the admin panel, and they were captured from the live components, so the surrounding chrome is true to today. The size is in the backend, not the screens. Nothing structured exists for a missing show: `feedback` has only `message` and a free `metadata` blob, the fan category list is a closed enum with no show kind, and today's Suggest a venue packs its fields into the message text. The plan must add a `missing_show` category (expand-only enum migration), a validated structured payload, a server-side duplicate check, repeat-report grouping, a "Done by itself" matcher and an admin Add a show prefill. The README names all five as "Eng" items but does not settle them. Nine clarifications follow, each settled by a drawn board or an existing pattern. Wording is draft and goes to copy-review; it is not a Design gap.

## Per-dimension findings

### 🗺️ Scope clarity

- ✅ Ten rulings each point at boards. Five "only Hugh can make" decisions are drawn on the recommendation, and none blocks the build.
- ✅ Non-goals are implicit but clear: no screenshot row, no GitHub button, no fan notification when a crawl finds the show, no guest sending.
- 🟡 The Eng list is three bullets, but the work is wider (clarifications 1 to 6). The plan must split it: the plan should name boundaries before implementation (API and schema; fan UI and entry points; admin; matcher), and likely land as 3 to 4 PRs, none stacked.

### 🎭 State coverage

- ✅ Form: empty, filled, errors, past date, prefill from search, picker, kind-chip path, 320, desktop 520 modal.
- ✅ Sending, failed with draft saved, sent, duplicate (phone, 320, desktop), signed-out (phone, desktop), admin (desktop, phone, chips, crawl-found).
- ✅ Entry points on phone for Browse end, Browse empty, Search empty (390 and 320), venue end and venue zero. Desktop for search and venue.
- 🟡 Loading and error for the venue picker list (🔸): not drawn. Take the picker's rows from the same venues list the venue filter uses, and its load and error states from the filter's (skeleton rows, then the live inline retry).
- 🟡 Duplicate board at the "No, it's a different show" step in flight (🔸): resend uses the Sending state, then Sent. No new board.
- 🟡 Admin phone has one board; the chips row on phone follows the existing rule that the phone draws no Venues chip (`feedback-list-rules.ts`), so the phone also gets no Shows chip (clarification 8).

### 🔌 Data contract

- 🟡 No structured storage exists. `packages/db/src/schema/social.ts` `feedback` has `category` (enum `feedback_category`), `message`, `metadata jsonb`. `FAN_FEEDBACK_CATEGORIES` (`packages/types/src/index.ts:348`) has no show kind and `feedbackSchema` in `apps/api/src/routes/feedback.ts` accepts only those. Suggest a venue stores its fields inside `message` (`venueMessage` in `FeedbackModal.tsx`). A show needs `venueId`, artist, date, link, so it cannot follow that precedent (clarification 1).
- 🟡 "Also told us" grouping, "Listed that night" and "The Dec 1 crawl listed it" need a queryable key (venue, date) and a matched event id. These are not in `metadata` today and cannot be derived from message text (clarification 2).
- 🟡 Duplicate match (README Eng item): `pg_trgm` exists (migration 0128), and `events` carry a venue and date, so a server check is feasible without new infrastructure. Threshold and normalization are unspecified (clarification 3).
- 🟡 "Done by itself" needs a status. `feedback_status` has `resolved` and Done is `issue_opened | resolved | archived`; `resolvedBy` is a Clerk id and is NULL for system closes, which the admin list must tolerate (clarification 4).
- 🟡 "Last crawl" exists as `venues.last_crawled_at`; "Only venues we check" has no named predicate (clarification 5).
- 🟡 Rate limit per account is open. The route already limits `feedback:{userId}` at 10 per hour (`feedback.ts`).
- ✅ Admin audit already covers feedback status changes (`ctx.set('auditActorId', ...)` in `admin/feedback.ts`); Add a show exists (`components/admin/events/add/`, `add-show-api.ts`).
- ✅ Migration: expand-only (a `ALTER TYPE ... ADD VALUE` plus, if chosen, nothing else). Next free number after 0135 (check the lane that owns 0136).

### 🧱 Codebase fit

- ✅ Every live component the README names exists: `FeedbackModal` (`consumer/feedback/`), `EventsList`, `SearchEmptyState`, `SearchTypedBody`, `IntentCard` (`components/auth/flow/`), admin `FeedbackItemView`, `EmptyStateSecondary` and `secondaryCta` usage, `VenuePicker` for admin.
- 🟡 The feedback draft (`lib/feedback-draft.ts`) stores a category from `FAN_FEEDBACK_CATEGORIES` plus message and venue fields. A show draft (venue, artist, date, link) needs new fields and the type guard widened, or a restored draft is dropped as corrupt. This is the same draft that "restored draft" past-date state depends on (clarification 6).
- 🟡 Sign-in intent: `decodeIntent` (`lib/auth/intent.ts`) accepts only `watch:<uuid>` and `follow:<slug>`, and `IntentSubject` has `show`, `artist`, `page`, `generic`. The new card needs a `missing-show:<venueSlug or id>` intent, a new `IntentSubject` kind and a way to reopen the sheet on return. This is build work on a drawn card, not a missing screen (clarification 7).
- 🟡 Admin kind chips are `bugs | ideas | venues` counts (`admin/feedback.ts` response, `feedback-list-rules.ts`); Shows adds a fourth count and the MISSING SHOW label (clarification 8).
- 🟡 Vocabulary: the handoff copy uses none of the locked-out words, and "Open the show" and "Listed that night" are fine. Copy-review items: check the em-dash rule on "Thanks. We got it." (clean) and any mono "That's every show we have" line (a possible overreach claim, since the crawl does not guarantee "every"). Not Design.
- ✅ Tokens and motion: boards were captured from the live CSS, so no new token. No new keyframes drawn.
- ✅ Copy goes into `consumer/feedback` and entry-point `definitions/copy.ts` files; the lint rule enforces it.

### ♿ Cross-cutting

- ✅ Focus moves to the first invalid field, Send is never disabled, `FieldError` is live. 44px fields, 16px on phone to avoid iOS zoom.
- 🟡 Native date input from today (`min`): needs the Mountain Time "today", not the browser's UTC or device date (conventions: store UTC, display Mountain). Decide in the plan (clarification 9).
- 🟡 Link field is fan-supplied and shown to admins as a link. Reuse `isSafeHttpUrl` (`apps/web/src/lib/is-safe-http-url.ts`) at the API with a Zod `url` check, render with `rel="noopener noreferrer"`, show host only. **Crawl ethics:** the link and the report must never trigger a fetch. The admin Add a show prefill must not auto-fetch the link, and "Done by itself" matches against events the normal crawl already inserted. Nothing may queue a crawl from a fan report. The plan states this as an invariant with a test.
- 🟡 Analytics: the handoff draws no events. If any are wanted they must be entries in the closed typed registry (the `fwd:analytics` pattern), with no free text, venue name or artist text as a property. Default: none in v1.
- 🟡 Privacy: the report stores the reporter id, as feedback does; USER_DATA_REGISTRY already anonymizes feedback on account delete, so a structured payload column must be covered the same way. "Also told us" shows other reporters' names to admins only.

### ⏰ Drift from reality

- ✅ Handoff round 2 was drawn on the deployed app, so the shell, EmptyState and venue page are current.
- ✅ `design_handoff_admin_redesign/addendum-3/boards/02-suggest-a-venue` exists and is the cited precedent.
- 🟡 The account menu entry lives in `consumer/user-menu/UserMenu.tsx` (Send feedback opens `FeedbackModal`); the "Missing a show" chip is inside the modal, so no menu change is needed. The handoff does not mention whether signed-out guests see any feedback menu entry; today the modal sits behind sign-in (`isSignedIn`), so the signed-out path is entry points only, as drawn.
- 🟡 Does a "Browse end" state exist today? `EventsList` has Load more; the "end of the list" line is new and shows only when there is no Load more and the filter is not empty (clarification 9 covers the filtered case with the Crickets card).
- ✅ No conflict with the recent copy editor, userMenu, entitlements or tier work: the flow has no tier gate.

### 📝 Decision log

- ✅ Rulings 1 to 10 are locked as drawn; five Hugh decisions are marked as drawn on recommendation, with their alternatives named.
- 🟡 Tentative items that touch the build: "members only" and "also a kind in Send feedback" change routing if Hugh flips them. Build the entry-point link and the chip as separate wiring so either is a one-component removal.
- 🟡 No ticket is named and the plan should not file one (backlog rule); the plan PR records "none named".

## Gaps requiring a Design round-trip

None.

## Eng-side clarifications

1. **Storage.** Add `missing_show` to `feedback_category` (expand-only `ADD VALUE`), add it to `FEEDBACK_CATEGORIES` and `FAN_FEEDBACK_CATEGORIES`, and extend `feedbackSchema` with a Zod-validated `show` object in `metadata` (`venueId` uuid, `artist` trimmed max 200, `eventDate` `YYYY-MM-DD`, `link` optional via `isSafeHttpUrl`). `message` holds the optional note. Do not pack fields into `message` as Suggest a venue does. An enum value cannot be used in the same migration transaction that adds it; keep the migration to the `ADD VALUE`.
2. **Grouping and matching key.** Index or derive a (`venueId`, `eventDate`) key for grouping repeat reports and for Done-by-itself. Prefer a generated or indexed expression on `metadata` over a new table (KISS); revisit a column only if a query needs it. Group by that key plus fuzzy artist for "Also told us".
3. **Duplicate match.** On Send, the API checks events at that venue on that date with `pg_trgm` `similarity` on the normalized headliner and bill names; the threshold is a constant in the plan, tuned on staging data. A match returns a 200 with the matched event id and a `duplicate` flag instead of storing; "No, it's a different show" resends with `forceNearMatch: true`, stored with a `nearMatchOf` event id so admin sees the flag. The rate limit applies to both sends.
4. **Done by itself.** Run the matcher at the end of each crawl for the venue (not on every event insert), since the crawl already has the venue's inserted events in hand and it keeps work off the hot path. Set `resolved`, `resolvedAt`, `resolvedBy` NULL, and store the event id and crawl date in `metadata` for "The Dec 1 crawl listed it". The admin list and `kindOf` must tolerate NULL `resolvedBy` on a Done item. Reopen clears them as today.
5. **"Venues we check".** Picker lists venues with `active = true`, published (`publishedAt` not null) and not hidden. A crawl-paused venue stays pickable (the venue stays published). Server enforces the same predicate and rejects others with 422, since a stale draft could carry an unlisted venue.
6. **Draft.** Widen `FeedbackDraft` and its guard in `lib/feedback-draft.ts` for the show fields, keyed per user as today. A restored draft with a past date shows "That date has passed." as drawn.
7. **Signed-out intent.** Add a `missing-show:<venueId>` intent to `decodeIntent`, an `IntentSubject` kind for the card, and reopen the sheet on return from the return path's query (the `watch` intent replay is the pattern). Without a venue, use the generic card.
8. **Admin chips and phone.** Add `shows` to the kind counts and the `kind=shows` filter. Per the existing rule, the phone draws no Shows chip, matching `admin-missing-show-m`. Add a MISSING SHOW label in the warning tone. Add a show opens `add-show-api` prefilled with venue, artist and date, and never fetches the link.
9. **Dates and the end-of-list line.** `min` and the past-date check use Mountain Time today, compared as a calendar day server-side too. The "That's every show we have" line and link show only at the end of an unfiltered or non-empty list; a filtered-to-nothing list uses the Crickets `secondaryCta`, as drawn.

## Decisions inherited

- Members only; also a kind in Send feedback; upcoming dates only; only venues we check; Done by itself with the fan not told. All drawn on the recommendation, none locked by Hugh yet (README "Decisions only Hugh can make").
- Entry points are the dashed secondary link, never a main action (ruling 1).
- Send is never disabled; the live `FieldError` pattern; no screenshot row (rulings 3 and 5).
- All new wording is draft and goes through `copy-review`.
- No GitHub button on this kind in admin (ruling 9).
