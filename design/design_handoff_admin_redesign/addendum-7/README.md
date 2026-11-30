# Admin redesign · Design addendum 7 (2026-11-29)

Design's answers to the four states addendum 5's Health 1c boards never drew, raised by the build of `03/g5-no-budget` and `03/g6-venue-groups` (#897, its three "Open" rows) and by G4's Failing item. Hugh ruled that each comes back to Design rather than being decided in engineering.

`NN/board` means `screens/NN-<section>/board.jpg` (2x), with the HTML in `boards/NN-<section>/board.html`. The venue-group boards redraw addendum 5's `03/g6-venue-groups` panel with the same kit; the Needs you boards patch the drawn `02-needs-you` boards. Cards use `--bg-elevated` per admin addendum 4, 2a. Like earlier addenda, these boards win over a board they contradict. **All new wording is draft** and goes through `copy-review`; where #897 already built a string (`health.grid` in admin copy) the boards use it.

| # | Item | Ruling | Boards |
|---|---|---|---|
| 1 | Blocked venue with no run last night | **The line reads the block, not last night's run.** The code of the run that blocked the venue and `blocked_at`'s date: "Answered 403 · Nov 22" every night it is skipped. No code recorded: "Blocked since Nov 11". Neither: "Blocked". | `01/blocked-spec`, `01/blocked-no-run` |
| 2 | Hidden, expanded | **Opens in place**, inside the same dashed box, last in the panel. Rows are muted with a hollow dot and a ›, and open the venue's page (not the Runs tab). Lines: reason then date ("Venue closed · Nov 2", "Taken down · Oct 14"). The header is the toggle: show › becomes hide ⌃. Starts collapsed on every load. | `02/hidden-expanded` |
| 3 | Long group lines at 320 | **Stack, then truncate.** Under 720, a row with a line puts it under the name, one line each. If a line still does not fit, the part after the last "·" stays whole and the words before it take the ellipsis. Desktop keeps one line but the same tail rule. | `03/narrow-320-spec`, `03/groups-320-m` |
| 4 | Email Failing in Needs you | **Drawn at both sizes.** EMAIL tag (danger), "Now", "Emails aren't going out", "Resend · last good send 8:02 AM", the fact "The last 3 sends failed. Resend said 401 at 9:14 AM.", actions Send me a test and Email on Health (detail adds Resend status ↗). First in the list, under All only. Clears itself when a send goes through. | `04/email-failing-spec`, `04/needs-you-email-d`, `04/needs-you-email-m`, `04/email-item-m` |

## Decisions only Hugh can make

Each item is drawn on the recommendation below; say if any should go the other way.

- **Item 1:** a skipped blocked venue keeps its block's code and date. The alternative is a plain "Blocked · skipped" with no code, which loses the 403/429 that tells you whether to ask the venue or slow down.
- **Item 4, the filter:** Failing sits under All only, with no Email chip, since there is at most one email item. The alternative is an Email chip that appears only while the item is open.
- **Item 4, the order:** Failing goes first in the list, ahead of tomorrow's shows, because it is happening now and touches every fan email.

## 1. Blocked with no run last night

| Case | Line |
|---|---|
| Ran last night and got a 403 or 429 | Answered 429 · Nov 29 |
| Skipped; the blocking run recorded a code | Answered 403 · Nov 22 |
| Skipped; no code recorded (a manual flag, or a refusal with no HTTP status) | Blocked since Nov 11 |
| Skipped; no `blocked_at` either (older rows) | Blocked |

The row stays in BLOCKED every night it is skipped and still opens the venue's Runs tab, where the blocking run is the newest one. #897's `blockedLine(status, when)` already takes both parts; what changes is where they come from: the newest run with `reason = 'blocked_http'` for the code, and `venues.blocked_at` for the date, rather than `lastRun`.

## 2. Hidden, expanded

- **Lines:** "Venue closed · Nov 2" (the `hidden_reason` label and `hidden_at`), "Hidden · Oct 20" with no reason, "Hidden" with no record, "Taken down · Oct 14" for `removed_at`. Reason first, so the date survives truncation as in item 3.
- **The collapsed row** moves "show ›" to the right end of the dashed row, so the toggle sits in the same place open and shut. Its summary is still #897's `hiddenSummary`.
- **Under the list**, one muted line: hidden venues are not crawled, so they never count as failing or in "N venues crawled".
- **The toggle** is one button with `aria-expanded`; nothing remembers it between loads.

## 3. Lines at 320

Stacking applies to every phone width (under 720), not only 320, so there is one phone layout to build. At 320 every line #897 builds fits stacked (about 230px). On the phone the Hidden row stacks too: HIDDEN and show › on line one, the summary on line two. Nothing wraps to a third line.

## 4. Email Failing in Needs you

| Part | Ruling |
|---|---|
| Tag | EMAIL, danger. Urgency "Now" (danger). Right meta "Every email". |
| Title | "Emails aren't going out" |
| Line under | "Resend · last good send 8:02 AM" |
| One-line fact | "The last 3 sends failed. Resend said 401 at 9:14 AM." With no code on the newest failure, "at 9:14 AM" alone. |
| Actions | **Send me a test** (suggested, cyan tint): Operations › Emails' existing test send, to the signed-in admin. **Email on Health**: Health with the Email panel (on the phone, the Email sheet from `03/g12-*`). |
| Detail | What happened, Checked for you (the last 3 sends with their result, and the last good send), Who sees it, then Send me a test, Email on Health, Resend status ↗. |
| Clears | By itself when a send succeeds (a test counts), as the tile goes back to Sending. Snooze works as on every item. No Answered state or Undo. |

Bouncing and Quiet never become Needs you items.

## Notes for the build

- **Item 1** may need the crawl-status read to return `blockedAt` and the blocking run's code; #897 says it currently reads `lastRun.httpStatusCode` only.
- **Item 4**'s "Checked for you" rows assume the send log keeps the provider's status per send, which the G4 panel's "Last failure" row already shows.
- Board sources: `admin-addendum-7/a7.py` in project files (reads the drawn boards from the repo and patches them; render with `addendum-11/render.js`).
