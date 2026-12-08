# Admin redesign · Design addendum 11 (drawn 2026-12-07, ruled 2026-12-08)

Two error states that shipped without a drawing. The designed error report (`boards/02-needs-you/bug-or-error-report`, `boards/07-people-flags-operations/feedback-error-report`) and the fan error page (B+ `12-error-page`, addendum-2 `18-error-page`) are unchanged. This addendum draws only the widths that were missing:

1. The in-app error screen (`ErrorReport` inside the app shell, `apps/web/src/app/(protected)/(main)/error.tsx` via `InAppError`) at desktop width. The phone version is B+ addendum-2 `18-error-page/error-in-app-m`.
2. The signed-in body of the global error page (`app/global-error.tsx`) at phone and desktop. Only the signed-out body was drawn (B+ `12-error-page/err-m-signedout`, `err-d-signedout`).

Every board is captured from the web app running locally (mock API, mocked Clerk), so it matches what is deployed. The one exception is `01/in-app-960-proposed`, captured from an uncommitted prototype of the change in item 1b. **No new wording.** Every string on these boards is the live copy; any change goes through `copy-review`.

`NN/board` means `screens/NN-<section>/board.jpg` (2x), with the HTML in `boards/NN-<section>/board.html` (live DOM snapshot, CSS and fonts in `boards/css`, `boards/media`).

| # | Item | Ruling | Boards |
|---|---|---|---|
| 1a | In-app error, desktop (1024 and up) | **As built.** The app header stays, and the page under it is the standalone desktop split: mark, ERROR, heading, body, Try again + Sign out, error ID on the left; the 440px Tell us card on the right, vertically centred. Card states (form, sending, sent, failed, refused) are the standalone desktop ones, B+ `12-error-page/err-d-*`. | `01/in-app-d`, `01/in-app-1024-d` |
| 1b | In-app error, 900 to 1023 | **Bug; fix approved by Hugh 2026-12-08.** The page splits at 900px, but the app shell keeps its phone layout (640px column, bottom nav) until `lg` (1024). In that band the copy column collapses, the card overlaps the buttons and the error ID breaks one character a line, and the phone rule that clears the bottom nav (80px foot) has already fallen away. **Fix:** inside the app shell, keep the phone layout (the `error-in-app-m` rules) until 1024, the shell's own breakpoint. The standalone page keeps 900. | `01/in-app-960-asbuilt`, `01/in-app-960-proposed` |
| 2 | Global error, signed in | **As built.** The bare page (logo bar, no app header, no bottom nav) with the Tell us card, which shows when Clerk's `__client_uat` cookie says signed in. The second action is **Go home**, not Sign out (addendum-3 B20a), and the body is the signed-out body ("Try again in a moment"), since there is no sign-out here. Phone: one centred column, card under the buttons, error ID last. Desktop from 900: the same split as 1a. Card states as B+ `12-error-page/err-m-*` and `err-d-*`. | `02/global-in-d`, `02/global-in-900-d`, `02/global-in-390-m`, `02/global-in-320-m` |

## Hugh's ruling (2026-12-08)

- **1b approved as drawn:** inside the app shell, the error page keeps its phone layout until 1024, the shell's own breakpoint. The standalone page keeps 900. (Rejected: widening the shell's column between 900 and 1023, which would change every page in the shell.)
- 1a and 2 approved as built.

## Notes for the build

- 1b is a CSS change in `StandaloneError.tsx` (`LAYOUT_CSS`) and `ErrorTellUsCard.tsx` (`CARD_CSS`): the in-app phone block runs to `max-width: 1023px`, and the desktop rules apply from 900 on the standalone page but from 1024 when `data-in-app` is set. A container query on the page's own width would do the same without two breakpoints. The comment in `apps/web/src/app/(protected)/(main)/error.tsx` and `LAYOUT_CSS` ("From 900px, where the nav is hidden") is wrong: the nav hides at 1024.
- At 320 the card's rail label wraps to two lines ("TELL US · / BETA"). It is live and drawn as is; flagging it for whoever next touches the card.
- The boards blur the heading. On load the heading takes focus (for screen readers) and some browsers draw a focus ring around it.
- Board sources: `admin-addendum-11/` in project files (harness notes, `prototype.patch`, `mkreview.py`). The harness is `missing-a-show/harness/` with the cookie-list `snap.js`.
