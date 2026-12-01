# Admin redesign, addendum 9 (build plan): Mark cancelled, with no refund field

**Brief.** Hugh ruled on 2026-11-30 (option (a)): there is no refund column and no refund field. The fan page always says "Contact your ticket vendor for refund details", and its link button is neutral ("Visit ticket vendor ›"), never a promise that our link leads to a refund. Design drew the admin side in `design/design_handoff_admin_redesign/addendum-9/` (README and boards `01-mark-cancelled`, `02-link-cases`, `03-fan-side`). READINESS is Yellow (`READINESS_addendum-9.md`, #960), with no Design gaps. No migration: 0136 stays free.

## What exists (read from `origin/main` at b2497a2aa)

- Admin `StatusCard.tsx`: the Cancelled pill is disabled with a stale comment ("waits for its Refund info field"). `StatusDialog` is `'postponed' | 'hide'`. Dialogs use `EventConfirm` (wraps `ConfirmDialog`; `ready` defaults to true).
- `PATCH /v1/admin/events/:id` already accepts `status: 'cancelled'`, audits `event.update` and fans out `watch.cancelled`. Integration tests exist.
- Admin `EventDetail` carries `ticketUrl` and a derived `venueUrl` (the admin "check the venue" link). It has no `eventUrl` and no `venue.websiteUrl`.
- Fan page `events/[id]/page.tsx` resolves the CTA link as `ticketUrl` then `eventUrl` then `venue.websiteUrl`, each through `isSafeHttpUrl`. `EventTicketCta` labels it "Refund info from the vendor ›" on a cancelled show with a ticket link. `cancelledBody.venue` and a `cancelledRefund` prop pick the banner body.

## Decisions (the seven Yellow clarifications)

1. **Mark cancelled is new in admin.** Build the dialog and the 390/320 sheet, enable the pill, delete the stale comment. The PATCH sends `status: 'cancelled'` only. Phone trigger follows addendum 3 item 4 (every field stacked; Cancelled opens the drawn sheet). Sheet button order: Mark cancelled above Keep it on 390/320; Keep it first on desktop, as `ConfirmDialog` does.
2. **One shared link resolver.** A pure function in `apps/web/src/lib/event-link.ts` returns `{ kind: 'ticket' | 'venue' | 'none', href, host }` from `{ ticketUrl, eventUrl, venueWebsiteUrl }`, each through `isSafeHttpUrl`. The fan page and the admin box both call it. The chain is not copied. Admin `EventDetail` gains `eventUrl` and `venue.websiteUrl` (read-only API fields; no auth change; no migration). The box shows the host only.
3. **"Venue site only" is the fan page's fallback** (`eventUrl` or `venue.websiteUrl`), not the admin's derived `venueUrl`.
4. **Confirm is never disabled by the link case.** `ready` stays true.
5. **Sold out is not drawn, and a cancelled show never reads it (the fan API sets `priceStatus` sold out only for an on-sale show), so the box has no sold-out case.** (Original reading, superseded:) The box follows `EventTicketCta` order: with a ticket link the ticket case wins; with no ticket link, a sold-out show shows the disabled "Sold out" ahead of the venue link. The resolver takes `soldOut` so both pages agree.
6. **Fan-side edits.** `copy.refundInfo` becomes the neutral vendor label (draft: "Visit ticket vendor"). Drop `cancelledBody.venue` and the `cancelledRefund` prop (`EventDetailClient`, `EventStatusCard`, `events/[id]/page.tsx`, `PublicEventDetail`). The banner body is always the vendor sentence. Update `EventTicketCta.test.tsx` and `LiveReportBanner.test.tsx`. Fix the stale `EventTicketCta` comments ("a ticket link is refund info", `CANCELLED_LINK_STYLE`).
7. **Docs housekeeping, a note only.** `design/` is reference, so nothing moves. Add a "Superseded by addendum 9" note to the admin handoff README index. Mark as superseded: `QUESTIONS-2026-11-12.md` refund rows, base `manifest.json` 06 cancelled boards, B+ `08/more-st-ev_canc_*`, admin addendum 2 `13-cancelled-variants`. Note that `bplus/addendum-9` is a different handoff (name collision). This lands in the plan PR.

**Box versus body sentence: the box, as drawn** (the recommended option, which the approved handoff assumes). The ON THE FAN PAGE box is a self-contained component (`CancelledFanPreview`), so dropping it for the body-sentence-only alternative is a one-component delete. It is a non-interactive `div` with the visible "ON THE FAN PAGE" label: not focusable, not a link in admin.

## Copy (through `copy-review`, in the build PR)

Admin strings live in `ADMIN_COPY.eventEdit` (admin copy is exempt from the em-dash rule). Fan strings change in `consumer/definitions/copy.ts` (`refundInfo`) and `consumer/reporting/definitions/copy.ts` (`cancelledBody`), and follow the em-dash rule. Draft wording from the handoff: body "{N} Watchers get one notice. The show stays listed as Cancelled until its date passes."; ticket "Opens {host}, this show's ticket link. Refunds are the vendor's to give."; venue "No ticket link, so fans get {host}, the venue's site."; none, disabled "No tickets available". Vocabulary stays locked (Watchers).

## Route by viewport inventory

| Route                      | State                                       | 390   | 320   | Desktop |
| -------------------------- | ------------------------------------------- | ----- | ----- | ------- |
| `/admin/events/[id]/edit`  | pills with Cancelled enabled                | yes   | yes   | yes     |
| same, Mark cancelled open  | ticket link; venue site only; neither       | sheet | sheet | dialog  |
| `/events/[id]` (signed in) | cancelled: ticket link; venue only; neither | yes   | yes   | yes     |
| `/e/[id]` (public mirror)  | cancelled, ticket link                      | yes   | yes   | yes     |

The sheet is `docs/superpowers/inventories/admin-mark-cancelled.json`. Needs an admin audit account and a seeded cancelled event in each link case on the scratch DB. `check-shared.mjs` confirms the fan page and the admin box import the one resolver.

## PR boundaries

- **PR 1 (this plan):** docs only. The plan and the clarification-7 notes. Green CI.
- **PR 2 (the build):** one PR, expected about 14 files and under 600 lines: resolver and its test; `EventDetail` fields and the admin API select; `StatusCard` pill, dialog and sheet; `CancelledFanPreview`; admin copy; fan relabel and test updates. If it passes about 20 files or 800 lines, split at the resolver (resolver, API fields and fan-side relabel first; admin dialog second), with no stacking: the second branches from `main` after the first merges.

## Per-PR acceptance

PR 2 carries `## Design review` (a row per drawn property, 🔸 for any detail resolved from a drawn pattern; no 🔸 row resolves itself on a UI difference), the contact sheet at phone and desktop, typecheck and lint, and a `## Claude review` with `## Copilot off`. The API change is a read-only payload, so it is not a risky PR unless a route's auth changes. After merge: staging checked read-only.

## Stop-and-report triggers

A real Design gap or a product call: stop that piece and report to the orchestrator with a recommendation. The sold-out box case becomes one only if the `EventTicketCta` order cannot be drawn from the boards.

## Next

Merge this plan, branch `feat/admin-mark-cancelled` from fresh `origin/main`, build PR 2.
