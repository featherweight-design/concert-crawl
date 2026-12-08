# Readiness Review — Admin addendum 10, Health count on the phone More page

**Verdict:** 🟡 Yellow
**Audited:** 2026-12-07
**Related ticket(s):** PR #997 (`design/design_handoff_admin_redesign/addendum-10/`); #178 item 7 (More counts are plain text, only Needs you has a badge); Hugh's approval of addendum 10 as drawn
**Plan PR target:** TBD
**Method:** cold read by a fresh read-only agent of the addendum README, manifest and board text against `origin/main`. Wording on the boards is bracketed placeholder and was not judged: it goes to copy-review.

## Summary

Buildable as drawn, with no Design round-trip and no API change. The count is computable from the three reads Health already makes (`/v1/admin/crawl/status`, `/v1/admin/venues`, `/v1/admin/notifications/delivery`) through `groupVenues`, and the whole-row tap already exists. The build is a model helper, two copy entries, a small widening of `AdminMoreDetails`, three extra best-effort reads on `more/page.tsx`, and tests. Six eng-side clarifications follow, each settled by a drawn board or an existing pattern.

## Per-dimension findings

### 🗺️ Scope clarity

- ✅ Five rulings, each with boards; non-goals stated (no pill, no "0", no all-clear line, desktop unchanged).
- ✅ Hugh's two changes to Engineering's proposal (hand pauses not counted, Email named not added) are recorded.
- 🟡 The README points to `admin-addendum-10/` harness files in project files, not the repo. The build does not need them.
- 🟡 The addendum is dated 2026-12-08 and says "approved 2026-12-08"; confirm the date.

### 🎭 State coverage

- ✅ Drawn at 320: one, few, email only, both, zero, large (27 + email), read failed. Also 390, the tap, and desktop (no change).
- 🟡 Two cases are implied, not drawn: delivery read fails (counts as not Failing), and status or venues read fails while email is Failing (whole description, never a guess). Clarification 2.

### 🔌 Data contract

- ✅ No API change. Count is `groups.failed.length + groups.blocked.length + groups.paused.filter(autoPaused).length` over `lastNightWindow(now)`. Hidden venues land in `hidden`, drafts are skipped, robots venues land in `robots`, and a hand pause has `autoPaused` false (`isAutoPause` needs no reason and 3 or more failures).
- ✅ Email Failing is `AdminEmailDelivery.state === 'failing'`.
- 🟡 A venue that failed last night is counted under Failed even if it is also hand-paused or robots-disallowed. That is how the Health grid draws it, so More and Health agree (clarification 3).

### 🧱 Codebase fit

- ✅ `AdminMoreDetails`, `detailFor('health')`, `groupVenues`, `lastNightWindow` and `ADMIN_COPY.shell.more.details` exist as named. No new token or component.
- ✅ The whole row is already one `<Link href="/admin">`; item 4 needs no change.
- 🟡 No `AdminMoreList` test exists; this adds one (clarification 6).
- 🟡 The Health facts shape on `AdminMoreDetails` is not specified (clarification 1).

### ♿ Cross-cutting

- ✅ Accessibility: plain text inside one link, so the count is read as part of the row's name. No badge to label.
- ✅ No analytics expectation.
- 🟡 Three extra parallel reads on `/admin/more`, each degrading to null. Acceptable; the venue list is small.
- 🟡 The detail line has no nowrap, so longer final copy wraps rather than cutting "Email failing" off.

### ⏰ Drift from reality

- ✅ Every file and function the README names exists. The base handoff's Health pill was never built.
- 🟡 Two comments go stale: `detailFor('health')` ("no failing count is drawn") and the header of `more/page.tsx`.

### 📝 Decision log

- ✅ Locked: #178 item 7 stands, the whole row is the tap target, desktop unchanged. Wording is marked placeholder.
- 🟡 The pre-addendum `07/more-mobile` pill and addendum 3's "1 site check failing" line are superseded; the plan notes it (clarification 5).

## Eng-side clarifications (Yellow only)

1. **Facts shape.** Add `health: { venues: number; emailFailing: boolean } | null` to `AdminMoreDetails` (null when status or venues fail). Read venues with the Health page's own types (`HealthStatusRow[]`, `Venue[]`), following `apps/web/src/app/(protected)/admin/page.tsx`.
2. **Degrade rules.** Status or venues fails: `null`, so the row draws `details.health`. Delivery fails: `emailFailing` false. Venues 0 and email not Failing: the description. Venues 0 and email Failing: the email part alone (`01/more-email-320`). Venues above 0: venues first, then " · " and the email part.
3. **One counting helper.** Add `healthVenueCount(groups)` beside `groupVenues` in `health/health-model.ts`, taking the grouped result so More and Health cannot disagree. Do not re-derive hidden, draft, robots or hand-pause rules. Test: a hand-paused, a hidden, a draft and a robots venue are not counted; an auto-paused one is; a failed-last-night hand-paused venue counts once under Failed.
4. **Copy.** Two entries in `shell.more.details`: the venue count (singular and plural) and the email part. The bracketed strings go through copy-review before merge. No wording is a Design gap.
5. **Housekeeping.** Update the `detailFor('health')` and `more/page.tsx` header comments. Record that the base `07/more-mobile` pill and addendum 3's interim line are superseded by addendum 10.
6. **Tests.** New `AdminMoreList` test: count line, singular, email only, both, zero, null (description), and the row stays one link to `/admin`. Helper test in `health-model.test.ts`. The e2e audit manifest already lists `/admin/more`.

## Decisions inherited

- #178 item 7: More counts are plain text; only Needs you carries a badge. The Health pill is dropped.
- The count is venues that Failed last night, are Blocked, or were paused by the crawler. Not counted: hidden, drafts, hand pauses, Robots.txt says no.
- Email Failing is named beside the number, never added; Bouncing and Quiet are not counted.
- Zero, large and unreadable all show the description "Venues, cost, email"; no "0" and no all-clear line.
- The whole row is the one tap target and opens `/admin`. Desktop is unchanged.

## Build tasks

PR A (docs): commit this file once #997 has merged. 1 file, Sonnet.

PR B (code), one PR of about 7 files, Sonnet (no money, auth, migration or security paths):
1. `health/health-model.ts` and `health-model.test.ts`: add `healthVenueCount(groups)`.
2. `definitions/copy.ts`: two entries under `shell.more.details`, after copy-review.
3. `shell/AdminMoreList.tsx`: new `health` field and `detailFor('health')` logic, stale comment updated.
4. `admin/more/page.tsx`: three more best-effort reads in `Promise.allSettled`, and the `EMPTY` default.
5. New `AdminMoreList.test.tsx`.
6. A `docs/superpowers/progress.md` row.

Before merging B: copy-review on the bracketed strings; feature-acceptance for `/admin/more` at 320 and 390 with the zero, count, email and failed-read states.
