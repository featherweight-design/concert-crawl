# Readiness Review — B+ addendum 16, About in the account menu

**Verdict:** 🟡 Yellow
**Audited:** 2026-11-30
**Related:** PR #954 (`design/design_handoff_bplus_redesign/addendum-16/`, c72d53920); Hugh's rulings 2026-11-30 (row in App, static footer)
**Plan PR target:** TBD
**Method:** cold read by a fresh read-only subagent of the README, manifest and board text against `origin/main`, then each load-bearing claim re-checked by hand. Wording on the boards is placeholder and was not judged: it goes to copy-review.

## Summary

Buildable as drawn. The addendum adds one `MenuRow` to both branches of `MenuBody`, one localStorage key mirroring `feedback-menu-seen.ts`, and turns `UserMenuVersionFooter` into a static status line. Every file, component, token and route it names exists as named, `/about` is already public to guests, and guests already receive feature flags. No API, schema or migration change. There is no Design gap. Six eng-side clarifications follow, each settled by a drawn board or an existing pattern; the plan PR records them as decisions. One README phrase is loose (the flag-off footer, below) but the board text settles it.

## Per-dimension findings

### 🗺️ Scope clarity

- ✅ Six numbered rulings with their build change and boards. Option B (`04-option-b/*`) is marked record-only; the About page itself is out of scope ("Unchanged").
- ✅ Retiring the `release-notes` flag is named as separate cleanup, not part of this work.

### 🎭 State coverage

- ✅ Drawn: signed-in new and seen (desktop and phone), both New pills together, 320 × 568, keyboard focus (admin, desktop), guest new (desktop and phone), flag off, and the footer before and after.
- ✅ Storage blocked: the pill shows. `feedback-menu-seen.ts` already behaves this way.
- 🟡 Flag off: today `UserMenuVersionFooter.tsx:23-28` returns null when `release-notes` is off, so the whole footer disappears. The README says the row hides "as the footer link does today"; the `flag-off-m` board says "Footer shows the build either way". The board wins: the static footer drops its flag gate, and only the row is gated (clarification 1).
- 🟡 Settings footer: `03-footer/footer-spec` draws it once for phone and desktop. They render the same component; the only difference is the phone route's `endInset={28}` (`SettingsRoute.tsx`), which `SettingsRouteDesktop.tsx` does not pass. Keep that as is.
- 🟡 Loading: `useFeatureFlag` defaults on until the fetch lands, so the row paints at once and would drop if the flag reads off. The footer link behaves the same today. Accept it (clarification 6).

### 🔌 Data contract

- ✅ No backend change. `/about` is in the public-path list in `proxy.ts` (around line 95, with a comment naming the signed-out menu row). The page sits under `(protected)/(main)/about/` but makes no auth call, and that group renders for anonymous visitors, so a guest can open it today.
- ✅ Guests get flags: `use-feature-flags.ts` queries through the public client for everyone, and `release-notes` defaults on.
- 🟡 "Written by the About page on mount": the page is a server component, so it needs a small client child that marks the key (clarification 3).
- 🟡 "Until this device first opens `/about` by any route": the menu is mounted once in the layout and reads `feedbackMenuSeen` once on mount (`UserMenu.tsx` around 208-211), updating only on click. A visit by direct URL would leave the About pill stale until reload. The menu must re-read the key when it opens or the path changes (clarification 3).

### 🧱 Codebase fit

- ✅ `MenuRow`, `RowTile` and `NewPill` exist in `UserMenu.tsx`; `--accent` is defined in `globals.css`; lucide `Sparkles` is already used elsewhere in the app. No new colour, component or motion.
- ✅ Row order matches the code: signed in, How it works then About then Settings; guest, How it works then About then Terms.
- 🟡 `NewPill` renders `CONSUMER_COPY.userMenu.rows.sendFeedbackNew` (`UserMenu.tsx:1269`), so its label is tied to the feedback row. Give it a shared key or a `label` prop (clarification 4). The row needs `userMenu.rows.about`; the signed-out branch keeps its own keys, so either add a guest key or share one.

### ♿ Cross-cutting

- ✅ A static `div` leaves the tab order, as ruled; the menu's tab order is drawn (`about-focus-admin-d`).
- ✅ The pill adds "New" to the row's accessible name, as the Send feedback pill does today.
- ✅ No analytics, no performance concern.
- 🟡 `UserMenuVersionFooter.test.tsx` asserts the click to `/about` and the flag-off-renders-nothing case; both change. The footer's `ariaLabel` and `label` copy keys become dead (clarification 5).

### ⏰ Drift from reality

- ✅ Every file, component, copy key, route and token the README names resolves on `origin/main`: `UserMenuVersionFooter`, `MenuBody`, `MenuRow`, `RowTile`, `NewPill`, `feedback-menu-seen.ts`, `lib/definitions/about.ts`, the About route, `proxy.ts`. `lib/about-seen.ts` is new, as the README says.

### 📝 Decision log

- ✅ Both of Hugh's rulings are recorded in the README (row in App; footer not tappable), and PR #954's body repeats them.

## Gaps requiring a Design round-trip

None.

## Eng-side clarifications

1. **The footer drops its flag gate.** The static footer always renders; only the About row is gated on `release-notes`. Follows `03-footer/flag-off-m`. `useFeatureFlag` and `useRouter` leave the footer.
2. **The row is gated on `useFeatureFlag('release-notes')` in both branches of `MenuBody`.** Follows README item 5.
3. **Seen tracking.** `lib/about-seen.ts` mirrors `feedback-menu-seen.ts` (key `cc.about-seen`, storage blocked reads as unseen). The About page renders a small client child that marks it on mount; the row's click also marks it so the pill clears at once; the menu re-reads the key when it opens or the path changes, so a direct visit clears the pill too. Follows README item 3, "by any route".
4. **`NewPill` gets a shared copy key or a `label` prop,** so the About row's pill does not borrow the feedback key.
5. **Rewrite `UserMenuVersionFooter.test.tsx`** for the static footer and remove the dead `releaseNotes.versionFooter` keys. The component rename stays optional, per the README.
6. **The first-paint flicker is accepted.** The row may paint and then hide when the flag reads off, as the footer link does today.

## Decisions inherited

- About is a full `MenuRow` in App, straight after How Concert Crawl works, for signed-in and signed-out users (Hugh, 2026-11-30). Option B is not built.
- The version footer is a static status line in the menu and on Settings, out of the tab order, same strip height; it is no longer a way into `/about` (Hugh, 2026-11-30).
- New pill: the existing `NewPill`, until this device first opens `/about`; it sits beside the Send feedback pill and each clears on its own.
- The About page is unchanged. Retiring the `release-notes` flag is separate cleanup.
- All wording is placeholder: copy goes through copy-review (lane 47's copy pass), never back to Design.
