# Admin redesign, addendum 5 (build plan)

MODEL: sonnet. Admin UI and API read paths. No auth, money or migration work (migration 0112 already shipped).

**Brief.** Hugh ranked this on 2026-11-29: "complete the redesign for both users and admin". Build `design/design_handoff_admin_redesign/addendum-5/` (README and boards on `main`, merged as #851). READINESS is Yellow: the cold review found no Design gaps, and each gap resolves from the nearest drawn pattern. Every new string is draft wording and goes through `copy-review`; no em-dashes (admin copy is exempt, but keep new rows clean).

Hugh's rulings, 2026-11-29: build "Failing" under Needs you as drawn; build the same-night duplicate warning on Add a show as drawn.

Out of scope: #865, #867 and Source-extras A2 (held; Hugh sent their gaps to Design), and the auth, changelog and B+ user app work (lanes a6 and 47).

## What exists (read from `origin/main` at 911282758)

| Area | State on main |
|---|---|
| G8b If it runs out | The switch, its on/off lines and the `llm_budget_fallback_to_structured` column (default off, migration 0112) exist in `LlmBudgetControl.tsx`. `costTile` already returns `under`, `willGoOver`, `over`, `noBudget`. The work is a fidelity pass against `01/*` (grey off switch, the line, the pace warning row, tile text, Needs you budget item) and the "will pass" figure. |
| 4c Artists confirms | `ArtistsClient.tsx`, `ArtistSearchPanel.tsx`, `artist-rules.ts` exist. README says all three are "confirmed as built": a fidelity check against `02/*`, fixes only where a drawn property differs. |
| G3 Artists tile | `artistsTile` and `artistSyncRows` in `health-model.ts`, rendered by `HealthTiles.tsx` and `ArtistSync.tsx`. |
| G4 Email tile | `SiteCard.tsx` has `emailState` (Sending, failed, Quiet) and `emailLine`, from `AdminEmailDelivery` (`sent`, `failed`, `suppressed`, `other`, `hours`). No Bouncing state; the file says bounces are recorded nowhere. |
| G5 No budget | `costTile` has `noBudget`; `LlmBudgetControl.tsx` and `CostByDay.tsx` own the panel and chart. |
| G6 Venue groups | `groupVenues` knows `failed | paused | quiet | ok`. `crawlPauseReason` exists in types, the venues API and `venue-status.ts`, but the grid does not read it. No Blocked, Robots or Hidden group. |
| G12, G14 | `MOBILE_BREAKPOINT = 720` in `shell/nav.ts`. No 1100 breakpoint. |
| Add a show duplicate | Built (`AddShow.test.tsx` asserts "already has a show on ..."; copy at `copy.ts:4859`, board `04/add-show-errors-d`). Hugh's ruling is satisfied; the check goes in PR 1's fidelity table, no build. |

## Open item for the orchestrator (one, not a Design gap)

**G4 Bouncing has no data source.** The board draws Bouncing as 20% of the last 20 sends. `AdminEmailDelivery` has `sent`, `failed`, `suppressed`, `other`, and `SiteCard.tsx` records that bounces are stored nowhere. My recommendation, with no migration: Bouncing = `suppressed` plus `other` share of the last 20 sends (a provider suppression is the closest recorded signal), computed in the same read model as Failing (last 3 `failed`) and Quiet (nothing sent in 48 hours, not a fault). If real bounce rows are wanted instead, that is a migration and a webhook: a stop-and-report. I will build the recommendation unless told otherwise.

## PR boundaries

None stacked. Each merges on green before the next opens. Sizes are estimates from the file list above; a PR nearing ~20 files or ~800 lines splits at the named seam.

| PR | Branch | Scope | Boards | Est. files | Risk |
|---|---|---|---|---|---|
| 1 | `feat/admin-budget-off` | G8b off state, pace warning row, tile states, Needs you budget item; "will pass" figure reuses the pace logic already behind `willGoOver` (moved into `budget-model.ts` only if two callers need it). Plus the 4c Artists confirms fidelity table and the Add a show duplicate-warning check; fixes only where a drawn property differs. | `01/budget-off-d`, `01/budget-off-m`, `01/budget-tiles`, `02/*` (4), `04/add-show-errors-d` | ~8 | UI + read path; not risky by area |
| 2 | `feat/admin-health-artists-email` | G3 (no pill, panel "Artists", Matched and No match definitions) and G4 (EMAIL tile: Sending, Bouncing, Failing, Quiet; panel keeps only email rows; Failing becomes a Needs you item; email health read model in the API with `crawlPauseReason`-style Zod contract). More's "Venues, cost, site checks" and addendum 2's "1 site check failing" become email wording (copy-review). | `03/g3-artists`, `03/g4-email-tile`, `03/health-desktop-answers` | ~10 | API route and Needs you source; `/code-review medium` plus checklist |
| 3 | `feat/admin-health-budget-venues` | G5 (no budget: spend and pace, no pill, Set a budget link, chart drops the budget line, Warn me at and If it runs out disabled until a number is saved, never Needs you) and G6 (Paused reads `crawl_pause_reason` with the resume date, "Paused · no reason given", order Failed, Blocked, Paused, Robots.txt says no, Quiet on purpose, OK, then Hidden as one collapsed row; hidden venues never count toward failing or "N venues crawled"). | `03/g5-no-budget`, `03/g6-venue-groups` | ~9 | read path; `/code-review medium` since it touches the crawl-status read |
| 4 | `feat/admin-health-phone-reflow` | G12 (Artist and Email panels open as sheets from their tiles; "Runs ›", "$x a day", "All ›" return; Open Needs you, footer and chart footnote stay off on purpose) and G14 (phone loading uses the 07/loading-health skeleton kit; 720 to 1099: desktop shell, tiles 2x2, one column; 1100 and up as drawn; two breakpoints only). | `03/g12-*` (3), `03/g14-*` (3) | ~8 | UI only |

Order: 1, 2, 3, 4. PR 2 and 3 split Health 1c at the data seam (email vs budget and venues) so neither nears the bar; PR 4 comes last because it reflows the tiles PR 2 and 3 change. The README's "Health 1c about 12 files" is therefore three PRs of 8 to 10.

## Per-PR acceptance (every UI PR)

- `## Design review` table: one row per drawn element across the PR's boards, with any 🔸 resolved from the nearest drawn pattern and named. A board that draws nothing for a state shows nothing.
- Contact sheet at 320 and 1280 per touched route (`/admin` Health, Artists, Add a show), plus 900 on PR 4 (`03/g14-mid-900`), via the fixture harness when Docker is down. Dev server on my own port, stopped by PID.
- Release notes: none (admin tool). Copy: every new string through `copy-review`.
- Typecheck and lint only; CI runs tests. Risky PRs: `/code-review medium`, the checklist pass line and `## Copilot off`.

## Stop-and-report triggers

A board contradiction with no drawn pattern, a bounce-data migration, spend, or a new feature switch. None is expected beyond the G4 note above.

## Next

Orchestrator approval of this plan and the G4 recommendation, then PR 1.
