# Admin redesign · Design addendum 8 (2026-11-30)

Design's drawing of the same-night duplicate warning on admin Add a show, the new-scope item admin addendum 5's plan carried and Hugh approved on 2026-11-30. A first pass is already built (`AddShow.tsx`, from B+ addendum 5 `04/add-show-errors-d` and admin addendum 3 `11/add-a-show-lineup-d`, which drew it two different ways). These boards settle one version and draw what neither did: how the existing show is named, what "add anyway" looks like, when the card appears, hidden and cancelled shows, and the phone at 390 and 320.

`NN/board` means `screens/NN-<section>/board.jpg` (2x), with the HTML in `boards/NN-<section>/board.html`. The desktop boards patch addendum 3's `11/add-a-show-lineup-d` (its shell and side panel); the phone boards use the same kit. Cards use `--bg-elevated` per admin addendum 4, 2a. Like earlier addenda, these boards win over a board they contradict, including `04/add-show-errors-d` and `11/add-a-show-lineup-d` on this card. **All new wording is draft** and goes through `copy-review`; Concert Crawl's copy review owns the final words.

| # | Item | Ruling | Boards |
|---|---|---|---|
| 1 | The warning | **An amber card under the Date, Doors and Show row, never a block.** Lead: "Mission Ballroom already has a show on **Fri, Dec 4**." Then one row per show already that night: headliner (bold), "8:00 PM · From the crawl" or "Added by hand", and its own **Open it ›**. Foot: "Add anyway adds yours as well. Nothing is merged." | `01/warning-spec`, `01/warning-d`, `01/warning-390-m`, `01/warning-320-m` |
| 2 | The two ways out | **Open it** opens that show in Event edit and closes Add a show (the draft is dropped). **Add anyway** is the form's own primary, relabelled from Add show while the card shows; saving opens the new show in Event edit with the toast "Added. Mission Ballroom now has 2 shows on Fri, Dec 4." The API's exact-key 409 is the only block. | `02/ways-out-spec`, `02/add-anyway-d`, `02/add-anyway-390-m` |
| 3 | When it appears | **Both.** Once a venue and a date are both set, whichever comes second, and again when either changes. Hidden shows still warn (muted row, "Hidden from fans"); cancelled shows never do. | `03/when-spec`, `03/hidden-cancelled`, `03/hidden-320-m` |

## Decisions only Hugh can make

Each item is drawn on the recommendation below; say if any should go the other way.

- **Item 2, the button:** Add show reads **Add anyway** while the card shows, so the admin sees they are choosing to add a second. The alternative keeps the label "Add show" and leaves the card to say it, which is what is built today.
- **Item 2, Open it:** drops the draft, as built, because the show you meant is already there. The alternative opens the existing show in a new tab and keeps the form, which suits the rarer case of checking before adding.
- **Item 3, hidden:** a hidden show still warns. The alternative is to skip hidden shows, but its crawl key is still taken and unhiding it is usually the fix, so skipping it invites a second listing that fans then see beside nothing.

## 1. The warning

| Part | Ruling |
|---|---|
| Place | Under the Date, Doors and Show row, above Ticket link, at every width. It is about the night, so it sits under the field that sets it. |
| Tone | `--warning` at 8% fill and 40% border, the calendar icon in `--warning`, `role="status"`. Never `--danger`, never disables anything. |
| Lead | "{Venue} already has a show on {date}." With two or more: "already has 2 shows". The date is bold and never wraps across lines. |
| Rows | One per show that night, the likeliest first (same headliner or title as typed, then by show time), on `--bg` at 55%. Up to 3; past that, a link "See all 5 on Events ›" opens Events filtered to the venue and night. |
| Headliner | The show's first headliner, bold; its title when it has no lineup. One line with an ellipsis. |
| Meta | "8:00 PM · From the crawl" or "Added by hand". No show time: "No show time". |
| Open it › | Secondary, 28px, at the row's right end. At 320 (under 360) it drops under the row, full width, 36px. |
| Foot | "Add anyway adds yours as well. Nothing is merged." Once, muted, under the rows. With a hidden show only: "Add anyway adds yours as well. Hidden shows stay hidden." |

## 2. Open it, or add anyway

- **Open it** opens that show in Event edit. On desktop the side panel closes; on the phone the full-screen form is replaced by Event edit, and Back returns to Events.
- **Add anyway** is the same gradient button in the same place, with the same field errors. When the card goes, it reads Add show again. A saved show opens in Event edit as today, with the toast. Both shows then sit on that night on Events, each its own row. No Needs you item and no flag.
- **The exact match (the 409):** a show already holds this exact venue, date, headliner and show time, so the database can't hold two. After Add anyway is pressed the same amber card reads "This show is already listed, with the same headliner and show time.", the row and Open it stay, the foot reads "Change the headliner or show time to add a second one.", and focus goes to Open it. Add anyway is off until the headliner or show time changes.

## 3. When it appears

| Case | What happens |
|---|---|
| Venue, then date | Shows once the date is picked. |
| Date, then venue | Shows once the venue is picked, in the same place. |
| Venue or date changes | The card goes at once and comes back if the new night has a show. |
| Title or lineup edited | Rows re-rank; the card stays up while the check runs, so it never flickers. |
| The check fails | No card. It is a warning only. |
| A past date | No card; the date error is the only thing to fix. |
| Hidden show that night | Warns. The row is muted (headliner in `--muted`) with a "Hidden from fans" tag. Open it lands on Event edit, where showing it again is one tap. |
| Cancelled show that night | No card, and the button reads Add show. A cancelled show doesn't hold the night or the crawl key. |

## Notes for the build

- **Already built:** the debounced check on venue, date and title (`DUPLICATE_DEBOUNCE_MS`), clearing on a new venue or date, no card on a failed check, cancelled excluded (`findDuplicates`), and the 409 path with focus on Open it. Keep those.
- **What changes:** the card shows every row (up to 3) instead of only the likeliest, each with its own Open it as a button rather than an inline link; the lead and foot copy; the primary's label while the card shows; the hidden row; the disabled Add anyway after a 409 until the headliner or show time changes; and the toast after an add anyway.
- **Data:** the duplicates read returns `title`, `showTime`, `manual` and `hidden`. It needs the first headliner too (falling back to the title), and a total count for "See all N".
- Board sources: `admin-addendum-8/a8.py` in project files (reads addendum 3's board from the repo and patches its panel; render with `addendum-11/render.js`).
