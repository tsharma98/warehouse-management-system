# Progress

## Final visual acceptance — Codex, 2026-12-15

Review-only assessment of application `c2260222741a182ebdd13d91cd148ee7cc3e707e` (published docs HEAD `ce20062171af36a48ddc8ae9567638df15305e4b`): **PASS WITH LIMITATIONS for the visual implementation**. VQ-01–05 verified in the running app; build/typecheck, 36 focused unit tests, standard demo and 23 independent browser/SQL scenario groups passed. Tile borders miss the proposed 3:1 target; large-plan/quantity-label limits remain. FR-030/D-039 approval recommended with limitations. [Report/evidence](reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md).

**Overall release remains blocked by the unresolved functional issue.** Its investigation was not resumed. Candidate and pre-existing uncommitted review evidence preserved; no application change, branch, PR, merge or deployment. Disposable app/database stopped and removed after capture. [Results](TEST_PLAN.md#final-visual-acceptance--codex-2026-12-15). Owner authorized publication on the existing `codex/ux-review` branch: visual report and publication-safe evidence only; local path/schema metadata minimized, four copied author inputs excluded. Verdict unchanged; no new tests or investigation.

_Last updated: 2026-12-15 · Target Dec 15 · Deadline Dec 16_

| Area | State |
|---|---|
| INIT-001 | abe3d0b |
| Milestone 01 | Committed/pushed 4e8f3d3 |
| Milestone 02 | Committed/pushed ffacf68 |
| Milestone 03 | Approved, committed and pushed at dcea84d62e611f157501e71f31b32fb2e745c57b (owner verified; remote main confirmed by `git ls-remote` during DOC-004) |
| Domain | Modules 01–05 complete, five exercises, 42 candidate rules; 06–10 pending, targeted parallel learning |
| Milestone 04 / DOC-004 | Owner-approved D-013–028, BP-01–32, groups A–G; two independent design reviews. DOC-004 is **committed and pushed**: on 2026-12-13 Claude Code verified with `git fetch` and `git ls-remote origin refs/heads/main` that remote `main` = local `main` = `40538b3c19d23254c6658fa514b418543fdb815a`. The earlier "not pushed" entry was stale. Local branch `claude/doc-004` points at the same commit (merged) |
| FOUNDATION-001 (+ FIX-001) | **Accepted and merged**: PR #1 → `main` at `c83dbcf` (2026-12-14). Owner-reported evidence: both updated CI runs on `080275d` passed, and Codex's targeted revalidation passed (33 unit, 69 integration and adversarial, 4 E2E tests, 100 provisioning checks). D-029–D-031 accepted; D-032 provisional until actual hosted validation. History: first review FAIL on `522dbca` ([report](reviews/FOUNDATION_001_REVIEW_CODEX.md)), remediated by FIX-001 ([disposition](FOUNDATION_001_REVIEW_DISPOSITION.md)) |
| FOUNDATION-002 | **Accepted and merged**: PR #2 → `main` at `525bf67` (owner-reported). Codex PASS on candidate `93893a7` ([report](reviews/FOUNDATION_002_REVIEW_CODEX.md)); both CI checks passed (owner-confirmed). D-033 accepted |
| INV-CORE | Merged by PR #3 at `669eac3` (verified in local Git history during INBOUND takeover). Frozen contracts remain unchanged; historical validation and decision records below are retained |
| FINAL-ACCEPTANCE | Claude Code, `claude/final-acceptance`, local only. Reviewed `2e0b7db`: **CHANGES REQUIRED** ([report](reviews/FINAL_ACCEPTANCE_REVIEW_CLAUDE.md)). Fixed except FA-09 ([remediation](FINAL_ACCEPTANCE_REMEDIATION.md)). Final code `bb2dd36`: 158 unit, 270 integration, 21 browser, 100 provisioning-simulation checks, demo walkthrough and image rehearsal pass; [AT-01–24 pass locally](P0_ACCEPTANCE_MATRIX.md). **Independent revalidation pending.** Owner actions: [FINAL_HANDOFF](FINAL_HANDOFF.md) |
| FINAL-REVIEW | Codex review of `45daa6e` on isolated `codex/final-review`: **FAIL**, pre-submission corrections required. FA-01/04/08 and exercised remediation paths pass; demo runtime/reset URL mismatch can populate a non-demo DB (Claude change). New 205-order probe confirms pre-existing Codex list truncation. [Verdict](reviews/FINAL_ACCEPTANCE_REVALIDATION_CODEX.md), [engineering assessment/plan](reviews/FINAL_ENGINEERING_QUALITY_CODEX.md), [actual runs](reviews/evidence/FINAL_REVIEW_EXECUTION.md). Candidate 270 integration cases pass, 12 final review probes pass, 158 unit pass; first browser run 20/1, focused repeats 3/3, final complete run 23/23 including 2 new probes. Image rehearsal passes. No production changes; earlier Codex code assessed here is not independently accepted |
| FRV remediation | Owner authorized targeted production fixes on the same worktree after preserved `d31d281`. Paired/connected demo guards and read-only keep; order pagination/filters/metadata; response/render-synchronized browser refresh with a delayed-reply regression; useful probes promoted to durable tests. **Author validation complete; independent acceptance pending.** Exact frontend contract and remaining pagination UI obligation: [handoff](FINAL_REVIEW_REMEDIATION_HANDOFF.md). No OrdersPage redesign, frozen inventory/policy/FA-09 change, push or merge |
| PRODUCT-UX | Claude Code candidate `8d80cc0`, from `45daa6e`. Codex independent source review: **FAIL**, UX-01–03 require correction ([report](reviews/PRODUCT_UX_REVIEW_CODEX.md), evidence commit `277ec3f`, continuation `991df71`). 179 unit, 270 integration, 27 browser tests pass; eight focused probes plus one accessibility probe preserve defects/control evidence. Owner authorizes publication of the existing UX review branch. Final integrated behavior remains unreviewed; D-038 approval recommended to wait. [Convergence checkpoint and exact remaining work](RELEASE_CONVERGENCE_CODEX.md) |
| **RELEASE-INTEGRATION** | Claude Code, `claude/release-integration`. Contains every open pull request (#4–#7), `b3b0119`, `8d80cc0` and Codex's UX review with its engineering recommendations (`27e99c7`). Adds order paging to the redesigned screen, corrects UX-01–04, reviews Codex's remediation (**PASS**, one Low defect fixed) and makes the deadlock test deterministic. **Locally validated; Codex's revalidation of the corrections is pending.** Results and open points: [handoff](RELEASE_INTEGRATION_HANDOFF.md) |
| **SUBMISSION-READINESS** | Claude Code, same branch, documentation only: evaluator [README](../README.md), [requirements audit](REQUIREMENTS_AUDIT.md), [case study](AI_CASE_STUDY.md), rehearsed [15- and 30-minute demos](DEMO.md), [deployment readiness audit](DEPLOYMENT_READINESS.md) and [backend quality plan](BACKEND_QUALITY_PLAN.md) (planned, not started). **Next:** Codex rechecks UX-01–04, the owner decides on the merge, then D-036 to D-038. [Evidence](TEST_PLAN.md) §8 |
| **FINAL-REVALIDATION** | Claude Code, fresh context, review only, application `3f55ebe`. **FAIL**: RV-01 to RV-04, a lost answer can still lead to goods recorded twice in the browser. Server, ledger and UX-02 to UX-04 hold. Not independent acceptance. [Report](reviews/FINAL_RELEASE_REVALIDATION_CLAUDE.md) |
| **FINAL-REMEDIATION** | Claude Code, same branch: RV-01 to RV-04 corrected in **`c4f338b`, the new release candidate**. Browser code and tests only. 212 unit, 335 integration, 51 browser tests and 17 probes pass ([results](TEST_PLAN.md)). **Next:** Codex validates with the [checklist](CODEX_ACCEPTANCE_CHECKLIST.md); then the owner decides FR-001, D-036, D-037, D-038 and the merge of PR #8 |
| **VISUAL-WMS-DESIGN** | Claude Code, documentation only, complete: [specification](VISUAL_DESIGN_SPEC.md), [implementation plan](VISUAL_IMPLEMENTATION_PLAN.md), mockups of the [control tower](design/control-tower-mockup.html) and the [workflows](design/workflows-mockup.html), screenshots. No API change needed. **Found V-15:** on a phone, the result of *Confirm* appears outside the visible screen; the owner decides whether the release candidate needs the fix. Proposed, awaiting the owner: FR-030 (2D floor plan), D-039 (visual direction). The owner authorized implementation on `claude/visual-wms`; this branch stays the stable candidate |
| **VISUAL-WMS** | Claude Code, separate branch `claude/visual-wms`, browser code only. VIS-01 to VIS-07 built: control tower, floor plan, inventory, orders, cancellations, deliveries, workload, worker result (V-15). 241 unit, 335 integration and 59 browser tests pass. **Not independently reviewed, not part of PR #8.** The owner decides on FR-030, D-039 and V-15. [Handoff](VISUAL_HANDOFF.md) |
| **VISUAL-QA** | Claude Code, documents and screenshots only, on `claude/visual-wms`; application code unchanged since `83e495c`. Clean and accurate at demo size, weak with hundreds of locations. Over 9,600 figures compared with the database; one wrong grouping found (VQ-04). 18 findings, 3 of them High. [Report](VISUAL_QA_REPORT.md), [walkthrough](VISUAL_DEMO.md), [integration checklist](VISUAL_INTEGRATION_CHECKLIST.md). **Author's check, not an acceptance.** The owner reports a Codex **FAIL** for the functional release candidate; it was not examined here. Next: owner decisions, then independent review |
| **FINAL-DELIVERY** | Claude Code, `claude/visual-wms`, application candidate **`c226022`**: functional release, visual interface, and VQ-01 to VQ-05 corrected; V-15 kept. 253 unit, 336 integration, 65 browser tests, 100 provisioning checks and the image rehearsal pass. **Release-blocking: RV-02 (Codex, not investigated here) and the missing independent review.** FR-030 and D-039 recommended, not approved. PR #8 and `main` unchanged, nothing deployed. [Final delivery](FINAL_DELIVERY.md) has blockers, decisions, Git steps and deployment. No further work is planned before the owner decides |
| **FINAL-RELEASE-GATE** | Claude Code, `claude/visual-wms`, documentation and read-only checks only. Git verified: candidate `c226022` local = remote, CI green, PRs #4–#8 contained, no stashes, nothing of value unpublished; Codex's untracked evidence in `wms-ux-review` left untouched. **RV-02 remains the release blocker; independent review outstanding; never hosted.** No approvals recorded. [Release gate](RELEASE_GATE.md): gates, exact owner decisions, deployment prerequisites, submission procedures A and B |
| **OWNER-DECISIONS** | 2026-12-15, documentation only, `claude/visual-wms`. Recorded the owner's decisions: FR-030 approved; visual direction approved as **D-040** (proposed as D-039, which Codex's unadopted engineering-standards proposal already used; older mentions of "D-039 (visual direction)" are left as written); D-037 approved subject to hosted validation; FR-001 and D-036 accepted as submission limitations; D-038 pending; D-032 provisional. Codex's independent **visual** review of `c226022`: PASS WITH LIMITATIONS (owner-reported), VQ-01–05 passed, FVA-01–03 open. **Not overall release acceptance or accessibility compliance. RV-02 remains the release blocker.** Application unchanged from `c226022`; no regression run needed. [Release gate](RELEASE_GATE.md) |
| **ASSESSMENT-DELIVERY** | 2026-12-15, `claude/visual-wms`, documentation and a local start only. Merged Codex's independent visual acceptance (`codex/ux-review` `cfc4c4e`, unchanged, [report](reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md)). README is now the single assessment entry point. D-041 records the owner's **design direction** of manual reconciliation of uncertain inventory operations: not implemented, not validated. Started `c226022` on a new isolated demo database and checked that manager and worker sign in ([TEST_PLAN](TEST_PLAN.md) §8). Railway and Supabase checklist prepared, not executed ([release gate](RELEASE_GATE.md) §7). **RV-02 remains open; not production-ready** |
| **ASSESSMENT-STAGING** | Owner-reported, 2026-12-15. Assessment staging is deployed: frontend and backend on Railway, Supabase PostgreSQL with successful provisioning, from `claude/visual-wms` at `c226022`, synthetic data only. Claude Code did not deploy or access it. It deviates from the plan of a deployment from `main` after RV-02. Results of the individual hosted checks are not recorded yet. Not a release, not production-ready. [Release gate](RELEASE_GATE.md) §2, §7 |
| **RELEASE-SAFETY-01** | Claude Code, 2026-12-15, documentation only, `claude/visual-wms`. Assessed conservative handling of uncertain inventory operations under D-041 ([assessment](RELEASE_SAFETY_01_ASSESSMENT.md)). Owner decisions: **D-042**, a key applied at most once per warehouse, accepted in principle with implementation deferred; **D-043**, no browser-only *Discard*, approved as a direction and not implemented; the server-side void (C2) deferred; **NFR-009** recorded as proposed. Open for the owner: removing *Discard* without C2 leaves commands that never reached the server unclosable. No application code, migration, database or deployment changed. Codex's RV-02 evidence was not accessed. **RV-02 remains open** |
| **ENGINEERING-CLOSEOUT** | Claude Code, 2026-12-15, documentation and read-only checks, `claude/visual-wms`. CI checked through the public GitHub API: green on `c226022`, `ce20062`, `0e21af7`, `fb32260` and `fc6a6a7` (run 49542364692); **an unrecorded failure on `5ac0199`** (browser tests, same application tree, not rerun). Every SHA, link and anchor in the submission documents resolves. [Controlled demo-data recovery](DEMO_DATA_RECOVERY.md) prepared, **not executed**. An immutable assessment tag proposed for owner approval, not created. Railway metadata was not accessible, so the deployed SHA must be checked in the dashboard. Stale "not deployed" statements identified, not corrected. **RV-02 remains open** |
| **FINAL-UX** | Claude Code, 2026-12-15, `claude/visual-wms`. Approved exceptions to the freeze (D-044, D-045). **UX-01** (`963e84f`, test fix `cdb50d5`): a camera button on every scan field, decoded on the device with ZXing, filling only that field, never submitting. [Demo labels](demo/demo-labels.html) (`pnpm demo:labels`). **UX-02** (`4c01b83`): approved tokens, navy sidebar, type scale, cards, tables, controls, badges, the iPhone date-input fix. Optional V10–V13 deferred. No backend, API or migration change. Results: [TEST_PLAN](TEST_PLAN.md) FINAL-UX. 307 unit tests pass; 66 of 67 browser tests on a new database, with one intermittent control-tower test. CI passed on `4c01b83` (run 49551892308). **Pending:** the owner's iPhone test over hosted HTTPS, independent review, and the owner's decision to redeploy. Rollback checkpoint: `fc6a6a7` (application `c226022`). **RV-02 remains open** |
| **UX-03** | Claude Code, 2026-12-15, `claude/visual-wms-3d` from `cce5d4b`. Owner-approved exception to the freeze (D-046). **UX-03A** (`6f82018`): zone cards lead with units per zone and show utilization per location separately; Needs attention becomes a compact feed. **UX-03B** (`30d795a`): a lazy-loaded 3D logical schematic (three.js + React Three Fiber, no Drei), generated from the configured zones and locations. **UX-03C** (`cb4b8d7`): interactions, shared URL selection, fallbacks, cleanup and tests. 2D stays the default; table kept. No backend, API or migration change. 327 unit and 76 browser tests pass on a new database; 1,393 places at 60 fps on an M1 GPU, about 9 fps without one. Results: [TEST_PLAN](TEST_PLAN.md) UX-03. **The attached UX-03 specification and reference images were not received.** **Pending:** the owner's comparison with that specification, independent review, Safari and device checks, and the decision to merge or deploy. Not deployed. **RV-02 remains open** |
| ENGINEERING recommendations | Documentation-only on the existing UX review branch under the updated convergence strategy: standards, formatter recommendations, cleanup sequence, review checklist and seven conditional regression gates. Earlier local checkpoint `7dc4a2a` is preserved; no branch is deleted or reactivated and no tooling/application changes are imported. Historical 178/334/23 results are attributed to its b3b0119 baseline. Backend cleanup starts from accepted consolidated main. [Handoff](ENGINEERING_STANDARDS_HANDOFF.md) |
| INBOUND | Pinned `b19e525` (PR #5), locally merged into Milestone B; independent review pending. [Slice handoff](INBOUND_CONTRACTS.md) |
| RESERVE-ADJUST | Pinned `4cd8c85` (PR #4), locally merged after INBOUND; independent review pending. [Slice handoff](RESERVE_ADJUST_CONTRACTS.md) |
| Milestone B integration | `codex/milestone-b-integration`: merge commits `1595de3`, `318ccb6`; 145 unit, 210 PostgreSQL integration, 13 browser tests pass. Seven production-handler cross-slice scenarios pass. Owner authorized local final commit and continuation on 2026-12-14; committed tree is the Milestone B acceptance candidate. No push or GitHub merge. [Evidence/handoff](MILESTONE_B_INTEGRATION.md) |
| Application | This continuation branch includes receiving through dispatch, verified cancellation/recovery and PLAN-INTEL. Frozen INV-CORE unchanged; independent acceptance pending |
| PLAN-INTEL | Implemented and locally validated on `codex/plan-intel`: 157 unit, 262 PostgreSQL integration, 19 browser and 100 provisioning simulation checks. Independent acceptance pending. [Handoff](PLAN_INTEL_HANDOFF.md) |
| OUTBOUND + RECOVERY | Implemented and locally validated on separate `codex/outbound-recovery`: 150 unit, 240 PostgreSQL integration (30 new operational scenarios), 15 browser tests and 100 provisioning simulation checks pass. [Handoff](OUTBOUND_RECOVERY_HANDOFF.md) |

## Completed
Product definition and architecture accepted; DOC-004 integrated the accepted [ARCHITECTURE](ARCHITECTURE.md), D-013–028, [REQUIREMENTS](REQUIREMENTS.md) §8, [IMPLEMENTATION_PLAN](IMPLEMENTATION_PLAN.md), [handoff](MILESTONE_04_HANDOFF.md), [review disposition](ARCHITECTURE_REVIEW_DISPOSITION.md); original reviews in [reviews/](reviews/), task prompts in [handoffs/](handoffs/).

FOUNDATION-001 ([task](handoffs/FOUNDATION_001_PROMPT.md)), Claude Code:
- pnpm monorepo `apps/api`, `apps/web`, `packages/contracts`; strict TypeScript; Node 24.24.0 and pnpm 10.34.10 pinned with lockfile ([D-029](DECISIONS.md), accepted 2026-12-14).
- Express app/server split; shared Zod contracts and error envelope; request ids; JSON 404 for unknown API routes; built SPA served same-origin with client-route fallback.
- TypeORM + pg on private schema `wms`; one explicit migration (no synchronize): `warehouses`, `users`, `user_sessions`, `warehouse_memberships`, `operations`, `audit_events`. Separate migration owner `wms_migrator` and least-privilege runtime `wms_runtime`; history append-only via grants plus triggers; DATE kept as `YYYY-MM-DD`.
- Auth: login/logout/me, Argon2id, 256-bit token stored only as SHA-256, DB-clock expiry, revocation, generic failures, failed-login rate limit, HttpOnly SameSite=Lax cookie (Secure in production), opt-in trusted proxy, exact-Origin CSRF check, server-side role check (manager-only `GET /api/v1/warehouses/:id`).
- React sign-in routing by role to protected manager (desktop) and worker (mobile) shells.
- Docker Compose PostgreSQL 17.12 with role provisioning, `.env.example` placeholders, env-driven synthetic seed (no inventory), Playwright, GitHub Actions with a real PostgreSQL service.
- Actual results: [TEST_PLAN](TEST_PLAN.md) §8. Setup: [README](../README.md). Implementation choices: D-029, D-030 (accepted 2026-12-14).

FOUNDATION-001 independent review: Codex reviewed `522dbca` and returned **FAIL** ([report](reviews/FOUNDATION_001_REVIEW_CODEX.md), preserved unchanged; [evidence](reviews/FOUNDATION_001_REVIEW_CODEX_EVIDENCE.md)).

FOUNDATION-001-FIX-001 ([task](handoffs/FOUNDATION_001_FIX_001_PROMPT.md), [disposition](FOUNDATION_001_REVIEW_DISPOSITION.md)), Claude Code, committed with owner authorisation:
- F-01/F-03: login revalidates the user row under `FOR SHARE` in its issuance transaction, after Argon2. The lock order is warehouse → users (by username) → sessions, and every revocation uses `statement_timestamp()` ([D-031](DECISIONS.md), accepted by the owner).
- F-02: previous-session revocation, new-session insert and response body share one transaction. The cookie is set only after commit.
- F-04: added `infra/db/provision-managed.sql` (non-superuser `CREATEROLE` administrator), the read-only `infra/db/verify-provisioning.sql` and the `pnpm test:provisioning` simulation (also a CI step). `provision.sql` stays superuser-only, and the README hosted steps are corrected ([D-032](DECISIONS.md), provisionally accepted by the owner pending actual hosted validation).
- Regression coverage:
  - IT-F09 (6 real-PostgreSQL tests): 5 of 6 fail on the original source and all 6 pass after the fix.
  - Codex's adversarial file: 4/3 before, 7/0 after.
  - Lock-order mutation: deadlocks as expected.
  - Suites: 33 unit, 62 integration and 4 E2E tests pass; the provisioning simulation passes 100 checks.
- The owner accepted the documented remaining risks without further FOUNDATION-001 implementation. After the updated CI and Codex's revalidation passed, the owner accepted D-029 and D-030 and merged PR #1 (2026-12-14).

FOUNDATION-002 ([task](handoffs/FOUNDATION_002_PROMPT.md)), Claude Code, committed with owner authorisation. Conventions in [D-033](DECISIONS.md) (accepted, subject to the replay and authorization contracts):
- Kernel `apps/api/src/modules/operations/run-command.ts` (`createCommandRunner`):
  - one READ COMMITTED transaction per command, with a local 5 s `lock_timeout`;
  - lock order warehouse `FOR UPDATE` → user `FOR SHARE` → session check, then membership;
  - operation lookup before any state or role check. Same command, target and canonical payload hash replays the stored result; any difference gives 409 `IDEMPOTENCY_CONFLICT`;
  - the handler gets only the transaction's `EntityManager`, plus the locked warehouse, the actor's role, `now` and `businessDate` from the injected clock read after the lock, and `audit()`;
  - the operation row is inserted last, with outcome APPLIED or HELD;
  - lock timeouts and deadlocks give a retryable 503. A thrown error rolls back and records nothing.
- `GET /api/v1/warehouses/:warehouseId/operations/:key`: the caller's own stored result. `readIdempotencyKey` for command routes. `src/time.ts` has `Clock`, `localDate` and `addDays`. Shared `commandResponseSchema`.
- Migration `CommandKernel1797206400000`:
  - adds `operations.outcome` and format/status checks;
  - makes the audit → operation FK deferred, so the append-only operation row can be written once and last;
  - leaves runtime grants unchanged.
- Tests:
  - 38 unit tests;
  - 38 real-PostgreSQL integration tests (IT-K01–K05) through test-only probe commands in a disposable schema;
  - four mutation checks, each caught.

  Integration global setup now rebuilds the `wms_test` schema each run.

FOUNDATION-002 review: Codex returned **PASS** on `93893a7` ([report](reviews/FOUNDATION_002_REVIEW_CODEX.md), preserved unchanged; its review-only probes stay outside the repository). The owner reports that both CI checks passed, D-033 is accepted, and PR #2 is merged as `525bf67`. Codex's non-blocking INV-CORE obligations (deferred operation FKs, audit and conservation evidence, `ctx.now`/`businessDate` for expiry) are addressed in INV-CORE.

INV-CORE ([task](handoffs/INV_CORE_PROMPT.md)), Claude Code, committed with owner authorisation. Contracts in [INV_CORE_CONTRACTS.md](INV_CORE_CONTRACTS.md); conventions in [D-034](DECISIONS.md) (provisionally accepted); owner policies in [D-035](DECISIONS.md):
- Migration `InventoryCore1797292800000` adds 10 tables:
  - master data: `zones`, `locations`, `skus`, `sku_identifiers`;
  - inventory: `lots` (immutable receipt layers), `inventory_balances`, `inventory_movements` (append-only ledger);
  - commitment and claim state: `commitments`, `tasks`, `exceptions`.

  Every reference is warehouse-scoped (composite FKs), and operation FKs are deferred. Balance identity is NULLS NOT DISTINCT. Stock changes only through movements, which a SECURITY DEFINER trigger applies; the runtime role cannot update balances. Commitment custody (F = Σ custody balances) is checked at COMMIT. The provisioning verifier covers the new grants and triggers.
- Master data (`modules/catalog`): zone, location and SKU create/update commands through the kernel, with `expectedVersion`. Locations carry storage compatibility, capacity, weight limit and spatial configuration. Changes that would invalidate stored or incoming stock are refused (BP-03). Scan resolution helper.
- Primitives (`modules/inventory`), for the workflow slices only, with no endpoint of their own:
  - `createReceiptLayer`, `recordMovement`, `addStock`, `removeStock` and `moveStock`;
  - `createCommitment` and `shiftCommitment`;
  - `assertSourceClaimable` and `assertBackingWithinStock`;
  - `assertPlacement` (NEW_CLAIM / CONFIRM);
  - eligibility, FEFO/FIFO and expiry on the warehouse-local business date.
- Manager-only reads (summary, balances, movements, receipt layers, locations, SKUs) each run in one `REPEATABLE READ READ ONLY` snapshot (`db/read-snapshot.ts`).
- Invariant oracle `tests/helpers/inventory-oracle.ts`, asserted after every mutating integration scenario.
- Web: manager navigation; setup screens for zones, locations and SKUs, with stale-version reload and one Idempotency-Key per pending submission (in memory); read-only Inventory page. No worker screen: the slice needs none. An edit keeps the version it started from: a background refresh shows a newer-version notice but never resets the form or turns a stale save into an overwrite (`useEditBaseline`).
- D-035 compliance (owner policies):
  - eligibility reasons LOCATION_BLOCKED and MISSING_METADATA;
  - layer provenance (`lots.origin`, `discovered_at`; receipt age unknown only for adjustment layers), ordered after known-age layers;
  - `createAdjustmentLayer`;
  - `identifyUnidentified` (manager-only, atomic, exact arrival time, RESTRICTED custody), with database guards.
- Tests: IT-C01, IT-I01–I11, a migration rollback test, E2E-I and unit additions. Results: 132 unit, 146 integration, 7 E2E and 100 provisioning checks pass; lint, typecheck and build pass. Details in TEST_PLAN.
- No direct stock-editing endpoint exists. Stock enters only through workflow slices (INBOUND, RESERVE-ADJUST) via the primitives.

INBOUND takeover (2026-12-14): preserved Claude's migration, API, contracts, manager/worker screens, scan fields and existing tests. Completed source freeze/blocked-source checks, source-linked task discrepancies and persistent worker unexpected-intake recovery. Added six adjustment-compatibility regressions and extended the browser flow. No new policy/architecture decision or frozen-primitive edits; see [handoff](INBOUND_CONTRACTS.md) for API, evidence and limits.

## Next actions
1. Codex: revalidate the corrections of UX-01–04 and the order paging screen on the integrated candidate. Scope: [RELEASE_INTEGRATION_HANDOFF](RELEASE_INTEGRATION_HANDOFF.md).
2. Owner: review and merge the one consolidated pull request after CI and that revalidation, then close #4–#7 as superseded. No new development branches until then.
3. Owner: decide D-037 and D-038, and answer D-036 and the other questions in [FINAL_HANDOFF](FINAL_HANDOFF.md).
4. Hosted deployment and smoke test ([DEPLOYMENT](DEPLOYMENT.md)).
5. Owner: compare UX-03 (`claude/visual-wms-3d`, D-046) with the UX-03 specification that was not received, then decide on review, merge and redeploy.
6. Afterwards: backend clean-up in small, independently validated steps from the merged `main`, based on [the engineering assessment](reviews/FINAL_ENGINEERING_QUALITY_CODEX.md), [standards](ENGINEERING_STANDARDS.md) and [review checklist](BACKEND_REFACTOR_REVIEW_CHECKLIST.md). Postponed by the owner on 2026-12-15; not started.

Owner strategy behind this order: [release convergence](RELEASE_CONVERGENCE_CODEX.md).

## Risks / blockers
- **Hosted environment blocked**: no Railway/Supabase credentials or authorization; nothing deployed or created; steps are in [DEPLOYMENT](DEPLOYMENT.md). Supabase PG major (docs indicate 17), CA/TLS handling, pooler behaviour, Data API exposure, Railway proxy hops and costs unverified. Local Docker is the fallback.
- **Review status**: combined local integration validation passes; independent review and owner acceptance remain pending. The public Actions page showed successful CI runs for PR #4, #5 and #6 (`2e0b7db`) on 2026-12-14. No CI result for later branches was checked.
- **D-034/D-035 authority**: RESERVE_ADJUST_CONTRACTS records owner confirmation in the slice instruction. Frozen primitives/contracts and historical decision text remain unchanged; integration introduces no policy or decision.
- **Consuming-slice obligations (D-035)**: INBOUND now implements manager identification and blocks normal QC/putaway on frozen or blocked sources. RESERVE-ADJUST now cancels unsupported OPEN inbound work and freezes started work in the combined application; real reconciliation is validated. Outbound/recovery must preserve commitment reconciliation.
- **INV-CORE limitations**:
  - A deferred check that fails at COMMIT (custody, operation FK) returns a generic 500, not a business error. Only a programming error in a workflow handler can reach it, and nothing is recorded.
  - Inventory primitives are proven through test-only commands; each workflow slice proves AT-14/16 for its own endpoints.
  - There are no membership or role-change commands yet.
  - Worker reads/execution are supplied by INBOUND and OUTBOUND + RECOVERY; independent acceptance remains pending.

### Deferred from FOUNDATION-002 (reported limitations; owner did not expand the task)
| Limitation | Deferred to |
|---|---|
| AT-14 and AT-16 are proven only at kernel level, with test-only commands | **Partly done in INV-CORE**: proven for the zone, location and SKU commands (IT-C01). Each workflow slice proves them for its own commands |
| No read-only REPEATABLE READ snapshot helper (ARCHITECTURE §4 reads) | **Done in INV-CORE** (`db/read-snapshot.ts`, IT-I09) |
| No `Retry-After` header on the retryable 503 (the message says to retry with the same key) | Not scheduled. Add it only if a client needs it |
| Client persistence of pending key and payload across reload, and retry of the confirmation only (ARCHITECTURE §4) | INV-CORE keeps the key in memory until the request settles, so it survives retries but not a reload. RESERVE-ADJUST now persists physical adjustment confirmations across reload; INBOUND persists worker task commands across reload |
| FOUNDATION-001 CI and Codex revalidation results are owner-reported, not read by Claude Code | No action needed; recorded as owner-reported in TEST_PLAN §8 |
| Hosted validation blocked (D-032 provisional) | Hosted smoke test, once access is provided |
- **Managed provisioning is simulated only**:
  - Supabase's actual roles, default privileges and pooler are not modelled. Nor is whether its administrator can grant on the project database, or whether it logs DDL statements that contain passwords.
- **Login lock wait**: login sets no lock timeout, so it waits while a user row is locked. The kernel's lock-timeout → 503 mapping applies only to commands; auth is unchanged (D-031, no auth hardening in FOUNDATION-002).
- High schedule risk: implemented P0 slices still require independent acceptance and hosted validation. Unknown-age adjustment policy is resolved by accepted D-035 and implemented in RESERVE-ADJUST. Abnormal incomplete actual departure still needs owner resolution before affected implementation. Safety/scanner hardware not validated. Preserve P0; no fabricated tests or compliance.
- Toolchain: Node 26 is now also LTS; Node 24 kept per architecture. pnpm 11/12, TypeScript 7 and other newer majors deliberately not adopted (D-029).

## Milestone B — RESERVE-ADJUST (Codex)
Base `669eac3` (merged INV-CORE), isolated worktree `/private/tmp/wms-reserve-adjust`, branch `codex/reserve-adjust`. Implementation and local validation complete; handoff accepted for independent review. Owner authorized candidate publication on 2026-12-14; independent review remains pending. Both candidates are now locally integrated on the isolated Milestone B branch (see current state above); GitHub merge remains unauthorized.

- Manager order creation/editing; atomic repeated-SKU FEFO/FIFO allocation; committed shortage holds; storage expiry revalidation; complete replacement with immutable lineage.
- Authorized physical gains/losses, stale balance protection, cost snapshots, oldest-reservation preservation, truthful F→D loss, task invalidation/frozen uncertainty and verified exception closure. Manager screens include explicit retry across lost physical confirmations.
- Frozen inventory and inbound/task implementation unchanged. Existing inventory tests received only owner-approved real order-line fixture changes. Shared files contain required registrations and test setup.
- Handoff and integration obligations: [RESERVE_ADJUST_CONTRACTS](RESERVE_ADJUST_CONTRACTS.md). Actual validation: [TEST_PLAN §8](TEST_PLAN.md). Hosted validation and independent review remain separate.

## OUTBOUND + RECOVERY autonomous continuation — implementation complete

Owner authorized local commits and a separate implementation worktree on 2026-12-14. Milestone B acceptance candidate **8317e23ebb0a0b7d85adeed5b9214324c98f69df** is preserved on `codex/milestone-b-acceptance`; it is not independently accepted. Current continuation: `/private/tmp/wms-outbound-recovery`, `codex/outbound-recovery`, from that candidate. No push/main merge or original candidate modification.

Implemented release/discrete pick claims; scan-validated partial picks and verified short resolution/replacement; immutable package sequences; capacity-claimed staging and unique complete dispatch; cancellation stop/assignee acknowledgement, verified manager reconciliation, physical recovery and repack; manager and worker forms using persistent exact-request retry. Migration IDs `1797552000000` (OUTBOUND), `1797638400000` (RECOVERY). Production inventory primitives remain unchanged. Final validation passes: **150 unit, 240 integration, 15 browser tests, 100 provisioning simulation checks**, frozen install, clean migration/rerun, lint/typecheck/build and private-schema verifier. New operational coverage includes expiry recovery/replacement/repack through dispatch, loss during started recovery, complete and unresolved actual departures, and both cancellation race orderings. See [TEST_PLAN §8](TEST_PLAN.md#8-validation-results-actual-runs-only). The local commit containing this handoff is the OUTBOUND + RECOVERY implementation candidate; independent review and owner acceptance remain pending.

Open owner policy: incomplete/identity-uncertain actual departure has no approved terminal treatment. It is recorded as `ACTUAL_DEPARTURE_UNRESOLVED`, holds the order and blocks dependent recovery; no partial shipment or fictitious reversal. Normal lifecycle and verified complete departure continue under approved architecture.


## PLAN-INTEL — autonomous implementation

Owner-authorized continuation on the existing isolated `codex/plan-intel` checkout, base `1c6b421`; no push/main merge or preserved-candidate modification. Approved FR-019–022/BP-21–32 implemented: covered real/synthetic demand and shortage, distinct-order multi-day workforce, exact cost/unknown-cost/loss-snapshot estimates and deterministic read-only recommendations. Manager Centre provides settings, reload-safe pending-command retry, explanations and visual comparison. Existing FR-023/024 contracts, frozen inventory and D-036 blocking behavior remain unchanged. Migration `1797724800000`; no dependency or policy change. [Handoff](PLAN_INTEL_HANDOFF.md).

Final validation passed **157 unit, 262 PostgreSQL integration (22 new planning cases), 19 browser and 100 provisioning simulation checks**; frozen install, clean eight-migration apply/no-op rerun, lint/typecheck/build and private-schema/frozen-path checks passed. The owner-authorized local commit containing this handoff is the PLAN-INTEL implementation candidate; independent review is pending. Hosted validation remains blocked as above.
