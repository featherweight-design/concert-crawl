# B+ addendum 14: the seven open asks

Source: `design/design_handoff_bplus_redesign/addendum-14/` (README, boards, `stamps-light-ink.json`). Readiness: Yellow for 3a, 3b, 3c, 3e, 3f and 3g; Green for 3d (the no-image show card, commit 8e12d60ea). Hugh, 2026-11-29: complete the redesign for users and admin; this plan is the user-app half of addendum 14. Admin, auth and the changelog work belong to lane a6. No release note (Hugh, 2026-11-29: none before launch).

## Status of the open question

Item 3a (Light stamp contrast) went back to Design on 2026-11-27 and was answered the same day: the README now carries a correction and `stamps-light-ink.json` holds the values for all 21 glyphs and the seven fallback accents, checked on Light `--bg` and `--surface-1`. It is **in scope**, not skipped.

## Gaps the readiness verdict named, and how each resolves

None needs Design or Hugh. Each is settled from a drawn board.

- **3b, glow values per theme.** `02/page-glow-d` prints them: Electric #BC77F2 15% and #7AE6FF 9%; Light #E0297A 7% and #0080A0 5%; Jade #9B5CFF 14% and #1FFFC2 7%; Pulse #FF2EC8 15% and #C8FF2E 6%; Forge #C8211A 16% and #ECDCC4 5%; Blue Note #E83A6E 12% and #4DA3FF 10%; Drip #FF7A1A 12% and #2EFF6B 6%; Cedar #C8A04A 12% and #D89A8A 8%; Gloss #FF5BA1 14% and #C8D4E0 6%. Geometry is Electric's (1100x650 top left, 900x650 bottom right). The ramp is "3% lighter than `--bg` to `--bg`", Light from white; I compute it per theme with `color-mix`, so no new hex.
- **3c, which sheets get the grabber.** The rule is "every sheet that drags, none that don't". The board names the account sheet, `BottomSheet`, `ModalShell` and the calendar jump picker. Code also drags `FilterSheet`, `PhoneFilterSheet` and `DeleteAccountSheet` (all use `useSheetDrag`), so they take it too. `ShareSheet`, `ShareAppSheet` and `VerifySheet` draw a decorative grabber but do not drag (they close by the X or Escape), so theirs goes. Recorded as a 🔸-free match against the rule, not a call.
- **3g, ring and stripe values.** Taken from the `07/profile-no-handle-m` and `-d` board CSS: ring `--border-strong` to `--fg-muted`, 4px cutout unchanged, banner stripes at the muted opacity the board draws. Where the board HTML is silent I match the handle-present card's geometry.

## PR split

Seven PRs, each independent (no stacking, any merge order), each under about 20 files and 800 lines. Build order is lowest risk first.

| #   | PR                                                          | Item | Files (est.) | Touches                                                                                                                                                                                                                                                                                                                                                                              |
| --- | ----------------------------------------------------------- | ---- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | feat(web): generated artist art behind a no-image show card | 3d   | 4 to 5       | `ShowFan.tsx` (scale `hero`, fade over the art, drop the `--surface-1` fill), `EventImage.tsx` (fade-in over the art instead of the skeleton, cut under reduced motion), their tests                                                                                                                                                                                                 |
| 2   | feat(web): clear button beside Esc in the desktop palette   | 3e   | 3 to 4       | `SearchPalette.tsx`, copy file only if a string is new (the clear label already exists), test                                                                                                                                                                                                                                                                                        |
| 3   | feat(web): neutral profile card when there is no handle     | 3g   | 5 to 7       | `AvatarRing.tsx`, `Avatar.tsx`, `EditProfileForm.tsx`, `SettingsRouteDesktop.tsx`, `definitions/copy.ts` (Pick a handle, through `copy-review`), tests                                                                                                                                                                                                                               |
| 4   | feat(web): page glow on every theme                         | 3b   | 4 to 5       | `theme/themes.ts` (`--glow-1`, `--glow-2`), `globals.css` (`.page-ambient::before` for all themes), `(main)/layout.tsx` if the class is missing there, theme test                                                                                                                                                                                                                    |
| 5   | feat(web): darker stamp ink on the Light theme              | 3a   | 10 to 14     | `venue-glyph/definitions/glyphs.ts` (21 entries) and `lib/passport/stamp.ts` (fallback accents) get `lightRing` and `lightText`; `stampColorsFor` returns both; stamp consumers (`VenueStamp`, `BookletStamp`, `PassportStamp`, `GoingButton`, `GoingNudge`, `HistoryItem`, `WentPill`) pick by theme through a CSS variable pair; tests including a contrast check against the JSON |
| 6   | feat(web): one grabber for every draggable sheet            | 3c   | 12 to 16     | New shared grabber (36x4, radius 2, 8px from the top, `--fg-muted` 45%, 70% while dragging) in `components/ui`; used by `UserMenu`, `BottomSheet`, `ModalShell`, `JumpPicker`, `FilterSheet`, `PhoneFilterSheet`, `DeleteAccountSheet`; removed from `ShareSheet`, `ShareAppSheet`, `VerifySheet`; drag state wired from `useSheetDrag`                                              |
| 7   | feat(web): size the launch animation to a desktop window    | 3f   | 3 to 4       | `LaunchAnimation.tsx`, `launch.css`; 128px start, 50% of the shorter side, lands on the 28px header mark; phone sizes under 600 wide                                                                                                                                                                                                                                                 |

Decision for PR 5: the Light ink applies only where the surface follows the user's theme. The share-card PNG routes render a fixed dark card, so they keep the board hex.

## Route x viewport inventory

Contact sheet per PR at 320, 390 and 1280 (phone 390 is the touch width); signed-in routes stay out of the public PR.

| Route or surface                                                              | 3d  | 3e  | 3g  | 3b  | 3a  | 3c                  | 3f  |
| ----------------------------------------------------------------------------- | --- | --- | --- | --- | --- | ------------------- | --- |
| `/` invite landing (fan)                                                      | x   |     |     | x   |     |                     |     |
| Desktop palette (Cmd/Ctrl+K)                                                  |     | x   |     |     |     |                     |     |
| `/settings` (phone), settings panel (desktop)                                 |     |     | x   | x   |     | x (delete sheet)    |     |
| `/` browse, `/venues`, `/search`, `/calendar` (shell glow)                    |     |     |     | x   |     | x (filter, jump)    |     |
| Passport and booklet, `/history` (Concerts), event page going stub, Went pill |     |     |     |     | x   |                     |     |
| Account menu sheet (phone) and popover (desktop)                              |     |     |     |     |     | x                   |     |
| Share sheets, verify sheet                                                    |     |     |     |     |     | x (grabber removed) |     |
| Standalone cold start                                                         |     |     |     |     |     |                     | x   |

3b and 3a add a theme axis (all nine for glow, Light plus Electric for stamps), taken at 390 and 1280.

## Proof

One ui-probe per behavioural or geometric claim, each shown failing with the fix reverted, at 320 and 390 (and 1280 where the surface exists): the fade (3d), x clears and keeps focus, Esc closes, tab order field then x then rows (3e), ring and banner overlap (3g), grabber box and position and the 70% while dragging, absence on non-draggable sheets (3c), animation start and end rects (3f, standalone window sizes 800x600, 1920x1080 and under 600). Unit tests import their strings; stamp ink gets a contrast assertion over the JSON. Import-equality: after PR 6, every sheet that imports `useSheetDrag` also renders the shared grabber (a test greps for it).

## Copy

Only 3g adds a string (the Pick a handle link and the name-as-handle line); it goes through `copy-review` before the PR opens. 3e reuses the existing clear label. No em-dashes.

## Risks

- 3a touches ten call sites; the pair-of-variables approach keeps the colour decision in CSS so no component needs the theme.
- 3c removes three decorative grabbers; this follows the ruling ("a sheet that can't be dragged has no grabber"), and is called out in the PR body.
- 3f is cold standalone start only, which a normal browser tab never shows; the probe emulates the display mode and the contact sheet records it.

## Next

On approval: build PR 1 (3d) in `.worktrees/<branch>` from `origin/main`, one PR at a time, each merged on green before the next starts.
