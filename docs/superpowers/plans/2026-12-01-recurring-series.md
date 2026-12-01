# Recurring series (build plan): nights that are not bands

**Brief.** Design's handoff `design/design_handoff_recurring_series/` (merged in #969) rules that recurring nights such as BASS BINGO and Swing Nights are not artists. A series is a human-set verdict on the `artists` row, like Not an artist. It loses its artist page, Follow button, place on the bill and artist search. Its nights stay listed as shows with a neutral Series chip, and the event page gains **More {series} nights**. READINESS is Yellow (`READINESS.md`, #970), with no Design gaps and eleven eng clarifications, all recorded below as decisions. Ruling 1 (no way to follow a series) is Hugh's, 2026-12-01.

## Open for Hugh (planned on the default, Hugh may override)

- **(a) The crawl only suggests; an admin rules it.** Default, Hugh may override. "Looks like a series" appears in To check and nothing changes for fans until a person taps Series. Override: the crawl applies the verdict and admin undoes. That would drop the To check signal row to an after-the-fact note and could hide a real residency until someone notices; the migration, tab and verdict write are unchanged.
- **(b) An old artist URL redirects temporarily to the next night, else shows not found.** Default, Hugh may override. Override: not found at once, as Not an artist does today. The boards do not change and decision 7's redirect work drops out.

## What exists (read from `origin/main` at 362827d5c)

- `artist_match_status` is a Postgres enum with five values (`packages/db/src/schema/artists.ts`). `not_an_artist` sets `hidden` in `applyArtistMatch` (`apps/api/src/routes/admin/lib/artist-match-update.ts`) and lifts it only when leaving that status. Every public artist surface already filters on `hidden`: search (both scopes), `/v1/artists/suggestions`, the sitemap catalog, artist info, the artist detail route. `match-artists.ts` never re-picks a `not_an_artist` row, so a `series` row is sticky too.
- Admin: `ArtistTab` is `to_check | matched | not_an_artist` with fixed `TABS_ORDER` (`apps/web/src/components/admin/artists/artist-rules.ts`); `ToCheckRow`, `MatchedRows` (the ⋯ menu with Not an artist…), `ArtistsClient`. Counts come from `/v1/admin/artists/counts`. Writes already audit.
- Consumer: `rowChips` builds chips from `SURFACES[surface].chipPriority` (`consumer/event-row/lib/row-chips.ts`), `MetaRow`, `EventRow`. The event page (`events/[id]/page.tsx` and `PublicEventDetail.tsx`) has More at {venue} fed by `GET /v1/events/:id/related` (same venue, limit 3, hidden at zero) and `BillFollowBlock`. `SearchResultsState` draws search rows.
- `GET /v1/artists/:slug` answers 404 for a hidden row; the page calls `notFound()`.
- The latest migration is `0135_events_bill_merged_names.sql` (`packages/db/migrations`), so this plan's enum migration is **0136**. The missing-show plan also needs an enum migration; whichever PR lands second takes the next number.

## Decisions (the eleven clarifications)

1. **Enum.** Add `series` to `artist_match_status` as a standalone expand-only `ADD VALUE` migration (0136, nothing else in the file). Extend `matchStatusSchema`, `ArtistTab`, `belongsTo`, `isToCheck` (a series row is not To check) and the counts. Any exhaustive switch over the status gets the new member.
2. **Verdict write.** In `applyArtistMatch`, `series` sets `hidden: true` as `not_an_artist` does, and the `unhide` predicate widens so `series -> unmatched` lifts it. A Series ruling nulls the Spotify id and photo like any non-matched status; the ⋯ hint says it replaces the match. The write rides the existing PATCH and audits the new status.
3. **Chip label.** The shared weekday ("Fridays") when every upcoming night at that venue falls on one, else "Series". A single upcoming night reads "Series". On the event page: "Series · Fridays" before the genre chips.
4. **More nights.** A new sibling endpoint, `GET /v1/events/:id/related-nights`, returns the series' other upcoming nights at the same venue: cap 3 (matching `related`), the current night excluded, no "see all" in v1. More at {venue} takes the series' ids as a second param so it stops repeating them (required, the README says so). The block hides at zero; one other night shows "1 night"; the count is the nights shown. No loading or error state of its own: SSR props, as More at.
5. **Series field cost.** `series: { name, weekday | null } | null` on event payloads comes from one grouped query per page keyed by the page's (venue, canonical name) pairs, cached with the list response. Never per row. The list endpoints are public and cached, so nothing per-viewer joins them.
6. **Weekday.** `EXTRACT(isodow FROM events.date)` on the Denver calendar date, never from a UTC timestamp. A test covers a late show whose UTC time lands on the next day.
7. **Redirect (decision (b), default).** A series row's old `/artists/{slug}` redirects temporarily (307; the verdict is lifted by "It's an artist") to the next listed night, else the existing not-found page. Not an artist keeps 404. The API's public 404 for hidden rows stays: the page's data layer resolves the series case through one narrow lookup that returns the next night's id.
8. **Suggestion (decision (a), default).** Computed at read time in the admin To check list, not stored. The rule sits in one constant: one name (canonical) at one venue, 3+ upcoming nights, one shared `isodow`, `matchStatus <> 'matched'`, no Spotify id. It shows **Looks like a series** (signal) with the venue and count; **Series** replaces Use selected as the primary. Nothing is written until an admin taps it, with no confirm (one tap to undo).
9. **Follows.** Existing follows on a newly ruled series stay stored and listed without a link; counts and rails skip the row; a new follow is refused (`unfollowable()` in `artist-follows.ts` includes `series`). The drop from On this bill means Follow all counts real acts. A guest billed on a series night keeps Follow and their page. The scope=all "without shows" check in `search.ts` includes `series`.
10. **Chip slot.** A `series` kind joins `SURFACES[...].chipPriority`, first, ahead of genre, with the genre-chip look (neutral, B+ rule 2) and a repeat glyph where the genre has its dot (decorative, `aria-hidden`; the label carries the meaning). Budget 1 on a support-line row, as drawn. The chip is informational text, not interactive. Past-night rows (Concerts, Watching past, artist-page past shows) get no chip: their surfaces omit the kind.
11. **Series… in the ⋯ menu.** The Matched row's menu gains **Series…** beside Not an artist…, built from the Not an artist… item (label, one-line hint, the same confirm treatment). It lands the row in the Series tab. Not a gap even though the boards do not draw it.

Resolved from drawn patterns (🔸 for the Design review table): a varying weekday gives the plain "Series" chip and the caption "A recurring night" with no weekday; a series name among several co-headliners drops its link and keeps its name (a headliner with a null slug already renders unlinked); a series night with no guest hides On this bill (`event-swing-m`).

## Invariants

- A fan report or any series computation never queues a crawl and never fetches a URL. The suggestion and More nights read events the crawl already stored. Add a test that the suggestion code path imports no fetch helper.
- Series is never an artist: out of artist search (both scopes), the Follow someone rail, the onboarding picker and the sitemap. The nights still match show search by name, carry the chip, and the result opens the next night.
- Locked vocabulary holds: **Follow** stays for artists, **Watching** for shows. No new word for a series subscription; there is none.
- No new analytics events in v1. Any later one goes into the closed typed registry with no free text (the series name is never a property).
- Migrations are expand-only. No new feature switch.

## Copy (through `copy-review`, in each build PR)

All strings in the handoff are draft. Consumer strings live in `consumer/definitions/copy.ts` (no em-dashes); admin strings in the admin `definitions/copy.ts` (exempt). Items copy-review must settle:

- **"More Swing Nights nights"** repeats "nights" when the series name already ends in it. Settle the heading template so it reads well for BASS BINGO and for Swing Nights (candidate: "More {series}" when the name ends in "nights", else "More {series} nights"; copy-review decides).
- The chip label and repeat-mark `aria-label` ("Series", "Series · Fridays").
- The one explainer line under More nights ("Watch the nights you want; there is no one to Follow."), with no typographic-apostrophe mismatch.
- The admin helper lines, **Looks like a series**, Series, It's an artist, and the Series… hint that says it replaces the match.

## Route by viewport inventory

| Route                              | State                                                                  | 390 | 320 | Desktop |
| ---------------------------------- | ---------------------------------------------------------------------- | --- | --- | ------- |
| `/browse` (rows)                   | series night with the Series chip; with a support line                 | yes | yes | yes     |
| `/events/[id]` (signed in)         | series night with a guest; with none; More nights; More at without them | yes | yes | yes     |
| `/e/[id]` (public mirror)          | series night, More nights                                              | yes | yes | yes     |
| `/events/[id]` On this bill        | guests only                                                            | yes | yes | yes     |
| search (page and ⌘K)               | bingo query: chip, opens next night; no artist row                     | yes | yes | yes     |
| `/browse` Follow someone rail      | series absent                                                          | yes | yes | yes     |
| `/artists/[slug]` (old series URL) | redirects to the next night; not found when none                       | yes | n/a | yes     |
| `/admin/artists` To check          | Looks like a series row                                                | yes | yes | yes     |
| `/admin/artists` Series tab        | rows, It's an artist, Not an artist                                    | yes | yes | yes     |
| `/admin/artists` Matched ⋯         | Series… item and confirm                                               | yes | yes | yes     |

Sheets are `docs/superpowers/inventories/recurring-series-consumer.json` and `recurring-series-admin.json`, run per PR against the lane's dev server and again against staging after merge. They need seeded BASS BINGO (Fridays, one guest night), Swing Nights (Wednesdays) and one varying-weekday series on the scratch DB. `check-shared.mjs` confirms the chip and More nights import their one component and `rowChips` is the only chip builder.

## PR boundaries (named before any build; no stacked PRs)

Each PR branches from `main` after the previous one merges. Each stays under about 20 files and 800 lines; if one passes that, it splits at its own seam and the plan is updated first.

- **PR 1 (this plan):** docs only. Green CI.
- **PR 2, data and verdict (about 14 files, under 700 lines): the migration path, flag for an Opus check.** Migration 0136 (`ADD VALUE` only) and its journal entry; `matchStatusSchema`; `applyArtistMatch` hide and unhide; `unfollowable()`; `search.ts` check; counts; `artist-rules.ts` (`ArtistTab`, `belongsTo`, `isToCheck`); the artist route's redirect lookup and page redirect (decision 7); integration tests including stickiness against `match-artists.ts` and the 404 for Not an artist staying. It is risky (DB, migration, an API route): `/code-review medium` plus the risk-checklist pass, `## Claude review` and `## Copilot off`. No UI beyond the redirect.
- **PR 3, event series field, chip and More nights (about 16 files, under 800 lines).** The grouped `series` query and payload field (browse, search and event payloads), the Mountain Time weekday and its test, `rowChips` and `SURFACES` chip kind, `MetaRow`, the event page hero chip, the `related-nights` endpoint, the More nights block and the More at exclusion, the On this bill drop, search result opens next night, copy. Read-only API additions; risky only if a route's auth changes, but the gate treats `routes/**` as risky, so it gets the full review. Carries `## Design review` and the consumer contact sheet.
- **PR 4, admin tab and suggestion (about 12 files, under 600 lines).** Series tab, count, `ToCheckRow` suggestion and Series primary, It's an artist, Series… in ⋯, the suggestion constant and read-time query, admin copy, the admin contact sheet. Carries `## Design review`.

PR 2 must land before 3 and 4 (the enum). PRs 3 and 4 are independent of each other after PR 2.

## Per-PR acceptance

UI PRs carry `## Design review` (a row per drawn property, 🔸 for details resolved from a drawn pattern, none resolving itself on a UI difference), the contact sheet at phone and desktop, typecheck and lint, and `## Claude review` with `## Copilot off`. After each merge, staging is checked read-only and the commit staging ran is named. At feature close, a walk against the README brief (feature-acceptance), including the BASS BINGO and Swing Nights boards.

## Stop-and-report triggers

A real Design gap or a product call: stop that piece and report to the orchestrator with a recommendation. Overrides of (a) or (b) from Hugh change only the pieces named above.

## Out of scope

Missing a show?, the Save-bar bug, any series page or series Follow, any new vocabulary, and a `series` column or table (the verdict lives on `artists`).

## Next

Merge this plan, then wait for the orchestrator's go before PR 2 (branch `feat/series-verdict` from fresh `origin/main`).
