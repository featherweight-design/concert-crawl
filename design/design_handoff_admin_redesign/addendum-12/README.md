# Admin redesign · Design addendum 12 (drawn and approved 2026-12-23)

Two undrawn pieces of the admin: checking the ticket page of a price check, and changing and locking an artist's name. Hugh approved both as drawn ("Build both as drawn").

The boards are captured from the admin as deployed on 2026-12-23, run locally against a mock API with the new parts as a prototype. `NN/board` means `screens/NN-<section>/board.jpg` (2x). The sources (`prototype.patch`, the harness, the canvas) are in the project files under `design/admin-addendum-12/`.

| # | Item | Rule | Boards |
|---|---|---|---|
| 1 | **Check now**, Needs you | A "Ticket page" row at the top of CHECKED FOR YOU, drawn when the show has a ticket link. The result informs; it never picks the answer. | `01/panel-*` |
| 2 | **Check now**, Prices | The same check as one line under the two prices of each open check. | `02/tab-*` |
| 3 | **Name locked** mark, Change name | A lock and "Name locked" on a Matched row. The row menu gets "Change name…"; the phone gets a button, two to a row. | `03/*` |
| 4 | The name dialog | Saving always locks. An unchanged name reads "Lock name". A locked name says since when and offers Unlock, which keeps the name and the dialog. | `04/*` |

## Check now: the states

| State | Line | Second line | Button |
|---|---|---|---|
| Not checked | Not checked | none | Check now |
| Checking | Checking… | You can leave this page. | none |
| Price read | GA from $45.50, fees extra | Read today, 9:22 AM | Check again |
| No price | No price on the page | Read today, 9:22 AM | Check again |
| Seller's robots.txt says no | The seller doesn’t allow checks | Its robots.txt says no. Open the page yourself. | none |
| 401, 403 or 429 | The seller turned us away | It answered 403. Try again tomorrow, or open the page yourself. | none until the next day |
| Anything else | Couldn’t open the page | Tried today, 9:22 AM | Check again |

A check follows the crawl rules: robots.txt first and never overridden, our own user agent, one paced page request, no way around a refusal.
