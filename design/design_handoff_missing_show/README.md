# Missing a show?: fan report flow and admin review

A fan tells us about a show at a venue we already check that isn't listed. Today Send feedback covers a missing **venue** (Suggest a venue, `design_handoff_admin_redesign/addendum-3/boards/02-suggest-a-venue`); this adds the missing **show**.

- **Live canvas (review here):** https://claude.ai/artifact/EaNN3vCpywBsrBk69YUY5k
- `boards/<name>.html`: every board as a static snapshot of the running app (styles in `css/`, the app's own fonts in `media/`). Open one to inspect spacing and tokens. `screens/<section>/*.jpg`: 2x shots of each. `manifest.json`: section, name, title, note, size.
- **How these were drawn (round 2).** Hugh asked for everything around the new parts to match what is deployed. So the boards are not hand-drawn: the web app ran locally against a mock API, the new parts were added as an uncommitted prototype on the live components (`FeedbackModal`, `EventsList`, `EmptyState`, `SearchEmptyState`, the venue page, `IntentCard`, admin `FeedbackItemView`), and each state was captured. Browse, search, the venue page, the sheet and modal, sign-in and admin Feedback are exactly today's. The prototype patch and harness are in `/mnt/project-files/design/missing-a-show/` in project files; none of it is committed here.
- All new wording is draft and goes through `copy-review`. Strings already live in `definitions/copy.ts` stay as they are.

## Rulings

| # | Item | Ruling | Boards |
| --- | --- | --- | --- |
| 1 | Entry points | **The dashed secondary link the empty states already use** (`EmptyStateSecondary`), never a main action. Browse: under the last show once there is no Load more, below a mono "That's every show we have" line; and as the Crickets card's `secondaryCta` beside Clear filters (a venue filter preselects it). Search: under the no-results `StateCard`, prefilling the artist from the search words; the ⌘K palette shares that card so it gets the link too. Venue page: centered under the Upcoming list with the venue preselected; with nothing booked it is the rail's `secondaryCta`. | `01-entry-points/*` |
| 2 | Shell | **The live Send feedback sheet and 520 modal** (`FeedbackModal` on `ModalShell`). From an entry point the kind is fixed: no chips, title "Missing a show?" and one line under it. The phone sheet keeps no ×, as today. From the account menu, Missing a show is a kind chip after An idea and swaps in the same fields. | `02/form-filled-m`, `02/form-menu-kind-m`, `02/form-d` |
| 3 | Fields | **Venue** (required): a card with the venue's `VenueTile`, name, city and Change, or a dashed "Pick the venue" row. **Who's playing?** (required). **Date** (required, the native date picker, from today). **Link (optional)** with the hint "Helps us find it faster." All in the live 44px field style (`fieldStyle`), 16px on the phone. No screenshot row. "We read every note." and What we send with it stay. | `02/form-*` |
| 4 | Venue picker | A step inside the sheet: back chevron, "Which venue?", a search field, venues we check as tiles. "Not one we check? Suggest a venue instead." switches the kind and carries the typed name. | `02/form-picker-m` |
| 5 | Validation | **Send is never disabled.** The live `FieldError` under each missing field; focus moves to the first: "Pick the venue." "Tell us who's playing." "Pick the date." A past date (only from a restored draft): "That date has passed." A link that isn't a URL: "That link doesn't look right." | `02/form-errors-m`, `02/form-past-date-m` |
| 6 | Sending, failed, sent | The live states unchanged: fields dim to 55% with the spinner; the Signal lost banner with Try again and the draft saved; "Thanks. We got it." with one added line naming the venue ("We'll check The Church's calendar."), 440 wide on desktop. | `03/sending-m`, `03/failed-m`, `03/sent-*` |
| 7 | Duplicate | **Checked on Send, server side.** A listed show at that venue that night with a close artist match replaces Sent: a success-tone "We already have it" eyebrow, "Good news, it's listed.", the show's live Browse `EventRow`, Open the show, and "No, it's a different show" (sends anyway, flagged as a near match). Matching is **Eng**. | `03/duplicate-*` |
| 8 | Signed out | Feedback already posts to a members-only endpoint. A guest who taps a link goes to the live sign-in page with a new intent card ("Sign in to tell us about a show", the venue as eyebrow, "We'll bring you back with The Church picked.") and returns to the open sheet. | `03/signed-out-*` |
| 9 | Admin | **The live Operations › Feedback list and side panel.** New kind label MISSING SHOW (warning tone, so it reads apart from SUGGEST A VENUE) and a **Shows** chip between Ideas and Venues. Title "Artist, Venue". Fields: From, Also told us (repeat reports group), Venue, Date, Link, Last crawl, Listed that night, Sent from, then the note field. Buttons: **Add the show** (gradient, opens Add a show prefilled) and **Mark done** (outline); no GitHub. | `04/admin-missing-show-*`, `04/admin-shows-chip-d` |
| 10 | Done by itself | When a crawl lists a matching show, the item moves to Done with "The Dec 1 crawl listed it" beside the Done pill and the show under Listed that night. Reopen as today. The fan is not told. | `04/admin-crawl-found-d` |

## Decisions only Hugh can make (drawn on the recommendation)

1. **Members only.** Recommended, since feedback already is. Alternative: let guests send.
2. **Also a kind in Send feedback.** Recommended. Alternative: contextual entry points only.
3. **Upcoming dates only.** Recommended.
4. **Only venues we check.** Recommended; anything else goes to Suggest a venue.
5. **Done by itself, fan isn't told.** Recommended.

## Eng

- Duplicate match (venue + date, fuzzy artist) and grouping of repeat reports.
- Whether "Done by itself" runs at the end of each crawl or on event insert.
- Rate limit per account.

## Boards

| Section | Boards |
| --- | --- |
| 01-entry-points | ep-browse-end-m, ep-browse-empty-m, ep-search-empty-m, ep-venue-end-m, ep-venue-zero-m, ep-search-empty-320, ep-venue-d, ep-search-d |
| 02-form | form-filled-m, form-empty-m, form-errors-m, form-prefill-search-m, form-picker-m, form-past-date-m, form-filled-320, form-menu-kind-m, form-d |
| 03-states | sending-m, failed-m, duplicate-m, duplicate-320, sent-m, signed-out-m, duplicate-d, sent-d, signed-out-d |
| 04-admin | admin-missing-show-d, admin-shows-chip-d, admin-crawl-found-d, admin-missing-show-m |
