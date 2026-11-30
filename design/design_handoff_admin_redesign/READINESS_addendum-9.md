# Readiness Review — Admin addendum 9, Mark cancelled without the refund field

**Verdict:** 🟡 Yellow
**Audited:** 2026-11-30
**Related:** PR #956 (`design/design_handoff_admin_redesign/addendum-9/`, db080795b); Hugh's rulings 2026-11-30 (no refund field; always point fans to the vendor, never promise our link leads to refunds); base handoff addendum 3 item 11 and addendum 4b item 7
**Plan PR target:** TBD
**Method:** cold read by a fresh read-only subagent of the README, manifest and board text against `origin/main`, then each load-bearing claim re-checked by hand. The subagent's first read was Orange; re-checking showed the two gaps it named are backend or build work the boards already cover, so the verdict is Yellow (reasoning under "Why not Orange"). Wording on the boards is draft and was not judged: it goes to copy-review.

## Summary

Buildable as drawn, with no Design round-trip. The fan-side change is small and every file, prop and test the README names exists. The admin side is larger than the README implies: today's Mark cancelled does not exist at all (the Cancelled pill is hard-disabled), so this PR builds the dialog and phone sheet rather than editing one. The ON THE FAN PAGE box needs two fields the admin event payload does not carry today, so the plan adds them to the API. No schema or migration change: nothing is stored. Seven eng-side clarifications follow, each settled by a drawn board or an existing pattern.

## Per-dimension findings

### 🗺️ Scope clarity

- ✅ Non-goals are stated: no column, no field, buttons, dialog width and the phone sheet unchanged. Building it, wording and the cron are out of scope here.
- ✅ The one "decision only Hugh can make" (box versus a body sentence) is drawn as recommended on all six admin boards and does not block the build. Build the box as a self-contained block so dropping it is a one-component delete.
- 🟡 Sold out is not mentioned (clarification 5).

### 🎭 State coverage

- ✅ Admin: desktop 1280, phone 390 and phone 320, plus the three link cases (ticket link, venue site only, no link).
- ✅ Fan side: the three link cases on phone. Desktop and the public share page are "same strings", and both render the shared `EventStatusCard` (`PublicEventDetail.tsx` and `EventDetailClient.tsx`), so no extra board is needed.
- ✅ Pending and failed-save states are already drawn by `EventConfirm` inside the dialog. The admin is always signed in.
- 🟡 Button order: the 390 and 320 sheets put Mark cancelled above Keep it; desktop puts Keep it first. This follows the base boards and `ConfirmDialog`'s existing sheet behaviour. No change.

### 🔌 Data contract

- ✅ No refund column or field exists in `packages/db/src/schema/events.ts` or in `eventPatchSchema` (`apps/api/src/routes/admin/lib/event-update.ts`). The ruling matches the code: the PATCH sends only `status: 'cancelled'`.
- ✅ The PATCH audits as `event.update` and fans out `watch.cancelled` on the transition, both covered by existing integration tests. "{N} Watchers" comes from `watchingCount` on `EventDetail` (`apps/web/src/components/admin/events/edit/event-detail.ts`).
- 🟡 The box needs the fan page's link chain, which is `ticketUrl`, then `eventUrl`, then `venue.websiteUrl`, each through `isSafeHttpUrl` (`apps/web/src/app/(protected)/(main)/events/[id]/page.tsx:215-219`). The admin `EventDetail` exposes `ticketUrl` raw, a derived `venueUrl` that skips the venue's own site, and no `eventUrl` or `venue.websiteUrl` (clarification 2). The README says "ticketUrl (then the venue URL)", which is looser than the fan page.
- ✅ No migration, so migration 0136 stays free.

### 🧱 Codebase fit

- ✅ `EventStatusCard.tsx`, `EventTicketCta.tsx`, `PublicEventDetail.tsx`, `EventDetailClient.tsx`, the signed-in event page, both tests (`EventTicketCta.test.tsx`, `LiveReportBanner.test.tsx`) and the `cancelledRefund` prop all exist as named. The README's removal list for `cancelledRefund` is complete.
- 🟡 `copy.refundInfo` is in `consumer/definitions/copy.ts`, but `cancelledBody.venue` is in `consumer/reporting/definitions/copy.ts`. Both change (clarification 6).
- 🟡 Comments in `EventTicketCta.tsx` ("a ticket link is refund info", the `CANCELLED_LINK_STYLE` note) go stale with the relabel; update them in the same PR.
- ✅ `ConfirmDialog`, `AdminCard` and the other admin primitives exist (imports at the top of `events/edit/StatusCard.tsx`). No new token, component or motion.

### ♿ Cross-cutting

- ✅ The 44px targets are unchanged because the buttons are unchanged.
- 🟡 The box is read-only and the fan's button is drawn small: render it as a non-interactive element with a visible "ON THE FAN PAGE" label, never a focusable button or link (the README already says it is not a link in admin).
- ✅ Audit and notification are covered by the existing PATCH (see Data contract).

### ⏰ Drift from reality

- 🟡 **Mark cancelled does not exist in admin today.** `events/edit/StatusCard.tsx:95-97` disables the Cancelled pill with the comment "Mark cancelled waits for its Refund info field (Hugh 4b#7)", and only the Hide and Postponed dialogs exist. The README's "Drop the refund input and its state from the dialog and sheet" describes code that is not there. The dialog is drawn (desktop, 390, 320), so this is build scope, not a Design gap (clarification 1).
- ✅ The mobile trigger question in `QUESTIONS-2026-11-12.md` ("without Cancelled on mobile, how does mark-cancelled-mobile open?") is already ruled: addendum 3 item 4, "every field, stacked. Cancelled opens the drawn mobile sheet."
- ✅ `cancelled_at` (0127) and the B+ A5 stale sweep do not touch this dialog.
- 🟡 Naming: `design_handoff_bplus_redesign/addendum-9` already exists, and the admin base README does not list the new addendum (clarification 7).

### 📝 Decision log

- ✅ The ruling and its follow-up are recorded in the README, and `addendum-3/README.md` already points to addendum 9.
- 🟡 Superseded sources are not marked: `QUESTIONS-2026-11-12.md` still reads open on the two refund rows, the base `manifest.json` still lists `06/event-edit-mark-cancelled-desktop` and `06/mark-cancelled-mobile`, and B+ `08/more-st-ev_canc_*` and admin addendum 2 `13-cancelled-variants` still carry the old strings. The addendum says its boards win; the plan treats them as superseded (clarification 7).
- ✅ New wording is marked draft; locked and tentative are distinguishable.

## Why not Orange

The two findings the cold read first rated Orange are not missing from the handoff. The dialog and sheet are drawn at every size, so a missing admin dialog is build scope. The host data is a backend change the plan makes (a read-only payload addition under the app's own API), and the fan page's chain is the pattern the box must copy. Sold out and the already-cancelled case are ambiguities that the existing `EventTicketCta` ordering and `ConfirmDialog` behaviour settle.

## Eng-side clarifications (Yellow only)

1. **Build the dialog and sheet, and enable the pill.** Replace the disabled Cancelled pill (`events/edit/StatusCard.tsx:95-97`) and add the Mark cancelled `ConfirmDialog` on desktop and the 390/320 sheet, following `HideEventDialog` and the Postponed dialog for structure. Remove the stale "waits for its Refund info field" comment. The PATCH sends `status: 'cancelled'` only.
2. **Resolve the box's link with the fan page's chain.** Add `eventUrl` and `venue.websiteUrl` to the admin `EventDetail` payload (read-only, no schema change), filter each with `isSafeHttpUrl` (`apps/web/src/lib/is-safe-http-url.ts`), and pick `ticketUrl`, then `eventUrl`, then `venue.websiteUrl`, as `events/[id]/page.tsx:215-219` does. A ticket-link hit gives the "Visit ticket vendor" box; any other hit gives the "Visit venue website" box; none gives the disabled "No tickets available". Prefer one shared resolver imported by both pages over two copies (the `feature-acceptance` sameness check). Show the host only.
3. **"Venue site only" means the fan page's fallback, not the admin's `venueUrl`.** The box follows what the fan sees, even for a show whose only link is `eventUrl`.
4. **Mark cancelled is never disabled by the link case** (README item 2). `ConfirmDialog` leaves confirm enabled by default; do not gate it on the box.
5. **Sold out:** `EventTicketCta` shows a disabled "Sold out" ahead of the venue link for a sold-out show with no ticket link. The box follows the same order and shows the fan's actual button, so it never promises a link the fan page would not render. If a sold-out show with a ticket link reaches the card, the ticket-link case wins, as on the fan page.
6. **Fan-side edits:** `copy.refundInfo` becomes the vendor label (draft, copy-review), and `cancelledBody.venue` and the `cancelledRefund` prop go from `EventDetailClient.tsx`, `EventStatusCard.tsx`, `events/[id]/page.tsx` and `PublicEventDetail.tsx`. `cancelledBody.venue` lives in `consumer/reporting/definitions/copy.ts`; `refundInfo` in `consumer/definitions/copy.ts`. Update `EventTicketCta.test.tsx` (`LiveReportBanner.test.tsx:28-32` for the venue variant) and the stale `EventTicketCta` comments. All new strings go through copy-review and stay in the copy files.
7. **Housekeeping the plan PR (or a docs PR beside it) records:** mark the superseded sources in item 7 above as superseded by addendum 9, and add the addendum to the admin base README with a note that `bplus/addendum-9` is a different handoff.

## Decisions inherited

- No refund field, column or stored value (Hugh, 2026-11-30). Nothing about refunds is stored or sent on the PATCH.
- The fan page always says to contact the ticket vendor for refund details and never promises that our link leads to refunds; the link button is the neutral "Visit ticket vendor" (Hugh, 2026-11-30, follow-up ruling).
- The venue variant "Check with the venue about refunds." is gone; one refund line serves every case, on signed-in, desktop and public share surfaces alike.
- The ON THE FAN PAGE box is drawn as recommended; the alternative (a body sentence only) stays open for Hugh and is a one-component deletion.
- Cancelled on the phone opens the drawn sheet (addendum 3 item 4).
- Mark cancelled sends one `watch.cancelled` notice and audits as `event.update`; both exist today.
