# Live password strength (custom auth addendum 1)

MODEL: opus. This is an auth path, the sign-up and reset forms (lane a6).

**Brief.** Hugh approved this on 2026-11-28, via the orchestrator. Port The 99's shipped meter exactly: `the-99` at `origin/main`, files listed below. Concert Crawl's handoff is `design/design_handoff_custom_auth/addendum-1/`.

Where The 99 and the addendum's boards differ, **The 99 wins.** These are Hugh's rulings of 2026-11-28 ("match The 99"):

| Addendum board | Built | Ruling |
|---|---|---|
| Four levels: Weak, Fair, Good, Strong; four segments | Three: **Weak** (zxcvbn 0 to 1), **Good** (2 to 3), **Strong** (4); three segments | Hugh, 2026-11-28, match The 99. Fair is dropped |
| Good and Strong in `--success` (open question 3) | `--accent` segments, word in `--accent-text` | Hugh, 2026-11-28, match The 99 |
| A level line under weak and fair | One `stillWeak` line, only when all three guides are met and the reading is still Weak | Hugh, 2026-11-28, match The 99 |
| Three guides (open question 2) | Kept | Hugh, 2026-11-28 |
| Settings change password (ruling 10, question 4) | Unchanged. Settings keeps Clerk's own screen | Hugh, 2026-11-28 |

Each of these goes in the UI PR's `## Design review` table as Hugh's ruling.

## Fixed facts

- **Clerk is the judge.** `min_zxcvbn_strength` is **2** on dev, staging and prod. I read it from each instance's public `/v1/environment` on 2026-11-28. Clerk refuses a zxcvbn score below 2, so the meter's Weak (0 to 1) is exactly what Clerk refuses. No Clerk setting changes.
- **Dependencies, pinned exactly:** `@zxcvbn-ts/core` **4.3.0** and `@zxcvbn-ts/language-common` **4.2.0**. Only the common pack is used.
  - They load by dynamic `import()` on the password field's focus or its first character, so neither reaches a first-load chunk.
  - Nothing is scored until they load. A failed load reads as unscored, and a retry follows after 5 s.
- **The meter advises; Clerk decides.** The press is never blocked by the meter. The device-side 8-character gate stays, and counts graphemes (`passwordLength`), as the length guide does.
- **The person's own words.** The email's local part, split on `.+_-` into parts of 3 or more characters, goes to the estimator as user input. Sign-up has no name field.
- **Surfaces:**
  - `/sign-up/new` (`SignUpFlow`);
  - the reset step of `/sign-in/forgot` (`ForgotFlow`). This is our equivalent of The 99's sign-in "choose a new password" (K5). Sign-in's breached screen sends people there.
  - Not Settings.
- **No password leaves the browser** except to Clerk. Nothing is logged, stored or sent.

## Source files (The 99, `origin/main`)

| The 99 | Concert Crawl |
|---|---|
| `src/lib/auth/password.ts` | `apps/web/src/lib/auth/password.ts`. Check `MIN_PASSWORD` against the one the flows import today and keep one |
| `src/lib/auth/strength-patterns.ts` (+ test) | `apps/web/src/lib/auth/strength-patterns.ts` |
| `src/lib/auth/strength-estimator.ts` (+ test, failure test, lazy test) | `apps/web/src/lib/auth/strength-estimator.ts` |
| `src/lib/auth/strength-fixture.json` | Same path, copied as is. It is The 99's recording of Clerk's answers. Our instances use the same rule (score below 2 is refused), so the agreement tests hold |
| `src/components/sign-in/use-password-strength.ts` (+ test) | `apps/web/src/components/auth/flow/use-password-strength.ts` |
| `src/components/sign-in/strength-panel.tsx` (+ test) | `apps/web/src/components/auth/flow/StrengthPanel.tsx` |
| `src/lib/copy/strength.ts` | `apps/web/src/components/auth/flow/definitions/copy.ts` (a `strength` block). Strings go through `copy-review` |
| Wiring in `sign-up-flow.tsx` and `sign-in-flow.tsx` | `SignUpFlow.tsx` and `ForgotFlow.tsx` |

**Adaptations,** one for each The 99 import we do not have:

- `SEGMENT` becomes a local class: 4px tall, radius 2, a 4px gap, `--border-strong` when unlit.
- `HINT` and `SignLine` become our `AuthErrorLine` and the field's hint type.
- `isPasswordRefusal` becomes the flows' own `'weak' | 'breached'` line state.

`AuthField` gains the ability to name the guides list in `aria-describedby`. The error line moves **between** the meter and the guides, and a refusal empties the meter. `password.rule` ("At least 8 characters.") is retired on both surfaces, because the length guide replaces it.

## PRs

Two PRs, not stacked. PR 2 is cut from `main` after PR 1 merges.

1. **PR 1, the estimator.** No UI. It adds:
   - the dependencies;
   - `password.ts`, `strength-patterns.ts`, `strength-estimator.ts` and the fixture;
   - their four tests;
   - a test that fails if any module statically imports `@zxcvbn-ts`.

   It takes the risky review (auth). It is invisible, so it has no release note and no contact sheet. About 10 files.
2. **PR 2, the meter.** It adds:
   - the hook and the panel, with their tests;
   - the copy block, after copy-review;
   - the `AuthField` describedby change;
   - the wiring in `SignUpFlow` and `ForgotFlow`, and the updates to those flows' tests;
   - the `/sign-in/parts` gallery row;
   - a `releases.ts` entry;
   - probes, with their catalogue rows: the meter empties on a refusal; the Show toggle never resets the meter; the dependency loads only after focus.

   It also carries `## Design review` (the verify table, with the rulings above), a contact sheet (phone and desktop, Electric and Light, for `/sign-up/new` and `/sign-in/forgot`), and the risky review. About 15 files.

## Readiness

Addendum 1 has no READINESS verdict. Hugh's ruling replaces its open questions: the brief is "match The 99", and the differences above are recorded. PR 2's `## Design review` cites that ruling. No new board is needed. Every state The 99 ships has a drawn counterpart in the addendum, except Fair, which is dropped.

## Done when

PR 2 is merged and staging is green on its merge sha. Then report to the orchestrator.
