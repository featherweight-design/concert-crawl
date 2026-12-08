# Readiness Review — Admin redesign addendum 11 (error screens)

**Verdict:** 🟡 Yellow
**Audited:** 2026-12-07
**Related ticket(s):** PR #996 (addendum 11)
**Plan PR target:** docs/superpowers/plans/2026-12-XX-error-screens-addendum-11.md

## Summary

Addendum 11 draws two error states that shipped undrawn (in-app error at desktop; signed-in global error at phone and desktop) and records a 900-1023px app-shell layout bug with a Hugh-approved fix (keep the in-app phone layout until 1024). Items 1a and 2 are "as built" and need no code change. Item 1b is a CSS and test change in StandaloneError and ErrorTellUsCard. No API, schema, token or copy change. Eng-side clarifications below go into the plan PR as decisions. No Design round-trip is needed.

## Per-dimension findings

### Scope clarity
- [✅] Three items, each with a ruling and boards; non-goals and the rejected alternative are stated.
- [🟡] The README names no tests or probes and does not list the routes. Both `(protected)/(main)/error.tsx` and `(protected)/(main)/crews/[crewId]/error.tsx` render InAppError and get the fix.

### State coverage
- [✅] In-app desktop at 1280 and 1024; as-built and proposed at 960; global signed in at 1280, 900, 390, 320. Card states inherit the drawn `err-d-*` / `err-m-*` boards.
- [🟡] The proposed band is drawn at 960 only. The 900 and 1023 edges are probed in the build.
- [🟡] In-app signed-out desktop (no card, Go home) is reachable at launch and is not drawn; it follows `err-d-signedout`.
- [🟡] The 320 card rail label wraps to two lines. Live, drawn as is, accepted.

### Data contract
- [✅] No API or schema change. Signed-in global state reads `__client_uat` via `hasClientSession`; both layouts are reachable from `signedIn`, `sessionLost`, `cardClosed` and `onSignOut`.

### Codebase fit
- [✅] Named files, CSS breakpoints (899/900) and the shell's `lg:hidden` bottom nav (1024) match the README.
- [🟡] The 900 desktop block carries generic rules (heading 44px, mark 88px, row actions, 1100px grid, Try again width) as well as the split. The in-app 1024 gate must cover all of them, and `CARD_CSS` must be scoped too.
- [🟡] Stale comments to fix: LAYOUT_CSS ("From 900px, where the nav is hidden"), InAppError JSDoc ("no board draws"), `(protected)/(main)/error.tsx` header ("Desktop is not drawn"). The README path `(main)/error.tsx` is `apps/web/src/app/(protected)/(main)/error.tsx`.
- [✅] No new copy or tokens.

### Cross-cutting
- [✅] Heading focus on mount is built; the focus ring is noted in the README.
- [🟡] The 80px nav clearance must hold 900-1023 in-app; needs a probe, not a screenshot.

### Drift from reality
- [✅] All files and components exist as named.
- [🟡] The README is dated 2026-12-08 against an audit on 2026-12-07; reconcile.
- [🟡] Board sources and `prototype.patch` live in project files, not the repo; the plan links their location.

### Decision log
- [✅] Hugh's ruling (2026-12-08) is recorded: 1b approved as drawn, widening the shell column rejected, 1a and 2 approved as built.

## Eng-side clarifications (Yellow)

- Item 1: Gate the desktop rules on in-app. Standalone keeps `@media (min-width: 900px)`; in-app applies the same rules from 1024 and keeps the phone rules to 1023. Generate both from one rule set so they cannot drift. A container query on the page's own width is the permitted alternative.
- Item 2: `CARD_CSS` desktop sizing follows the same gate: in-app below 1024 keeps the phone card (padding, radius, 22px heading, 44px chips).
- Item 3: In-app signed-out desktop follows `err-d-signedout`.
- Item 4: Update the three stale comments and the old "in-app phone rules stop at 900px" test.
- Item 5: Items 1a and 2 get no code change, only tests and a probe that lock the drawn behaviour.
- Item 6: The 320 rail-label wrap is not fixed here.
- Item 7: Fix the README path and date.

## Decisions inherited

- In the app shell the error page keeps its phone layout until 1024, the shell's own breakpoint; the standalone page keeps 900 (Hugh, 2026-12-08).
- Widening the shell column between 900 and 1023 is rejected.
- 1a and 2 are approved as built.
- No new wording; any copy change goes through `copy-review`.

## Build tasks (one PR, about 6-8 files, Sonnet)

PR: `fix(web): in-app error page keeps phone layout until 1024`
- `apps/web/src/components/standalone-error/StandaloneError.tsx`: in-app phone rules to `max-width: 1023px`; desktop block from 900 standalone and from 1024 in-app; generic rules must not apply in-app below 1024; fix the comment.
- `apps/web/src/components/consumer/error-report/ErrorTellUsCard.tsx`: scope `CARD_CSS` (in-app 1024, standalone 900); confirm the card can see the in-app flag.
- `InAppError.tsx` and `apps/web/src/app/(protected)/(main)/error.tsx`: update stale comments to point at boards `01/in-app-d` and `01/in-app-1024-d`.
- `StandaloneError.test.tsx`: rewrite the "in-app phone rules stop at 900px" test; add a test that generic 900 rules do not match in-app.
- `ErrorTellUsCard.test.tsx`: assert the scoped rules. `ErrorReport.test.tsx`: in-app signed-out check, only if not covered.
- ui-probe in `apps/e2e/probes/` (for example `in-app-error-breakpoints.mjs`): in-app error at 900, 960, 1023, 1024; no card/actions overlap, one-column copy, error ID not wrapping per character, actions clear of the 52px bottom nav at 900-1023; split layout with a 440px card from 1024; must fail with the fix reverted.
- Contact sheet: `(main)` error and `crews/[crewId]` error at 320, 390, 900, 960, 1023, 1024, 1280; `global-error` signed in at 320, 390, 900, 1280 as a no-change confirmation.
- Separate docs commit: fix the path and date in `design/design_handoff_admin_redesign/addendum-11/README.md`. This READINESS file goes in as its own doc PR before the plan PR.
