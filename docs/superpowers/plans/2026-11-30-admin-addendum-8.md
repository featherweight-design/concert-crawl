# Admin redesign, addendum 8 (build plan): the same-night warning on Add a show

MODEL: sonnet. One API read path (risky: API route) and one admin UI surface. No auth, money or migration work.

**Brief.** Hugh approved the same-night duplicate warning on 2026-11-30 (admin addendum 5's new-scope item, issue #917). Design drew it in `design/design_handoff_admin_redesign/addendum-8/` (README and boards under `01-warning`, `02-ways-out`, `03-when`). READINESS is Yellow with no Design gaps. Admin addendum 8 supersedes B+ addendum 5's `04/add-show-errors-d` and admin addendum 3's `11/add-a-show-lineup-d` on this card; addendum 3 stays the base shell.

Hugh's open decisions were drawn on Design's recommendations and are recorded as decided: the primary reads **Add anyway** while the card shows; **Open it** drops the draft; a hidden show still warns.

## What exists (read from `origin/main` at 9888775ca)

| Area | State on main |
|---|---|
| Check | `GET /v1/admin/events/duplicate` calls `findDuplicates` (`apps/api/src/routes/admin/lib/event-create.ts`): not-cancelled shows at the venue that night, likeliest first (canonical title or artist matches the typed title), then show time, limit 5. Returns `id, title, showTime, manual, hidden`. |
| UI | `AddShow.tsx` debounces the check (`DUPLICATE_DEBOUNCE_MS`), clears on a new venue or date, shows no card on a failed check, and renders one line for the single likeliest show (`COPY.duplicate`). The 409 path sets `exactId` and focuses Open it. |
| Client schema | `duplicateSchema` and `DuplicateShow` in `add-show-api.ts`. |
| Events filters | `EventFilters` in `events-rules.ts` has `venueIds` but no date. The API list accepts `dateFrom` and `dateTo`; the page URL does not carry them. |

## Decided: the night filter on Events (orchestrator, 2026-11-30)

"See all N on Events" opens Events filtered to the venue and night (addendum 8 README, the warning spec). Events filtered by venue only, so PR 2 adds a `date` URL param to `events-rules.ts` (parse, serialize, active-filter count), sent to the list as `dateFrom` and `dateTo` and shown as the existing picked chip (`pickedChipStyle`) with a clear control. The chip is the one undrawn piece: a 🔸 row in the Design review table, resolved from the nearest drawn pattern.

**Mountain Time.** The night is a venue calendar day, not an instant: `events.date` is a Postgres `date` and the list compares it to `dateFrom` and `dateTo` as `YYYY-MM-DD` strings (the query schema's `dateOnlyRegex` refuses a timestamp). So the param carries the bare date, which is already the Mountain Time day, and a show after 5 PM MT stays on its own date. Converting to UTC bounds would be refused by the API and would shift the night. A unit test pins that a 9 PM show's night maps to its own bare date in the list query. With 3 or fewer shows the card shows no link.

## Data (PR 1)

`findDuplicates` returns `{ duplicates, total }`: each row adds `headliner`, the show's first headliner, falling back to its title when it has no lineup. `total` is the count of all not-cancelled shows that night, so "See all N" reads the true number while the rows stay capped. The cap drops from 5 to 3 rows since the card never shows more (the limit applies to rows only, never to `total`). Ordering is unchanged. The route's response keeps `duplicates` and gains `total`; the web schema is read-tolerant of nothing else changing.

## UI (PR 2)

| Board | Built |
|---|---|
| `01/warning-spec`, `-d`, `-390-m`, `-320-m` | Amber card under the Date, Doors and Show row at every width. Lead "{Venue} already has a show on **{date}**." (two or more: "already has 2 shows"). One row per show, up to 3: headliner bold with an ellipsis, "8:00 PM · From the crawl" or "Added by hand" or "No show time", and its own Open it button. At 320 the button drops under the row, full width, 36px. One foot line. |
| `02/ways-out-spec`, `add-anyway-d`, `add-anyway-390-m` | Open it goes to Event edit and closes Add a show (the draft is dropped). The primary reads Add anyway while the card shows and Add show when it goes. Saving opens the new show in Event edit with the toast "Added. {Venue} now has {n} shows on {date}." (n is the card's total plus one). The 409 card reads "This show is already listed, with the same headliner and show time.", keeps the row and Open it, focus on Open it, foot "Change the headliner or show time to add a second one." and Add anyway off until the headliner or show time changes. |
| `03/when-spec`, `hidden-cancelled`, `hidden-320-m` | Shows once venue and date are both set, whichever comes second, and again when either changes; the card stays up while the check runs and a title or lineup edit re-ranks it; a failed check shows no card; a past date shows none; a hidden show warns with a muted row and a "Hidden from fans" tag and the hidden-only foot; cancelled shows never warn and the button stays Add show. |

The phone 409 follows the desktop 409 and the phone card pattern. The phone card is the same component at its narrow width, not a second implementation.

## Copy

Every new string goes through `copy-review` in PR 2, replacing `COPY.duplicate` in `definitions/copy.ts` (admin copy is em-dash exempt; the toast copy follows the board's wording as the draft). Strings: lead (one or many), meta lines, "Hidden from fans", Open it, Add anyway, the two foots, the 409 line, the 409 foot, the toast.

## PR boundaries

None stacked: PR 1 merges before PR 2 opens.

| PR | Branch | Scope | Est. files | Risk |
|---|---|---|---|---|
| 1 | `feat/duplicate-check-headliner-total` | `findDuplicates` returns the first headliner (or title) and `total`; route and client schema read them; integration tests for headliner, no-lineup fallback, cancelled excluded, `total` past the cap. | 4 | Risky (API route): `/code-review medium`, `Checklist pass:` line, `## Copilot off`. |
| 2 | `feat/add-show-duplicate-card` | The card, rows, Add anyway, 409 handling, toast, hidden row, phone layout, the Events `date` filter; copy; tests. | 10 to 12 | Admin UI: Claude review, contact sheet at 320 and 1280, `## Design review` table. |

Both well under ~20 files and ~800 lines.

## Per-PR acceptance

- UI PR: `## Design review` table with 🔸 rows for resolved ambiguity; a ui-probe proven by failing with the fix reverted (card places, rows cap at 3, Add anyway toggles, 409 focus, 320 stacked Open it, no overflow); contact sheet at 320 and 1280.
- Release notes: none (admin tool). Typecheck and lint only; CI runs tests.

## Stop-and-report triggers

A board that contradicts another with no drawn pattern, or a new feature switch. None expected.

## Next

PR 1, then PR 2.
