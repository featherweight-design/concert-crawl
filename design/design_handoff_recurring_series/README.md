# Recurring series: nights that aren't bands

Some venues list recurring nights that are not bands, such as BASS BINGO and Swing Nights. The crawl reads the venue's performer field and saves each one as an artist, so today it gets an artist page, a Follow button, a place on the bill and in artist search, the same as a touring act. This is the rule for them.

- **Live canvas (review here):** https://claude.ai/artifact/RibajDtBzzMWfawcsemcdM
- `boards/<name>.html`: every board as a static snapshot of the running app (styles in `css/`, the app's own fonts in `media/`). `screens/<section>/*.jpg`: 2x shots. `manifest.json`: section, name, title, note, size.
- **How these were drawn.** The web app and API ran locally on the seed, plus BASS BINGO (Cervantes', Fridays, one night with Wooli as guest), Swing Nights (Globe Hall, Wednesdays) and Sunday Jazz Jam (Hi-Dive, not yet ruled). Section 0 is captured as deployed. The new parts were added as an uncommitted prototype on the live components (`rowChips`/`MetaRow`, the event page, `SearchResultsState`, admin `ArtistsClient`, `ToCheckRow`, `MatchedRows`), with Not an artist standing in for the new verdict. Prototype patch and harness: `/mnt/project-files/design/recurring-series/` in project files; none of it is committed here.
- All new wording is draft and goes through `copy-review`. Locked words hold: **Follow** stays for artists, **Watching** for shows.

## Rulings

| # | Question | Ruling | Boards |
| --- | --- | --- | --- |
| 1 | Artist page, series page, or nothing? | **Nothing beyond the show, plus its other nights.** A series is a verdict on the `artists` row, not a new kind of page. Its nights stay listed as shows; the row loses its artist page, as Not an artist does today. The event page gains **More {series} nights** (the series' other upcoming nights, live `EventRow`s with Watch) above More at {venue}, which stops repeating them. An old `/artists/{slug}` link redirects to the next night, or the not-found page when none is listed. The title on the event page no longer links. | `02-event-page/*` |
| 2 | Label or marker? | **A neutral Series chip.** The genre chip's look (B+ rule 2: colour means status or price, never a kind of show), with a repeat mark where the genre has its dot. Label: the shared weekday ("Fridays") when every upcoming night falls on one, else "Series". On rows and search results it leads the meta line; on a row with a support line (budget 1) it takes the only slot. On the event page it reads "Series · Fridays" before the genre chips under the title. | `01-event-card/*`, `02/event-hero-m`, `04/search-*` |
| 3 | Can a fan follow a series? | **No, and no new word.** Fans Watch the nights they want; More {series} nights puts the next ones a tap away, with one line saying so. The series drops off On this bill, so Follow all counts real acts. A guest billed on a series night (Wooli) keeps Follow, their page, and the night on their page. Follows already on a row ruled a series stop counting, as for Not an artist. | `03-follow/*`, `02/event-swing-m` |
| 4 | Search and the artist index | **Never an artist.** Out of artist search (both scopes), the Follow someone rail on Browse, the onboarding picker and the sitemap. The nights still match show search by name and carry the chip; the result opens the next night. | `04-search/*` |
| 5 | Admin: mark and undo | **A Series verdict and tab; the crawl only suggests.** A row with one name at one venue on 3+ upcoming nights that share a weekday, and no Spotify match, shows **Looks like a series** (signal) in To check with the venue and count, and **Series** replaces Use selected as the primary. Not an artist stays. Nothing changes for fans until a person taps it (no confirm: it's one tap to undo). New **Series** tab between Matched and Not artists: venue, weekday, nights, next date, with **It's an artist** (back to To check, as on Not artists) and **Not an artist**. The Matched row's ⋯ menu gains **Series…** beside Not an artist… (not drawn). | `05-admin/*` |

## Decisions only Hugh can make (drawn on the recommendation)

1. **No way to follow a series.** Recommended: Watching each night covers it with no new word or notification. Alternative: a series subscription under its own word (for example "Remind me"), which needs a new notification and a place in My shows.
2. **The crawl only suggests.** Recommended. Alternative: the crawl applies it and admin undoes; a wrong call hides a real residency's page until someone notices.
3. **Old artist links go to the next night.** Recommended. Alternative: not found straight away, as Not an artist does today.

## Eng

- A `series` value on `artist_match_status`: human-set and sticky like `not_an_artist`, and it sets `hidden` so every artist surface already drops it (follows, artist info, search, sitemap). `It's an artist` lifts both, as for Not an artist.
- Events carry `series: { name, weekday | null }` (from the headliner's row) so rows, search and the event page can draw the chip; `/v1/events/:id/related` (or a sibling) returns the series' other upcoming nights.
- The suggestion: computed per crawl from upcoming events (same canonical name, one venue, 3+ dates, shared weekday, `matchStatus` not `matched`). Thresholds are a starting point.

## Boards

| Section | Board | Size |
| --- | --- | --- |
| 00-today | today-browse-m: Today · Browse | 390×844 |
| 00-today | today-event-bill-m: Today · the event page bill | 390×844 |
| 00-today | today-artist-m: Today · an artist page for BASS BINGO | 390×844 |
| 00-today | today-search-m: Today · search | 390×844 |
| 00-today | today-admin-d: Today · admin Artists, To check | 1280×860 |
| 01-event-card | card-browse-m: Browse · a series night | 390×844 |
| 01-event-card | card-browse-320: Browse · 320 | 320×700 |
| 01-event-card | card-browse-d: Desktop · Browse | 1280×860 |
| 02-event-page | event-hero-m: Event page · hero | 390×844 |
| 02-event-page | event-nights-m: Event page · More nights | 390×844 |
| 02-event-page | event-swing-m: A series night with no guest | 390×844 |
| 02-event-page | event-d: Desktop · event page | 1280×860 |
| 02-event-page | event-nights-d: Desktop · More nights | 1280×860 |
| 03-follow | follow-bill-m: On this bill · guests only | 390×844 |
| 03-follow | follow-bill-d: Desktop · On this bill | 1280×860 |
| 04-search | search-m: Search · bingo | 390×844 |
| 04-search | search-320: Search · 320 | 320×700 |
| 04-search | search-d: Desktop · ⌘K | 1280×860 |
| 04-search | index-rail-m: Browse · Follow someone rail | 390×844 |
| 05-admin | admin-tocheck-d: Admin · To check, the crawl's suggestion | 1280×860 |
| 05-admin | admin-series-d: Admin · the Series tab | 1280×860 |
| 05-admin | admin-tocheck-m: Admin · phone, To check | 390×844 |
| 05-admin | admin-series-m: Admin · phone, Series | 390×844 |
