# Admin redesign · Design addendum 10 (2026-12-08)

The Health row on the phone More page. The base handoff's `07/more-mobile` (`boards/07-people-flags-operations/more-mobile.html`) draws an amber pill with a count on the Health row and never says what it counts or what zero looks like. #178 item 7 ([B+ addendum 2](../../design_handoff_bplus_redesign/addendum-2/README.md) admin item 7) says More counts are plain text and only Needs you carries a badge. This addendum settles the conflict: **item 7 stands**, and it defines the number. Hugh approved it as drawn on 2026-12-08, including both changes to Engineering's proposal (item 2).

Every board is **captured from the web app running locally** against a mock API, with the new detail line added as an uncommitted prototype on the live `AdminMoreList`. Everything else on each board is what is deployed today. `NN/board` means `screens/NN-<section>/board.jpg` (2x), with the live HTML in `boards/NN-<section>/board.html` (styles in `css/`, fonts in `media/`). **Wording in [brackets] is placeholder** and goes through `copy-review`.

| # | Item | Ruling | Boards |
|---|---|---|---|
| 1 | Form | **Plain text, no pill.** The count replaces the row's description in the same muted detail line Artists, Prices and Operations use. The handoff's amber pill on Health is dropped; Needs you stays the only badge. | `01/more-few-320`, `01/more-one-320`, `01/more-email-320`, `01/more-both-320` |
| 2 | What it counts | **Venues that Failed last night, are Blocked, or were paused by the crawler** (3 failures, `isAutoPause`), read from the same `groupVenues` the Health grid draws. **Not counted:** hidden venues, drafts, hand pauses (a pause with a reason), Robots.txt says no. **Email Failing is named beside the number, never added to it:** "[3 venues failing] · [Email failing]", venues first. Bouncing and Quiet are not counted. | `01/more-few-320`, `01/more-email-320`, `01/more-both-320` |
| 3 | Zero, large, unreadable | **Zero:** the row's description ("Venues, cost, email"), as every More row does at zero; no "0" and no all-clear line. **Large:** the same line (27 venues and email fit at 320; the line has no nowrap, so longer final copy wraps rather than cutting "Email failing" off). **A Health read fails:** the description, never a guess. | `02/more-zero-320`, `02/more-large-320`, `02/more-down-320`, `02/more-both-390` |
| 4 | Tap | **The whole row is the one tap target** and opens Health (`/admin`) at the top, where the Crawl and Email tiles and the Failed, Blocked and Paused groups sit. The count is not a separate link. | `03/health-both-320` |
| 5 | Desktop | **No change.** Desktop has no link to More; the sidebar's Health item keeps no count. `/admin/more` still renders at desktop width if opened by URL, with the same line. | `04/health-both-1280`, `04/more-both-1280` |

## Changes to Engineering's proposal (approved by Hugh)

Engineering proposed Failed + Blocked + Paused venues, plus 1 if Email is Failing, hidden excluded. Two changes:

- **Hand pauses don't count.** A pause with a reason is one an admin chose (waiting on permission, site moved), so there is nothing on Health to do. A pause the crawler made after 3 failures does count.
- **Email is named, not added.** A "4" that is three venues and email reads as four venues.

## Notes for the build

- `AdminMoreDetails` gains the Health facts (venue count and whether email is Failing); `null` when `/v1/admin/crawl/status` or `/v1/admin/venues` fails, which draws the description. A failed `/v1/admin/notifications/delivery` read counts as not Failing.
- Count with a model helper beside `groupVenues` in `health/health-model.ts`, over `lastNightWindow(now)`: `failed + blocked + paused.filter(autoPaused)`. Hidden and draft venues are already off those groups.
- Two copy entries in `shell.more.details`: the venue count (singular and plural) and the email part. The join is " · ".
- Update the `detailFor('health')` comment in `AdminMoreList.tsx`, which says no count is drawn for Health.
- Board sources, the prototype patch and the mock-API harness: `admin-addendum-10/` in project files (`harness/boards.py`, `harness/fixtures.js`, `prototype.patch`, `mkreview.py`).

## What this supersedes

The amber pill on the Health row in `07/more-mobile`. That board stays in place as reference and is not edited. `01/more` and addendum 3's `08/more-interim-m` drew no pill and are unaffected; the interim board's "1 site check failing" line is replaced by item 2's wording.
