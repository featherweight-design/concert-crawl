# B+ addendum 16: About in the account menu — plan

**Handoff:** `design/design_handoff_bplus_redesign/addendum-16/` (PR #954). **Verdict:** 🟡 Yellow, `addendum-16/READINESS_addendum-16.md` (PR #958). **Rulings:** Hugh, 2026-11-30: a row in App after How Concert Crawl works, for signed-in and signed-out users; the version footer goes static, in the menu and on Settings.

## Scope

- The About row in `MenuBody` (`components/consumer/user-menu/UserMenu.tsx`), both branches, with a New pill until this device first opens `/about`.
- `lib/about-seen.ts`, and a client child on the About page that marks it.
- `UserMenuVersionFooter` becomes a static status line. Settings renders the same component, so it changes with it.
- Copy keys through copy-review in the build PR.

Out of scope: the About page itself, retiring the `release-notes` flag, any new feature switch, and Option B (`04-option-b/*`, record only).

**No release note.** The brief asked for a `releases.ts` entry, but release notes are retired: the file went in b60d97380 and the rule in a2717781f. The About page's cards (`lib/definitions/about.ts`) are the remaining surface, and the addendum leaves them unchanged.

## Decisions (the six Yellow clarifications)

1. **The footer drops its flag gate.** `UserMenuVersionFooter` always renders the dot and build, following `03-footer/flag-off-m` ("Footer shows the build either way"). `useFeatureFlag` and `useRouter` leave it. It becomes a `div`: no role, no label, no hover, not focusable. The strip height (10px vertical padding) and `endInset` stay.
2. **The row is gated on `useFeatureFlag('release-notes')`** in both branches of `MenuBody`, since the same flag 404s `/about`.
3. **Seen tracking.**
   - `lib/about-seen.ts` mirrors `feedback-menu-seen.ts`: key `cc.about-seen`, and blocked storage reads as unseen.
   - `components/consumer/whats-new/MarkAboutSeen.tsx` is a client child rendered by the About page. It marks the key on mount.
   - In the menu, the pill state starts `true`, so the server render carries no pill. The provider re-reads the key on mount, whenever the menu opens and whenever the pathname changes, so a visit to `/about` from anywhere clears the pill.
4. **`NewPill` takes its words from one shared key.** `userMenu.rows.sendFeedbackNew` is renamed `userMenu.rows.newPill`, and the feedback tests follow the rename. Both rows render the same pill, and one word for one thing keeps it one key.
5. **The footer test is rewritten** for the static footer: it always renders the build, has no button, and renders with the flag off. The dead `releaseNotes.versionFooter` keys are removed. The component keeps its name; the rename is optional and not worth the churn.
6. **The first-paint flicker is accepted.** The flag defaults on until the read lands, so the row can paint and then hide when the flag reads off. The footer link did the same.

## Build details

- **Row:** `MenuRow` with `href="/about"`. The leading tile is `RowTile` with tint `var(--accent)` and lucide `Sparkles` at `TILE_ICON_PROPS`. The trailing slot holds `NewPill` while unseen.
  - Signed in: Theme · How Concert Crawl works · **About** · Settings · Send feedback.
  - Guest: Share (once public) · Theme · How Concert Crawl works · **About** · Terms · Privacy. The guest row carries its tile as drawn (`guest-new-m`), although the guest How it works row has none.
- **Click:** marks seen and clears the pill at once, then navigates. The signed-in branch closes the menu the way the other link rows do.
- **Copy (placeholder, settled by copy-review in the build PR):**
  - `userMenu.rows.about` and `userMenu.rows.aboutHref`.
  - `userMenu.signedOut.about` and `userMenu.signedOut.aboutHref`, following how the How it works pair is held.
  - `userMenu.rows.newPill`.

## Route × viewport inventory

Two inventories, because the contact-sheet kit signs in or out per inventory:

- `docs/superpowers/inventories/bplus-a16-about-row.json`, signed in.
- `docs/superpowers/inventories/bplus-a16-about-row-guest.json`, signed out.

Widths are 320 × 568 (touch), 390 × 844 (touch) and 1280 × 900. All three themes are used.

| Row                    | Route                                      | Signed | Shows                                       | Board                                                     |
| ---------------------- | ------------------------------------------ | ------ | ------------------------------------------- | --------------------------------------------------------- |
| `menu-about-new`       | `/events`, open the account menu           | in     | About row with New, Send feedback beside it | `about-new-d`, `about-new-m`, `both-new-m`, `about-320-m` |
| `menu-about-seen`      | `/about`, then `/events` and open the menu | in     | About row, no pill (cleared by the visit)   | `about-seen-d`                                            |
| `settings-footer`      | `/me`, scrolled to the end                 | in     | static footer, inset for the Tell us tab    | `03-footer/footer-spec`                                   |
| `guest-menu-about-new` | `/events`, open the account menu           | out    | guest About row with New, static footer     | `guest-new-d`, `guest-new-m`, `guest-prelaunch-m`         |

These are walked by hand and recorded in the Design review table:

- keyboard focus order (How it works, About, Settings) and the footer out of the tab order (`about-focus-admin-d`);
- flag off (`flag-off-m`), which needs an admin flag toggle and so is not run on the shared scratch database. It is covered by unit tests instead.

## Tests (CI)

- `lib/about-seen.test.ts`: read and write, blocked storage reads as unseen and a blocked write is swallowed.
- `UserMenu.about.test.tsx`:
  - the row in both branches, in the drawn order, linking to `/about`;
  - the pill while unseen, none once seen;
  - a click marks it seen;
  - the pathname changing re-reads the key;
  - the flag off hides the row.
- `UserMenuVersionFooter.test.tsx`, rewritten per decision 5.
- `MarkAboutSeen` marks on mount.

## PR boundaries

1. **This plan** (docs only): green CI, then merge.
2. **The build**, `feat/about-menu-row`, one PR. It covers a single surface, the account menu and the footer it shares with Settings: about 10 files, under the size bar. It needs a cavecrew Claude review recorded under `## Claude review`, a `## Design review` table, and the contact sheets above from the lane's dev stack (ports 3020/3021). After merge, the staging sheet runs against the deployed commit.
