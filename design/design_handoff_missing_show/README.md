# Missing a show?: fan report flow and admin review

A fan tells us about a show at a venue we already check that isn't listed. Today Send feedback covers a missing **venue** (Suggest a venue, `design_handoff_admin_redesign/addendum-3/boards/02-suggest-a-venue`); this adds the missing **show**.

- **Live canvas (review here):** https://claude.ai/artifact/EaNN3vCpywBsrBk69YUY5k
- `boards/<section>/*.html`: self-contained boards (inline styles, Electric tokens, sample data). Mockups, not code to port.
- `screens/<section>/*.jpg`: 2x shots of every board. `manifest.json`: section, name, title, note, size.
- All wording is draft and goes through `copy-review`. Strings already live in `definitions/copy.ts` (We read every note, What we send with it, Signal lost, Try again, Sending…, Done) stay as they are.
- Sources: `/mnt/project-files/design/missing-a-show/` in project files (`ms.py <dest>`, `render.js <dest>`, `mkreview.py <dest> <out>`).

## Rulings

| # | Item | Ruling | Boards |
| --- | --- | --- | --- |
| 1 | Entry points | **Three quiet ones, never the main action** (except a venue with nothing listed). Browse: a pill under the last show of every list ("That's every show we have"), and a link under Clear filters in the filtered-to-nothing empty state (a venue or date filter preselects it). Search with no results: a link under Browse all shows; the search words prefill the artist. Venue page: a dashed row after the last Upcoming show, venue preselected; with zero upcoming it becomes the empty card's button. Desktop is the same row with a Tell us button, and the same link on search. The ⌘K palette's no-results line gets the same link (not drawn). | `01-entry-points/*` |
| 2 | Shell | **The Send feedback sheet (phone) and 520 modal (desktop)**, × top right, Esc and scrim close. Opened from an entry point it has no kind chips and the title "Missing a show?". From the menu, Missing a show is a sixth kind, before Suggest a venue, swapping in the same fields. | `02/form-filled-m`, `02/form-menu-kind-m`, `02/form-d` |
| 3 | Fields | **Venue** (required): a picked-venue card with glyph tile and Change, or a dashed "Pick the venue" row that opens the picker. **Who's playing?** (required, free text). **Date** (required, native date picker from today). **Link** (optional): tickets or the venue's page, hint "Helps us find it faster." No screenshot row, no free-text box. Text fields are 16px on the phone (B+ rule 14). | `02/form-*` |
| 4 | Venue picker | A step inside the sheet: back arrow, search, the venues we check (glyph tiles). Footer: "Not one of ours? Suggest a venue instead." switches kind to Suggest a venue and carries the typed text into Venue name. | `02/form-picker-m` |
| 5 | Validation | **Send is never disabled** (same as feedback). Pressing it marks each missing field in place and moves focus to the first: "Pick the venue." "Tell us who's playing." "Pick the date." A past date (only possible from a restored draft) reads "That date has passed."; a link that isn't a URL reads "That link doesn't look right." Errors clear when the field is fixed. | `02/form-errors-m`, `02/form-past-date-m` |
| 6 | Sending, failed | Reuse the feedback patterns as they are: fields dim to 55% and lock, Send shows the spinner; on failure the danger banner, the draft saved automatically, Try again as the only button. The draft keeps venue, artist, date and link. | `03/sending-m`, `03/failed-m` |
| 7 | Duplicate | **Checked on Send, server side.** If a listed show exists at that venue on that date with a close artist match, the sheet shows "We already have it" with the show row instead of Sent, and nothing is sent. Open the show goes to the event page. "No, it's a different show" sends the report anyway (flagged as a near match for admin). The matching itself is **Eng**. | `03/duplicate-*` |
| 8 | Sent | One state: check, "Thanks. We're on it.", "We'll check {venue}'s calendar. We read every note.", Done. No follow-up promise. Desktop narrows to 440. | `03/sent-m`, `03/sent-d` |
| 9 | Signed out | Guests see every entry point. The sheet shows the preselected venue locked, a "Sign in to tell us" card, Sign in and Create an account. After sign-in they return to the open sheet with venue (and prefilled artist) kept. | `03/signed-out-*` |
| 10 | Admin | **The existing Operations › Feedback triage**, not a new queue. New kind label **MISSING SHOW** in the show tone (`--accent`) and a "Missing shows" filter chip. Reports of the same venue, date and artist group into one item ("Also reported by"). The panel shows venue, date, link, the venue's last crawl and the closest listed show that night. Answers: **Add the show** (opens Add a show with venue, artist, date and link filled in), **Re-crawl** (queues the venue), **Not for us…** (the existing reason picker). Phone: full screen, answers pinned. | `04/admin-missing-show-d`, `04/admin-missing-show-m` |
| 11 | Closes itself | When a later crawl lists a matching show, the item closes with a CRAWL FOUND IT label and the show; Reopen if the match is wrong. The fan is not notified (no status tracking for feedback). | `04/admin-crawl-found-d` |

## Decisions only Hugh can make (drawn on the recommendation)

1. **Sign in to send.** Recommended: guests see the entry points but need an account to send. Alternative: allow guest reports.
2. **Also a kind in Send feedback.** Recommended: yes, as a sixth kind. Alternative: only the contextual entry points.
3. **Upcoming dates only.** Recommended: the picker starts at today.
4. **Only venues we check.** Recommended: anything else goes to Suggest a venue.
5. **Closes itself, fan isn't told.** Recommended: yes.

## Eng

- Duplicate match (venue + date, fuzzy artist) and grouping of repeat reports.
- Whether "closes itself" runs at the end of each crawl or on event insert.
- Rate limit per account.

## Boards

| Section | Boards |
| --- | --- |
| 01-entry-points | ep-browse-end-m, ep-browse-empty-m, ep-search-empty-m, ep-venue-end-m, ep-venue-zero-m, ep-search-empty-320, ep-venue-d, ep-search-d |
| 02-form | form-filled-m, form-empty-m, form-errors-m, form-prefill-search-m, form-picker-m, form-past-date-m, form-filled-320, form-menu-kind-m, form-d |
| 03-states | sending-m, failed-m, duplicate-m, duplicate-320, sent-m, signed-out-m, duplicate-d, sent-d, signed-out-d |
| 04-admin | admin-missing-show-d, admin-crawl-found-d, admin-missing-show-m |
