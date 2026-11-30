# Admin redesign · Design addendum 9 (2026-11-30)

Mark cancelled, redrawn without the refund field. Hugh's ruling (2026-11-30) on addendum 3, 4b item 7: **no refund field.** The fan page keeps the vendor link because the vendor owns refunds. Follow-up ruling the same day: **always tell fans to contact their ticket vendor for refund info, but never promise that our link leads to it.** So the link is labelled for the vendor, not for refund info, and the cancelled card says the same refund line in every case. These boards replace `06/event-edit-mark-cancelled-desktop` and `06/mark-cancelled-mobile` and answer `QUESTIONS-2026-11-12.md` rows "Refund info on Mark cancelled" and "mark-cancelled (both)": nothing is stored, so no column is needed.

`NN/board` means `screens/NN-<section>/board.jpg` (2x), with the HTML in `boards/NN-<section>/board.html`. The desktop and 390 boards patch the drawn base boards (field out, body changed, box in); nothing else on them moves. **New wording is draft** and goes through `copy-review`.

| # | Item | Ruling | Boards |
|---|---|---|---|
| 1 | Mark cancelled, both sizes | **No Refund info field.** Body: "{N} Watchers get one notice. The show stays listed as Cancelled until its date passes." In the field's place, a read-only **ON THE FAN PAGE** box shows the fan's button, drawn small, and one line saying where it goes. Buttons, dialog width and the phone sheet are unchanged. | `01/change-spec`, `01/mark-cancelled-d`, `01/mark-cancelled-390-m`, `01/mark-cancelled-320-m` |
| 2 | The three link cases | The box follows `EventTicketCta`: a ticket link gives **Visit ticket vendor ›** on that link ("Opens {host}, this show's ticket link. Refunds are the vendor's to give."); venue site only gives **Visit venue website ›** ("No ticket link, so fans get {host}, the venue's site."); neither gives the disabled **No tickets available**. Mark cancelled is never disabled by the link case. | `02/link-cases`, `02/venue-only-390-m` |
| 3 | Fan side | **One refund line, a neutral vendor button.** The cancelled card's second line is always "The show's off. Contact your ticket vendor for refund details." (the venue variant "Check with the venue about refunds." goes). The ticket-link button reads **Visit ticket vendor ›** instead of "Refund info from the vendor ›", same link. Venue site only and no link keep their buttons. Same strings on desktop (`08/more-st-ev_canc_d`) and the public share page. These boards win over B+ `08/more-st-ev_canc_m`, `_d` and addendum 2 `13-cancelled-variants`. | `03/fan-spec`, `03/fan-ticket-link-m`, `03/fan-venue-site-m`, `03/fan-no-link-m` |

## Decisions only Hugh can make

- **The ON THE FAN PAGE box** is drawn as recommended, so the admin sees the outcome of the ruling before confirming. The alternative is no box and a body sentence only: "Fans get Refund info from the vendor, on the ticket link."

## Notes for the build

- **Fan side (code change):** `copy.refundInfo` becomes the vendor label ("Visit ticket vendor", draft for copy-review); drop `cancelledBody.venue` and the `cancelledRefund` prop so `EventStatusCard` always uses the vendor line, in `EventDetailClient`, the signed-in event page and `PublicEventDetail`. Update `EventTicketCta.test.tsx` and `LiveReportBanner.test.tsx`.
- Drop the refund input and its state from the Mark cancelled dialog and sheet; the PATCH sends no refund value.
- The box reads the event's `ticketUrl` (then the venue URL) with the same safe-URL filter the fan page uses, and shows the host only. It is not a link in admin.
- Board sources: `admin-addendum-9/a9.py` in project files (reads the base boards from the repo and patches them; render with `addendum-16/render.js`).
