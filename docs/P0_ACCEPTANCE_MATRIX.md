# P0 acceptance matrix

> **Historical record (marked 2026-12-16).** Last filled for `c226022`. The acceptance tests ran again on the submitted application `c0e8b48` ([TEST_PLAN](TEST_PLAN.md#final-delivery-01--assessment-submission-2026-12-15)); UX-01 to UX-03 changed only the browser. Current state: [SUBMISSION](SUBMISSION.md). The text below is kept as written.

Code verified: `33ef0d0` on `claude/release-integration`, 2026-12-15, on one local machine (macOS, Docker PostgreSQL 17.12, Chromium). Commands and results: [TEST_PLAN.md](TEST_PLAN.md) §8, RELEASE-INTEGRATION. The matrix was first filled in for `bb2dd36` (2026-12-14); the same tests ran again on this code.

Run again on 2026-12-15 for the final candidate `c226022`: 253 unit, 336 integration and 65 browser tests and the walkthrough pass.

**All 24 acceptance tests pass locally. The combined candidate is not independently accepted.** Codex's revalidation of `45daa6e` and its review of the redesign `8d80cc0` both ended in FAIL. Their required corrections are in this code, but the reviewer has not checked them. Hosted behaviour is not tested.

Classification of every requirement, including P1 and P2: [REQUIREMENTS_AUDIT.md](REQUIREMENTS_AUDIT.md).

Test files: `inventory-core`, `inbound`, `inbound-safety`, `reserve-adjust`, `outbound-recovery`, `milestone-b`, `planning`, `catalog`, `command-kernel` and `final-acceptance` are `apps/api/tests/integration/<name>.int.test.ts`. "E2E" is `tests/e2e/<name>.spec.ts` in Chromium. "Walkthrough" is `pnpm demo:walkthrough`, which checks quantities through the API.

## Acceptance tests

| AT | Covers | Evidence that ran | Result |
|---|---|---|---|
| 01 | Full demo flow | `inbound` (AT-01 inbound demo), `outbound-recovery` (AT-01/13), E2E `inbound` and `outbound-recovery`, walkthrough steps 1–4 | Pass |
| 02 | Duplicate receipt | `inbound-safety` (AT-02, retried and concurrent), walkthrough step 1 | Pass |
| 03 | Partial receipt, rejection, removal | `inbound` (partial receipts; QC; authorized removal of rejected stock) | Pass |
| 04 | Blocked or incompatible destination | `inventory-core` (AT-04), `inbound` (putaway rules), walkthrough step 2 | Pass |
| 05 | Concurrent putaway over capacity | `inbound-safety` (AT-05) | Pass |
| 06 | Concurrent orders over stock | `reserve-adjust` (concurrent full orders; no partial allocation) | Pass |
| 07 | FEFO and FIFO | `inventory-core`, `reserve-adjust` (FIFO; FEFO), walkthrough step 4 | Pass |
| 08 | Expiry after reservation | `outbound-recovery` (AT-08; after pick start; packed goods), `reserve-adjust` | Pass |
| 09 | 100 stock, 80 committed, 30 lost | `inventory-core` (AT-09), `reserve-adjust` (100/80/30) | Pass |
| 10 | Short pick without alternative | `outbound-recovery` (AT-10) | Pass |
| 11 | Cancel picked or staged order | `outbound-recovery` (AT-11 and staged cancellation), `final-acceptance` (FA-01, FA-04), E2E, walkthrough step 5 | Pass after fix FA-01 |
| 12 | Incomplete or cancelled dispatch | `outbound-recovery` (post-pack loss; dispatch/cancel race) | Pass |
| 13 | Duplicate dispatch | `outbound-recovery` (AT-01/13), E2E lost response and reload, walkthrough step 4 | Pass |
| 14 | Same key, different payload | `command-kernel`, `inbound-safety`, `catalog`, `planning` | Pass |
| 15 | Unauthorized adjustment or task | `inbound-safety` (AT-15), `reserve-adjust`, `outbound-recovery`, `planning` | Pass |
| 16 | Failure midway | `command-kernel`, `inbound-safety`, `reserve-adjust`, `outbound-recovery`, `planning` (injected failures) | Pass |
| 17 | Wrong SKU, batch or location | `inbound-safety` (AT-17), `outbound-recovery` (scan identity; package contents), walkthrough step 1 | Pass |
| 18 | Forecast and uplift | `planning` (AT-18: 84 and 54; real demand; coverage), walkthrough step 6 | Pass |
| 19 | Labour and gap | `planning` (AT-19; due and overdue counted once) | Pass |
| 20 | Clean setup, usable demo | `pnpm demo`, walkthrough, `pnpm test:image` (clean install, migrate, seed), E2E at desktop and 390 px, screenshots reviewed | Pass locally after fixes FA-06 and FA-07 |
| 21 | Money estimates | `planning` (AT-21; unknown cost; loss snapshots), walkthrough step 6 | Pass |
| 22 | Recommendations | `planning` (AT-22; read-only), E2E `planning`, walkthrough step 6 | Pass |
| 23 | Weight limit | `inventory-core` (AT-23), `inbound-safety` (AT-23), walkthrough step 3 | Pass |
| 24 | Spatial metadata | `catalog` (AT-24), E2E `setup-inventory` | Pass |

## Requirements

| Requirement | Implemented in (`apps/api/src/modules`) | Status and limits |
|---|---|---|
| FR-001, 023, 024 setup, weight, spatial | `catalog`, `inventory/placement.ts` | Met, except that the warehouse name and time zone can be set only at installation. Weight limits are illustrative, not safety-certified |
| FR-002, 003 receiving, inspection | `inbound`, `tasks` | Met. Claude wrote part of this code, so Codex should review it |
| FR-004 putaway and recovery moves | `inbound`, `recovery` | Met |
| FR-005 stock views and audit | `inventory`, `audit` | Met after fix FA-05 |
| FR-006, 013 reservation, FEFO/FIFO, expiry | `orders`, `inventory/eligibility.ts` | Met |
| FR-008, 009 pick, pack, stage, dispatch | `outbound`, `tasks` | Met after fixes FA-02 and FA-03 |
| FR-010 adjustments | `adjustments` | Met after fix RV-04, which still needs independent validation |
| FR-011 cancellation and recovery | `recovery` | Met after fixes FA-01 and FA-04. Incomplete departure stays blocked (D-036) |
| FR-012 manager and worker screens | `apps/web` | Met after fixes FA-07, FRV-03 (order paging) and UX-01–03. The redesign and these fixes still need independent revalidation. There is no screen or command to manage users; accounts come from the seed |
| FR-019–022 forecast, labour, money, advice | `planning` | Met. Estimates, not accounting |
| NFR-001–004 atomic, concurrent, idempotent, authorized | `operations`, `auth`, `apps/web` | Met. Verified against real PostgreSQL with forced races. In the browser, lost answers are settled by exact retry (E2E `pending-recovery`, after fixes UX-01 and RV-01 to RV-04, which still need independent validation) |
| NFR-005 uncertain work stays accountable | `recovery`, `exceptions` | Met. D-036 fails closed |
| NFR-006 reproducible setup and demo | `apps/api/scripts`, `infra` | Met locally. Hosted setup not tested |

## Not validated
- Railway, Supabase, HTTPS and a real proxy.
- Barcode scanner hardware, browsers other than Chromium, and load.
- D-036: the terminal outcome of an incomplete or identity-uncertain departure, which needs an owner decision.
