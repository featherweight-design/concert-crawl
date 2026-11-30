# Addendum 16 (2026-11-30): About in the account menu, replacing What's new

The Changelog and release notes are being retired. Today the only way into `/about` (the B21 feature page, `lib/definitions/about.ts`) is the 9px grey "About ›" on the right of the version footer at the bottom of the account menu (`UserMenuVersionFooter`). That is the spot the B+ board `bp-account` gave the pink, pulsing "What's new" link. This addendum moves About up into the menu as a real row, and the footer goes back to being a status line.

**Live canvas (source of truth for review):** https://claude.ai/artifact/1mhEyoamou4LBJKZVnqgZT

Boards are in `boards/` (HTML) and `screens/` (2x JPG), listed in `manifest.json`. Sources: project files `design/addendum-16/a16.py` (`python3 a16.py <dest>`, then `node render.js <dest>`; `mkreview.py` builds the canvas). **All wording on the boards is placeholder** for the copy writer. Sample handle and notifications only. Pink numbered markers and dashed `COPY TBD` tags are annotations, not UI. No new colours, components or motion.

## The rulings, in one table

| Item | Ruling | Build change | Boards |
|---|---|---|---|
| 1. About row | A full `MenuRow` in **App**, straight after How Concert Crawl works, linking to `/about`. RowTile with lucide `Sparkles` in `--accent` (What's new's pink). Label placeholder "About Concert Crawl" | New row in `MenuBody`, both branches; copy key `userMenu.rows.about` | `01-signed-in/*`, `02-signed-out/*`, `05-spec/about-row-spec` |
| 2. Signed out | Same row for guests, after How Concert Crawl works and before Terms. `/about` is already always-public in `proxy.ts`, so no sign-in wall | Same | `02-signed-out/*` |
| 3. New indicator | The existing `NewPill` (signal, 22px) on the About row until this device first opens `/about` by any route. Key `cc.about-seen` in localStorage, written by the About page on mount. Storage blocked: the pill shows. Can sit alongside the Send feedback pill; each clears on its own | `lib/about-seen.ts` (mirror of `feedback-menu-seen.ts`); About page marks seen | `about-new-d`, `about-new-m`, `both-new-m`, `guest-new-*` |
| 4. Version footer | Stays, goes quiet: grey dot and build only. No "About ›", no chevron, not a button, out of the tab order. Same strip height. Applies in the menu and on Settings (phone and desktop), which render the same component | `UserMenuVersionFooter` becomes a static `div`; rename optional | `03-footer/footer-spec`, every menu board |
| 5. Flag | The row hides with the `release-notes` flag, as the footer link does today (the flag still 404s `/about`). Retiring the flag is separate cleanup | Gate the row on the flag | `03-footer/flag-off-m` |
| 6. The About page | Unchanged | None | none |

## Decisions only Hugh can make

- **Row or footer.** Drawn as recommended: a full row (items 1 to 4). **Option B** (`04-option-b/*`) keeps About in the footer's right slot, restyled exactly as What's new was (pink label, pulsing dot while new). Cheaper, but it stays 9px at the very bottom, which is the problem today.
- **Footer tap target.** Drawn as static. Alternative: leave the footer as a second way into `/about`.

## Phone and keyboard

- Phone is the bottom sheet at 390; at 320 × 568 the sheet scrolls as today, and the label plus pill fit with room to spare (`about-320-m`).
- Desktop tab order follows the list: How Concert Crawl works, About, Settings. Focus ring is the usual signal outline (`about-focus-admin-d`).

## READINESS

**Verdict: READY** once Hugh picks row or footer. One new row on an existing component, one localStorage key, one footer simplification. No API change; copy goes through copy-review.
