# Independent final remediation revalidation

**Verdict: FAIL — pre-submission corrections required.** The stock/cancellation remediations passed the exercised regressions. A new demo-initialization safety defect prevents approval of the complete candidate. A pre-existing order-list completeness gap also contradicts the P0 completeness claim. There was no observed stock creation/loss, double application, unauthorized mutation or D-036 fail-open in these checks.

Reviewed on 2026-12-14 by Codex. Candidate `45daa6e29099eaf67f6e0c3a363e3fc8e1723129`, branch `codex/final-review`; production diff `2e0b7db..45daa6e`. No production implementation changed. Companion: [engineering assessment and incremental plan](FINAL_ENGINEERING_QUALITY_CODEX.md). Commands, failures and limitations: [execution evidence](evidence/FINAL_REVIEW_EXECUTION.md).

## Scope and independence

Read AGENTS, PROGRESS, approved REQUIREMENTS/ARCHITECTURE and applicable decisions, FINAL_HANDOFF, P0_ACCEPTANCE_MATRIX, FINAL_ACCEPTANCE_REMEDIATION and the preserved original Claude review. Prioritized FA-01, FA-04 and FA-08, then reviewed the remaining remediation changes, demo scripts, image and deployment instructions.

| Area | Independence of this assessment |
|---|---|
| Claude-authored changes in `328bd7b`, `351ceaa`, `bb2dd36`, final documentation | Independent review; Git author names alone do not distinguish agents. Attribution follows the handoffs/journal |
| Claude portions of INBOUND | Read the expectation/receipt/QC/putaway, unexpected-goods, identification and removal paths; exercised inherited production-handler tests. This covers the handoff's omitted review area, with the attribution limit below |
| Earlier Codex RESERVE-ADJUST, OUTBOUND/RECOVERY, PLAN-INTEL and INBOUND takeover contributions | Regression-tested and assessed for maintainability; **self-assessment, not independent acceptance** of those implementations. FRV-03 below is in this category |
| Previously accepted foundation/auth/kernel/INV-CORE | No fresh acceptance review. Read transaction/primitive interfaces where the changed code depends on them; existing suites run to detect integration regressions |

The requested Buncha controller directory was inspected read-only as an owner preference. No source from that repository was copied. No new policy or architecture decision was approved. D-036 stays Open; D-037 stays Proposed. The original review, preserved candidates, other worktrees and owner demo resources were not changed.

## Findings

### FRV-01 — Medium, blocking: the demo launcher can seed and populate a non-demo database

**Introduced by Claude's demo change.** [demo-serve.ts:30](../../apps/api/scripts/demo-serve.ts#L30) checks that `DEMO_DATABASE_URL` exists, then uses it for both seeding and the running application. Only the separate migration URL is checked for a local `*_demo` target by [demo-reset.ts:13](../../apps/api/scripts/demo-reset.ts#L13). The launcher never verifies that the two URLs identify the same database, or that the runtime target is a local demo database, before resetting/seeding.

**Executable evidence:** in the disposable review PostgreSQL only, migrated an empty sentinel database named `codex_review_wrongtarget_test`. Supplied that database as the runtime demo URL, and `codex_review_demo` as the migration demo URL. `pnpm demo` reset the latter, then successfully seeded and populated the **non-demo sentinel** on app port 3312. Observed sentinel contents afterward: **2 users, 3 SKUs, 10 inventory movements, 2 orders**. Stopped the review server. No shared database was involved. The ordinary non-demo-name and nonlocal-host checks in the reset script both refused as expected; they do not protect the runtime target.

This matters beyond adding synthetic records: [seed.ts:46](../../apps/api/src/db/seed.ts#L46) documents and implements password reset/session revocation on repeat seeding. A misconfigured runtime URL can therefore change an existing database even if demo setup later refuses its SKUs. This is an operator configuration safety defect, not a remotely callable endpoint vulnerability. It violates NFR-006's safe reproducible demo expectation and the launcher's stated isolation guarantee.

**Proposed correction:** before any reset or seed, validate both URLs, require local demo targets and compare normalized host/port/database identities while allowing different runtime/migration credentials. Reject connection-parameter overrides that can change the effective destination; inspect the actual connected database identity before destructive work. `--keep` should also validate its runtime target. Keep the explicitly targeted hosted `demo:setup` workflow separate from the local launcher.

**Regression coverage required:** matched pair succeeds; mismatched database/host/port, non-demo runtime, malformed/missing URL and disallowed overrides fail before either target changes. Assert existing users/sessions and sentinel schema survive rejection. Exercise `--keep`. Use throwaway resources only.

### FRV-02 — Low, non-blocking product finding: a new browser regression has an unsynchronized refresh

**Claude-authored test, pre-existing refresh UI.** [outbound-recovery.spec.ts:66](../../tests/e2e/outbound-recovery.spec.ts#L66) clicks Refresh order, then waits for a heading already present before the click. The new recovery-withdrawal scenario at [line 208](../../tests/e2e/outbound-recovery.spec.ts#L208) immediately requests cancellation with the cached version.

Actual full browser run: **20 passed, 1 failed**. Failure at line 221: expected `CANCELLING`, received `RELEASED` with **“Order changed. Reload before submitting.”** The trace text showed old pick progress followed by refreshed progress. The API refused the stale version correctly. Three focused, unmodified repeats then passed (**3/3**).

A later complete run, with the two reviewer browser probes added and original tests unchanged, passed **23/23 in 40.1 s**. Keep both results; do not characterize the original run as green or infer a server cancellation defect from it. Synchronize on the selected order GET **and its updated rendered business state**, rather than a static heading, before relying on this test in CI. Consider visible refresh progress/disabling version-dependent actions while refreshing as a later UX improvement. This is separate from FA-11's command-completion refresh fix, whose unit test and additional HELD recovery probes passed.

### FRV-03 — Medium, P0 completeness gap: orders beyond the newest 200 cannot be browsed

**Pre-existing Codex code; self-assessment, outside the Claude remediation diff.** [orders.routes.ts:21](../../apps/api/src/modules/orders/orders.routes.ts#L21) always selects `LIMIT 200`, with no pagination/filter parsing, total or continuation. [OrdersPage.tsx:23](../../apps/web/src/features/orders/OrdersPage.tsx#L23) consumes that list with no next page. An older known ID remains directly readable; the list provides no way to discover it.

The new review probe R11 inserted **205 valid OPEN order/line fixtures** into the isolated database. `GET /orders?limit=1&offset=200` returned **200 items**, ignored both parameters and provided no `page` property; the database still held 205 orders. The passing probe **asserts the observed defect**, not acceptance of that behavior. This concrete boundary test is why this previously unreported area was reopened.

ARCHITECTURE §4 explicitly requires paginated/filterable lists, supporting FR-012. The AT-20/demo evidence below 200 orders does not establish that contract. Before claiming complete P0 conformance, add scoped deterministic pagination/filtering and a usable continuation in the manager screen. Cover 0/1/200/201+ rows, warehouse boundaries and older held/cancelling orders. Keep batching the per-order reads as a separately reviewable performance improvement; pagination does not require changing stock rules.

## Remediation disposition

These dispositions concern the exercised remediation behavior, not independent approval of every pre-existing slice.

| Finding | Result and evidence |
|---|---|
| **FA-01: loss completes cancellation** | Pass. Existing four regressions plus review R01–R06: full/partial loss, recovery before last loss, remaining custody preserved, unsupported OPEN recovery invalidated, started uncertainty retained, duplicate/conflicting requests, forced concurrent losses, and rollback after order update but before package finalization. Finalization remains in the kernel transaction; Q=S+F+D+H+R, ledger/balance projection and custody checks run after each probe |
| **FA-04: cancel unstarted outbound work** | Pass. Existing recovery/PACK tests plus R07–R09: STAGE withdrawal releases unit/weight capacity, DISPATCH replacement deducts once, both forced start/cancel orderings yield one success and one state rejection. Manager-only, started cancellation refused, PICK still refused; no custody movement on withdrawal |
| **FA-08: revalidation preserves active hold** | Pass. Existing regression plus R10: open exception yields `HELD` with visible reason; exact replay returns the same outcome/result without extra audit; worker denied |
| FA-02: truthful HELD feedback | Pass in exercised paths. `pending-command` carries outcome for initial result, exact retry and operation lookup. Worker shows **Not recorded**, manager shows **not done** or explicitly recorded open exception. Existing browser scenario plus two independent lost-HELD-response/reload probes passed |
| FA-03: report started task on held order | Pass. Report form remains available for IN_PROGRESS work. Both independent browser recovery paths successfully report after HELD, reach EXCEPTION and retain zero picked custody |
| FA-05: audit access | Pass. Changed route uses manager authorization, warehouse-filtered operation join, bound parameters and a read-only repeatable-read count/list snapshot. Existing regression proves pagination/filtering, worker denial and exclusion of a foreign warehouse event; browser audit scenario passed |
| FA-06: demo | Normal setup/walkthrough pass in image rehearsal; **safety incomplete, FRV-01** |
| FA-07: operational visibility | Changed overview, all task labels/types, order links and recommendation evidence inspected; corresponding browser assertions passed. Full evidence has the FRV-02 caveat. No broad aesthetic/product acceptance claimed |
| FA-09: history-dependent reservation cost | Existing accepted Low/P1 limitation retained. No migration changed; no new benchmark and no repeated performance review |
| FA-10: recovery condition/expiry feedback | Directed condition is transported to the worker, no condition is preselected, tracked expiry is requested. Existing successful recovery browser path passed; API condition/expiry/scan/assignee regressions passed |
| FA-11: command refresh race | New cancellation-before-invalidation unit test passed. Reviewed both callers and pending settlement paths; no stock optimistic writes. FRV-02 concerns a separate manual-refresh test synchronization boundary |

**D-036:** original and independent tests keep abnormal departure blocked after full custody loss. Generic resolution, directed recovery and later complete-departure attempts are refused while the abnormal exception remains open. R06 observed CANCELLING with D=8/R=0. No terminal policy invented.

## Engineering guarantees and P0 evidence limits

The new writes use the transaction-scoped manager supplied by the accepted kernel. Warehouse serialization covers the loss/finalization and task-cancel changes; no external work enters those transactions. R02 revoked package-update permission only in the isolated review database: the failure rolled back movement, buckets, lifecycle, audit and operation together, and exact retry then applied. Forced races use actual PostgreSQL lock waiters, not sleeps to select winners. Authorization and replay remain server-enforced; audit reads introduce no command bypass. Frozen inventory/catalog code and migrations are unchanged across the reviewed diff.

All **270 candidate integration cases passed** in the broad run. The reviewer probes are additional evidence, not a substitute for independent acceptance of earlier Codex code. The P0 matrix's “all pass locally” statement is historical author evidence; it needs FRV-01/02/03 qualifications before being used as a current blanket verdict. Not all warehouse behavior is proved by 24 acceptance labels.

The production image rehearsal passed: pinned frozen install/build, non-root runtime configuration, unknown CA refused, eight migrations then no-op, seed, 17 smoke checks, API-driven synthetic demo/walkthrough and clean SIGTERM. `.dockerignore` excludes env files and tests; runtime image excludes demo scripts. Migrations/seed are operator steps; owner credentials are not supplied to the running service. D-037 approval remains the owner's action. The deployment guide's Config-as-Code deprecation statement agrees with [Railway's current primary documentation](https://docs.railway.com/config-as-code), checked 2026-12-14. Dashboard settings, actual proxy topology, Supabase pooler/TLS/private-schema exposure and HTTPS have **not** been validated on the hosts. The local TLS rehearsal does not close D-032.

No new hosted, scanner, non-Chromium or load evidence. No CI ran on this review branch. The previously recorded append-only setup flake was not reproduced in this run, not diagnosed or erased. The unchanged managed-provisioning simulation was not repeated; a fresh read-only provisioning verifier passed on the review E2E database.

## Recommended submission disposition

1. Fix FRV-01 before advertising the one-command demo as isolated/safe.
2. Resolve FRV-03 before claiming complete P0 list behavior; it is an earlier Codex obligation, not a Claude-remediation regression.
3. Synchronize FRV-02's browser test and obtain a fully green complete browser run on the actual submission candidate. Keep the failure and focused-repeat history.
4. Keep D-036 fail-closed. Owner decides D-037 and hosted submission versus explicitly labelled local fallback; review does not approve either decision.
5. Defer broad persistence/module restructuring until after submission; use the incremental plan in the companion assessment. Re-review fixes independently. No permission to implement, push, merge or deploy is inferred from this report.

Changed by this review: two reports, execution evidence, review-only API/browser probes and PROGRESS/TEST_PLAN/AI_JOURNAL entries. No application, migration, dependency or policy change. No new approved decision. Remaining blockers are the findings above and unexecuted hosted validation if hosting is claimed.
