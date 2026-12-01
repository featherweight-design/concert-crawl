# Readiness Review — Recurring series

**Verdict:** 🟡 Yellow
**Audited:** 2026-12-01
**Related ticket(s):** none named
**Plan PR target:** TBD

## Summary

Buildable as drawn, with no Design round-trip. The handoff reuses a mechanism that already exists: `not_an_artist` sets `hidden`, and every public artist surface already reads `hidden` (search both scopes, `/v1/artists/suggestions`, the sitemap catalog, artist info, follows, the artist detail route). A `series` verdict that sets `hidden` therefore drops the row from search, the Follow rails, the onboarding picker and the sitemap with almost no new query work. The real work is elsewhere: a `series` object on event payloads (no weekday or series concept exists in the API today), a "More nights" endpoint (the existing `/v1/events/:id/related` is same-venue and capped at 3), the Mountain Time weekday rule, the redirect (the artist route 404s hidden rows today), the "Looks like a series" computation and its home, and the admin tab, count and verdict write. Eleven clarifications follow, each settled by a drawn board or an existing pattern. Two README decisions (2 and 3) are recommended, not ruled, and are inherited as open for Hugh. Wording is draft and goes to copy-review.

## Per-dimension findings

### 🗺️ Scope clarity

- ✅ Five rulings, each pointed at boards. Ruling 1 is Hugh's (2026-12-01). The non-goals are clear: no series page, no series Follow, no new vocabulary.
- 🟡 The Eng section is three bullets but covers schema, an event payload change, a new endpoint, a crawl-side computation, a redirect, the admin tab and the follows semantics. The plan names its split before implementation: (a) enum, verdict write, redirect and the artist-surface checks; (b) event `series` field, chip and More nights; (c) admin tab and suggestion. No stacked PRs.
- ✅ The prototype patch is not committed (README says so), so the boards are the spec, not code to port.

### 🎭 State coverage

- ✅ Drawn: Browse rows (phone, 320, desktop), event page with and without a guest (hero, More nights, swing), On this bill (guests only, phone and desktop), search (phone, 320, ⌘K), the Follow someone rail, admin To check (phone and desktop), the Series tab (phone and desktop).
- 🟡 🔸 More nights with only one other night: not drawn. The block renders with one row and the count reads "1 night" (the "1 show" count on More at is the pattern, `consumer/definitions/copy.ts`).
- 🟡 🔸 Zero other nights (a single listed night): hide the block, as More at hides on `related.length > 0` (`PublicEventDetail.tsx:325`). The chip stays: the label falls back to "Series" because one date has no shared weekday to claim (clarification 3).
- 🟡 🔸 A series whose weekday varies: the label is "Series" per ruling 2. The row's repeat-mark chip is drawn only with a weekday, so the plan takes the same chip with the plain label. The "A recurring night, Fridays" caption on the More nights rows becomes "A recurring night" with no weekday.
- 🟡 🔸 Loading and error for More nights: not drawn. Follow the Event page's existing "More at" block, which renders nothing until `related` arrives and nothing on error (SSR props, not a client fetch). Same here.
- 🟡 🔸 The More nights list length: the boards show 2 rows for BASS BINGO (admin says 5 nights) and 3 rows for Swing Nights (admin says 6). A cap exists but is not stated, and "N nights" counts the cap, not the total. The plan picks a cap (the related endpoint's 3 is the nearest pattern, so More nights follows it) and the count reads the nights shown, with no "see all" in v1 (clarification 4).
- 🟡 🔸 Guest on a series night: drawn (Wooli keeps Follow and the bill; the series is dropped from On this bill). A series night with no guest hides On this bill entirely, as `event-swing-m` shows.
- 🟡 🔸 A series name as one of several co-headliners: `CoBilledHeading` links each headliner to `/artists/{slug}`. The series act drops its link and keeps its name, as the single-headliner title does (ruling 1). Pattern: a headliner whose slug is null already renders unlinked.
- 🟡 🔸 Past nights (Concerts list, the Watching tab, artist-page past shows): chip behaviour is not drawn. The chip rides the shared `EventRow` surfaces, so a surface whose `chipPriority` omits it simply has none; the plan decides per surface from `SURFACES` and keeps the chip off past rows.
- ✅ Signed-out: nothing here is gated. More nights uses Watch, which already has the signed-out funnel (#794 on related rows).

### 🔌 Data contract

- 🟡 Enum: `artist_match_status` (`packages/db/src/schema/artists.ts:61`) is a Postgres enum with five values; `series` is an expand-only `ADD VALUE` (the next migration after 0135). It must be added to `matchStatusSchema` in `apps/api/src/routes/admin/lib/artist-match-update.ts`, the `ArtistTab`/`belongsTo`/`toCheckKind` rules in `artist-rules.ts`, and any exhaustive status switch (`statusFilter`, counts). Keep the migration to the `ADD VALUE` alone (clarification 1).
- ✅ Stickiness: `match-artists.ts` selects rows by `unmatched`, `no_match`, `ambiguous` or `matched`, so a `series` row is never re-picked, as `not_an_artist` is today.
- 🟡 The verdict write. `applyArtistMatch` sets `hidden: true` only for `not_an_artist` and lifts it only when leaving `not_an_artist`. Series needs the same two branches, which means the `unhide` predicate widens to `series` too, and "It's an artist" from the Series tab returns to `unmatched`. It already nulls the Spotify id and photo for any non-matched status, so a Series ruling on a Matched row (the ⋯ menu) discards the match; the same is true of Not an artist, and the confirm hint copy should say so (clarification 2).
- 🟡 Event `series` field: no weekday or series concept exists in the API. Event list and related queries already `leftJoin(artists, portraitCanonicalName() = artists.canonicalName)`, so `matchStatus = 'series'` is free there. `weekday | null` is not: it needs the venue's other upcoming nights for that canonical name. Do not compute it per row. Compute once per page in one grouped query keyed by the page's (venue, canonical name) pairs, and cache it with the list response (clarification 5). The list endpoint is cached and public; adding a per-viewer query is not acceptable.
- 🟡 Mountain Time: the shared weekday is a calendar fact in Denver. `events.date` is a date column stored as the show's Denver calendar day, so `EXTRACT(isodow FROM events.date)` is correct without a timezone shift. Do not derive it from a UTC timestamp (a late show stored at 02:00 UTC would land on the next day). The admin `showDate` helper already formats from the date string in UTC for this reason (clarification 6).
- 🟡 More nights endpoint: `GET /v1/events/:id/related` is same-venue, limit 3, and does not know about series. Add either a `series` block to its response or a sibling (`/related-nights`); the README allows both. Pick the sibling so More at stays unchanged and More at can exclude the series' ids by a second param (clarification 4). The README says More at "stops repeating them", so the exclusion is required, not optional.
- 🟡 Redirect: `GET /v1/artists/:slug` returns 404 for hidden rows by design (`artists-public.ts`), and the page calls `notFound()`. The redirect needs a lookup that answers "slug belongs to a series row, here is its next listed night". Add it in the page's data layer or a narrow API field; the public 404 behaviour for Not an artist stays unchanged (clarification 7). This is the part that is not drawn: the board for the redirect is the event page it lands on.
- 🟡 The suggestion: "computed per crawl" has no storage and no named job. The crawler (GitHub Actions) does not run the artist match job; the API job does. Computing it at read time in the admin To check query (a grouped subquery over upcoming events by canonical name, one venue, 3+ dates, one `isodow`, `matchStatus <> 'matched'`) needs no new column, and the admin list is a low-traffic surface. Prefer that over a per-crawl write (clarification 8). Thresholds (3+, one weekday, no Spotify match) are a starting point and live in one constant.
- 🟡 Following semantics: "Follows already on a row ruled a series stop counting, as for Not an artist." Today a follow on a hidden row still lists (`artist-follows.ts`: "the follow itself still lists, because the user made it") but contributes no slug, and `unfollowable()` blocks a new follow. Nothing in the API counts follows for fan-out push (the notifications route has no artist-follow reader). Resolve as: existing follows remain stored and listed, a series row contributes no link, and a new follow is refused (clarification 9).
- ✅ Audit: the admin artists routes already set `auditAction`/`auditTargetId`/`auditMeta` for every write (`artists.ts:452`); the series write rides the same PATCH and logs the new status.
- ✅ Zod: `matchStatusSchema` is the boundary; one enum value covers the body and `expectedStatus` pinning.

### 🧱 Codebase fit

- ✅ Named components exist: `rowChips` (`event-row/lib/row-chips.ts`), `MetaRow`, `EventRow`, `SearchResultsState`, `ArtistsClient`, `ToCheckRow`, `MatchedRows`, `BillFollowBlock`, the `PublicEventDetail` More at block (`moreAtVenuePrefix`).
- 🟡 Chip: `rowChips` builds chips from a surface's `chipPriority` (genre, crew, price). A Series chip must win a slot in `SURFACES[surface].chipPriority` rather than arrive as its own pill; the README says it leads the meta line and takes the only slot on a support-line row. Add a `series` kind to `chipPriority` and the genre-chip look (neutral tone, `genreDot` replaced by a repeat glyph); no new token (clarification 10).
- 🟡 Admin tab: `ArtistTab` is `to_check | matched | not_an_artist` and `TABS_ORDER` is fixed. Add `series` between Matched and Not artists, a `WRITE_DESTINATION` entry, a `TAB_LABEL`, a `ROW_HEIGHT` and a count from `/v1/admin/artists/counts`.
- 🟡 The Matched row's ⋯ menu gets **Series…** "(not drawn)". Not a gap: `MatchedRows.tsx` already builds the menu from the shared row menu with `changeMatch` and `notAnArtist` items, each with a hint line. Series… takes the Not an artist… pattern (label, one-line hint, same confirm treatment, whatever it is today). Wording goes to copy-review.
- 🟡 Copy-review items, not Design: "More Swing Nights nights" (swing board) repeats "nights" when the series name ends in it; "Series · Fridays" and the repeat-mark `aria-label`; the explainer line "Watch the nights you want; there's no one to Follow." which uses a typographic apostrophe, and the admin helper line. No em-dashes found in the board text. Vocabulary clean: Follow/Following stays on artists, Watch on shows.
- ✅ Tokens and motion: boards were captured from the live app CSS; no new keyframes drawn.
- ✅ Copy lives in `consumer/definitions/copy.ts` and the admin `definitions/copy.ts`; lint enforces it.

### ♿ Cross-cutting

- 🟡 The chip is informational: a plain text chip, not interactive, so no focus target. The repeat mark is decorative (`aria-hidden`) and the label carries the meaning. "Series · Fridays" is one text run, not two chips. State as an invariant; copy-review writes the label.
- 🟡 Performance: on list endpoints the series field must not add an N+1. One grouped query per page (clarification 5), indexed by the existing venue and date indexes; admin suggestion computed on the admin list only. Verify the Browse list's cache headers do not change.
- 🟡 Analytics: none drawn. Any new event must go into the closed typed registry with no free text (series name is not a property). Default: none in v1.
- ✅ Crawl ethics: nothing here fetches anything. The suggestion reads events the crawl already stored; the redirect and More nights read the DB. State as an invariant.
- 🟡 SEO: the sitemap drops the row by the existing `hidden` filter (`catalog.ts:108`). The 301/307 from an old artist URL is a redirect to a show page; use a permanent redirect only if the verdict is sticky, otherwise temporary, since "It's an artist" lifts it (clarification 7). The nights keep their event pages and stay in the sitemap.
- ✅ Privacy: no new personal data. Existing follows stay stored under the user's account.

### ⏰ Drift from reality

- 🟡 The README was captured on a local seed with an uncommitted prototype. `Today` boards (section 0) show deployed behaviour and match the code today (the artist route and `hidden`).
- ✅ Named components all exist as named. `ToCheckRow` and `MatchedRows` exist in `admin/artists/`.
- 🟡 The README says the verdict "sets hidden so every artist surface already drops it (follows, artist info, search, sitemap)". Verified true for search, suggestions, sitemap, artist info and detail. For follows it drops the link and blocks new follows but keeps the stored row (clarification 9). Artist info gates on `hidden` and on `not_an_artist` separately (`artist-info.ts:67`); the second check needs `series` added only if the info route would otherwise serve a hidden row, which it does not, so no change.
- 🟡 Two surfaces check `matchStatus` as well as `hidden`: `search.ts:545` (`not_an_artist` out of the scope=all "without shows" list) and `unfollowable()` in `artist-follows.ts:175`. Both are redundant with `hidden` for a row set by the new verdict but must include `series` so a row hidden by another path stays consistent.
- ✅ No conflict found with recent artist, search or onboarding changes in the last merges.

### 📝 Decision log

- ✅ Ruling 1 (no way to follow a series) is Hugh's, 2026-12-01.
- 🟡 Decisions 2 and 3 are recommended, not ruled. They are carried below, not resolved here.
- 🟡 Rulings 2 to 5 in the table are Design's rulings, not Hugh's; only decision 1 is Hugh's. The plan does not file an issue (backlog rule): "none named".

## Gaps requiring a Design round-trip

None.

## Eng-side clarifications

1. **Enum.** Add `series` to `artist_match_status` as a standalone expand-only `ADD VALUE` migration after 0135, then extend `matchStatusSchema`, the admin `ArtistTab`, `belongsTo`, `isToCheck` (series is not To check) and the counts.
2. **Verdict write.** In `applyArtistMatch`, set `hidden: true` for `series` as for `not_an_artist`, and widen `unhide` so `series -> unmatched` lifts it. A Series ruling nulls the Spotify id and photo as other non-matched statuses do; the ⋯ hint says it replaces the match.
3. **Chip label.** Label = the shared weekday ("Fridays") when all upcoming nights at that venue share one; otherwise "Series". A single upcoming night reads "Series".
4. **More nights.** New sibling endpoint, returns the series' other upcoming nights at the same venue, capped (3, matching `related`), excluding the current event; More at excludes those ids. Block hidden at zero. The count shows the nights listed.
5. **Series field cost.** Compute `series: { name, weekday | null } | null` in one grouped query per page, and cache it with the list; never per row.
6. **Weekday.** `EXTRACT(isodow FROM events.date)` on the Denver calendar date, never from a UTC timestamp. Add a test with a late show.
7. **Redirect.** A series row's old `/artists/{slug}` redirects (temporary) to the next listed night, else the existing not-found page; Not an artist keeps 404. The API's public 404 for hidden rows stays.
8. **Suggestion.** Computed at read time in the admin To check list, not stored. Thresholds sit in one constant (3+ upcoming nights, one venue, one `isodow`, `matchStatus <> 'matched'`, no Spotify id). It appears on To check only.
9. **Follows.** Existing follows on a newly ruled series stay stored and listed without a link; counts and rails skip the row; a new follow is refused (`unfollowable()` includes `series`).
10. **Chip slot.** Add a `series` kind to `SURFACES[...].chipPriority` (first, ahead of genre) and the genre-chip look with the repeat glyph; budget 1 on a support-line row, as drawn.
11. **Series… in ⋯.** Build from the Not an artist… menu item pattern; lands the row in the Series tab. Copy-review sets the line.

## Decisions inherited

- **Decision 2: the crawl only suggests (recommended, not ruled).** Alternative: the crawl applies the verdict and admin undoes. The Series tab, the suggestion row and the "Series" primary would stay; the "Looks like a series" signal row would become a post-hoc note, and a wrong call hides a real residency's page. Hugh must rule before the plan.
- **Decision 3: old artist links go to the next night (recommended, not ruled).** Alternative: not found straight away, as Not an artist does today. The boards would not change (the destination is the event page), but the redirect work in clarification 7 would drop out. Hugh must rule before the plan.
- All new wording is draft and goes through `copy-review`.
