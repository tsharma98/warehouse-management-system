# Final delivery

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

For the owner. Claude Code, 2026-12-15. **The author's own report, not an independent acceptance.**

**Verdict: the product is complete and stable in the author's tests. It is not ready to merge or deploy, because RV-02 is still open.**

**Update, 2026-12-15 (owner decisions):** Codex reviewed `c226022` independently: **visual** verdict **PASS WITH LIMITATIONS** ([report](reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md)): VQ-01 to VQ-05 passed, and FVA-01 to FVA-03 stay open. This is independent acceptance of the visual interface only. It is not overall release acceptance and not full accessibility compliance. The owner's decisions are in §4.

| | |
|---|---|
| **Application candidate** | **`c2260222741a182ebdd13d91cd148ee7cc3e707e`** on `claude/visual-wms`. Later commits change only documents |
| Contents | Everything in `claude/release-integration` (`09b7aed`, PR #8) and in PRs #4 to #7, plus the visual interface and the corrections below |
| Compared with PR #8 | Web app, tests and documents only. API, database, migrations, contracts, dependencies and Dockerfile are the same |
| Untouched | `claude/release-integration`, PR #8, `main` (`669eac3`). Nothing is merged or deployed |

## 1. Corrected

| ID | Now |
|---|---|
| VQ-01 | The control tower shows one card per zone, and a link to the floor plan. With 247 locations it is 2,134 px high instead of 8,455 |
| VQ-02 | Expired goods come before places that are only nearly full. Three or more problems of one kind are one line that opens to all of them |
| VQ-03 | Packing, staging, recovery and adjustment lists offer every place and every stock entry, not only the first 200 |
| VQ-04 | A delivery shows picked goods as *Picked for an order*, without *Put away…*. If the stock record cannot be read, it says "not known" |
| VQ-05 | A new delivery proposes the date of the warehouse, also between 00:00 and 05:30 in India |
| V-15 | Kept: a worker sees the result of every *Confirm* on the screen |

Rules and evidence: [quality report](VISUAL_QA_REPORT.md#corrections-after-this-report).

## 2. Test results on the candidate

| Check | Result |
|---|---|
| Lint, type check, build | Pass |
| Unit | 253 passed |
| Integration, real PostgreSQL | 336 passed |
| Browser, Chromium | 65 passed |
| New browser tests against the old screens | The 6 tests of the corrections fail there, as they should |
| Figures on screen against separate SQL | 9,371 with 247 locations, 417 in the standard demo: 0 different |
| Automatic walkthrough, 12-minute visual tour and 15-minute demo, on the screens | Pass, all figures as written |
| Database permissions, simulated managed host | 100 of 100 pass |
| Production image with a TLS database | Pass |
| GitHub Actions | Pass ([run](https://github.com/tsharma98/warehouse-management-system/actions/runs/49406048305)) |

**Covered:** receiving, inspection, putaway, stock, reservation, picking, packing, dispatch, cancellation, recovery, planning, the manager on a desktop and the worker on a phone. **Not covered by anyone:** hosting, scanner hardware, screen readers, other browsers, load, real users. Full record: [TEST_PLAN](TEST_PLAN.md) §8.

## 3. Open issues

### Release-blocking

| Issue | Who closes it |
|---|---|
| **RV-02:** a command retried after another manager has signed in could be applied again. The code contains the author's correction and its tests pass, but the owner reports that Codex's check of the functional candidate ended in **FAIL** and that this point is unresolved. Not investigated here | Codex, then the owner |
| **No independent functional acceptance** of this candidate: the corrections of UX-01 to UX-04 and RV-01 to RV-04. (The visual interface has passed with limitations, see the update above) | Codex, or another reviewer who did not write it |

### Acceptable with explicit limitations

| Issue | Effect |
|---|---|
| D-036 | An order whose goods left incompletely or cannot be identified stays blocked. Stock stays correct. **Accepted by the owner as a submission limitation**; the final policy is unresolved |
| FR-001 | Name and time zone of the warehouse come from the installation command. There is no screen for them. **Accepted by the owner as a submission limitation** |
| FVA-01 to FVA-03 (independent visual review) | Floor-plan tile borders have insufficient contrast. Zone capacity numerator labels are ambiguous. A large floor plan has usability limits. Not corrected |
| Assessment staging only | Owner-reported, 2026-12-15: deployed on Railway with Supabase PostgreSQL, from `claude/visual-wms` at `c226022`, with synthetic data only. Supabase provisioning succeeded. The results of the other hosted checks are not recorded yet ([release gate](RELEASE_GATE.md) §2). Demo data only |
| Large data | Product lists show 200 products. With more than 200 active tasks, an order may not name who has its task. Planning, adjustments and the floor plan table become very long (VQ-09). Reservation slows as order history grows (FA-09) |
| Adjustment form | *Discovery time* and *receipt time* use the time zone of the device, not of the warehouse. The planning page does the same for its calculation time (VQ-16) |
| Misleading labels | Zone totals on the floor plan include goods on the way (VQ-07, VQ-08). Two people with one name look the same (VQ-14). Packing and dispatch buttons can be pressed too early; the server refuses (VQ-17). Server failures show a technical message (VQ-15) |

### Deferred

Cosmetic findings VQ-06, VQ-10 to VQ-13 and VQ-18 · warehouse settings screen · application logging · backend clean-up ([plan](BACKEND_QUALITY_PLAN.md)) · all P1 and P2 requirements ([audit](REQUIREMENTS_AUDIT.md)) · `codex/engineering-standards`, one tooling commit that is not part of the candidate.

## 4. Decisions for the owner

Recorded on 2026-12-15 from the owner's explicit decisions ([DECISIONS](DECISIONS.md), [REQUIREMENTS](REQUIREMENTS.md)):

| Decision | Owner's decision |
|---|---|
| FR-030 (2D floor plan) | **Approved** |
| D-040 (visual direction, first proposed as "D-039"; renumbered because D-039 was already used) | **Approved**, with the documented visual limitations FVA-01 to FVA-03 |
| D-037 (Dockerfile) | **Approved**, subject to actual hosted validation |
| FR-001 | Installation-only configuration **accepted as a submission limitation** |
| D-036 | Fail-closed behaviour **accepted as a submission limitation**. The final policy is unresolved |
| D-038 (recovery of an unfinished command) | **Pending** |
| D-032 (database setup) | **Provisional** until hosted validation |
| D-041 (manual reconciliation of uncertain inventory operations) | **Approved as a design direction**. Not implemented or validated. RV-02 stays open |

## 5. Git integration

`claude/visual-wms` is a direct continuation of the branch of PR #8, so nothing needs to be merged by hand.

1. Close RV-02. If the fix lands on `claude/release-integration`, merge that branch into `claude/visual-wms` and run all checks again ([regression list](VISUAL_INTEGRATION_CHECKLIST.md#5-regression-on-the-merged-commit)).
2. Independent review of the resulting commit, recorded in `docs/reviews`.
3. Move PR #8 forward with a normal push, then wait for CI:
   ```sh
   git fetch origin
   git push origin origin/claude/visual-wms:refs/heads/claude/release-integration   # never with --force
   ```
4. Merge PR #8 into `main` with a merge commit. Run CI on `main`.
5. Close PRs #4 to #7 as contained in #8. Their last commits are all part of this candidate.

## 6. Deployment

Prerequisites: sections 3 (blocking) and 5 done (D-037 is approved), accounts on Railway and Supabase with a plan chosen. Then follow the [checklist](DEPLOYMENT.md#checklist). The local rehearsals found nothing else that prevents a deployment with **demo data**. Not for real warehouse data.

## 7. Next actions

1. Codex: finish RV-02 and the functional review ([checklist](CODEX_ACCEPTANCE_CHECKLIST.md)). The visual review is done.
2. Owner: D-038 after RV-02. The other decisions in section 4 are recorded.
3. Integrate (section 5), then deploy (section 6).
4. **If RV-02 is not closed by 16 December:** submit the branch and the local demo, and name RV-02 as open. Do not merge.

Release gate checklist, owner decisions with their exact text, and submission procedures: [RELEASE_GATE](RELEASE_GATE.md).
