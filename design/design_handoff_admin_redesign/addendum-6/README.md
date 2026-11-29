# Admin redesign · Design addendum 6 (2026-11-29)

Design's answers to the eight Add a venue pieces the boards never drew, so the held steps can ship: the Icon step (#865), the Guide step (#867), the Gone screen now that Go live publishes the guide (#868, merged), and the Source step's ticketing feed.

`NN/board` means `screens/NN-<section>/board.jpg` (2x), with the HTML in `boards/NN-<section>/board.html`. Boards that change a drawn state patch the drawn board (`05-add-a-venue`, and the phone addendum's gone-live); the rest use the same kit. Cards use `--bg-elevated` per admin addendum 4, 2a. Like earlier addenda, these boards win over a board they contradict. **All new wording is draft** and goes through `copy-review`; where a string is already built (copy.ts on main, or #867's branch) the boards use it.

| # | Item | Ruling | Boards |
|---|---|---|---|
| 1 | Custom-icon venue hero and its palette | **Drawn.** A venue's own glyph takes the palette of the setting it hangs in: the picker thumbnail's ground, from, to and halo pair, plus three stroke colours. Shape *n* takes stroke ((*n*−1) mod 3)+1, lead first. Replaces #865's interim six-colour cycle. | `01/custom-hero-palette-spec`, `01/custom-hero-d`, `01/custom-hero-m` |
| 2 | Hero setting default | **Confirmed as built** in #865: Basics' capacity type (through `nearestCapacityType`), Street when empty. One muted line under the chips says where the guess came from. The guess follows Basics until a chip is picked; then it is the admin's. | `01/hero-setting-default-spec`, `01/custom-hero-d` |
| 3 | Tap to write on the phone | **Inline**, #867's proposal: the row opens in place into the 16px textarea with hint and counter, Done closes it, one row open at a time, the footer bar hides while the keyboard is up. Not a sheet, not full screen. | `02/guide-tap-spec`, `02/guide-tap-to-write-m`, `02/guide-tap-drafted-m` |
| 4 | Badge words | **The desktop set on both sizes**: Drafted, Check this, Blank, Yours (as #867 built). The phone's "Yours to write", "Check it", "Skip" go. | `02/guide-badges-spec`, `02/guide-m` |
| 5 | Drafting, draft failed, Redraft failed | **Drawn**, with #867's built strings. Drafting: the pages tick off as they are read, Insider tip live, the chips as skeletons. Failed: a danger sibling of Nothing to draft from, with Try again and Write it myself. Redraft failed: an inline alert above the fields, nothing in them changes. | `02/guide-states-spec`, `02/guide-{drafting,draft-failed,redraft-failed}-{d,m}` |
| 6 | Gone live, the guide line | **Drawn.** One line under the crawl sentence with a status mark and #868's three built strings; draft and failed add **Open the guide ›** (the venue page's Guide tab). The Waiting on line or list agrees: the guide leaves it when published and names why when not. Nothing written: no line, as built. | `03/gone-guide-spec`, `03/gone-guide-{published,draft,failed}-{d,m}` |
| 7 | Ticketing feed fields | **Drawn on both sizes** from the venue Source tab's built feed fields: a Seller chip row of the three real feeds (VenuePilot, AEG, Live Nation) and "&lt;Venue&gt;'s venue ID on &lt;seller&gt;" with the built hints, under the radio. Test again reads the feed; a wrong ID turns the test card danger and Continue stays off. | `04/source-feed-spec`, `04/source-feed-d`, `04/source-feed-m`, `04/source-feed-wrong-id-m` |
| 8 | The radio's words | **Neither board's set: the venue Source tab's**, already built (`ADMIN_COPY.venueSource.read.modes`): "Ticketing feed", "VenuePilot, AEG or Live Nation. Fastest, no LLM cost." "None detected" goes, since there is no feed detection. | `04/source-words-spec` |

## Decisions only Hugh can make

- **Item 1** makes the palette follow the setting, so there is nothing new to pick. If you'd rather an admin picks a palette separately from the backdrop, say so and it becomes a second chip row.
- **Item 8** also moves the *page* radio to the Source tab's words ("Read the venue's calendar page", "HTML first, then JSON-LD, then Haiku if needed…"), because it is the same component. Say if Add a venue should keep its own page wording.

## 1. Custom-icon hero

The six palettes, as hexes (`ground`, `from`, `to`, halo outer/inner, strokes 1–3):

| Setting | ground | from | to | halo | strokes |
|---|---|---|---|---|---|
| Street | `#160D08` | `#FF6A3D` | `#FFB838` | `#FFB838` / `#7AE6FF` | `#FFB838` `#FF6A3D` `#7AE6FF` |
| Outdoor | `#140C22` | `#FFB838` | `#FF6A3D` | `#FF6A3D` / `#A075FF` | `#FFB838` `#FF6A3D` `#A075FF` |
| Arena | `#06101F` | `#4DA3FF` | `#7AE6FF` | `#7AE6FF` / `#FF7BD4` | `#7AE6FF` `#4DA3FF` `#FF7BD4` |
| Theater | `#1A0B0A` | `#FFE36B` | `#FF6A3D` | `#FF6A3D` / `#FF7BD4` | `#FF6A3D` `#FFE36B` `#FF7BD4` |
| Club | `#06121C` | `#FF7BD4` | `#7AE6FF` | `#7AE6FF` / `#FFE36B` | `#7AE6FF` `#FF7BD4` `#FFE36B` |
| Gallery | `#120A1E` | `#C9F26E` | `#FF7BD4` | `#FF7BD4` / `#7AE6FF` | `#FF7BD4` `#C9F26E` `#7AE6FF` |

These are the picker thumbnails' own colours (`05/all-six-settings`), so the hero always matches the thumbnail chosen. They replace the single `CUSTOM_NEON` with a table keyed by setting. A shape is one SVG element: a path with several `M` segments stays one colour. Glow, halo radii and stroke width are the built `CustomNeonHero`'s. Light theme washes pale like the other heroes (addendum 2, item 16).

## Notes for the build

- **Item 3.** The footer hiding while the keyboard is up is `visualViewport` height, not a new breakpoint.
- **Item 7.** The fields save to the same columns the Source tab writes (`api_provider`/`api_account_id` for VenuePilot, `platform`/`platform_venue_id` for AEG and Live Nation). The calendar page field stays above the radios: it is still the venue's calendar, the link fans see, and the page robots.txt is checked for.
- Board sources: `admin-addendum-6/a6.py` in project files (reads the drawn boards from the repo and patches them).
