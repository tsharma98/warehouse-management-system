# Requirements audit

> **At submission (2026-12-16):** the submitted application is `c0e8b48`. Its API and database are the same as `c226022`; UX-01 to UX-03 changed only the browser and add camera scanning (D-045) and a 3D logical schematic (D-046). All tests were rerun on `c0e8b48` ([TEST_PLAN](TEST_PLAN.md#final-delivery-01--assessment-submission-2026-12-15)). Hosted: the owner ran the workflow on the hosted application; no agent did. The classes below are otherwise unchanged.

Claude Code, 2026-12-15. Code checked: `33ef0d0` on `claude/release-integration`; FR-010, FR-012 and NFR-003 updated for `c4f338b`. Updated for the final candidate `c226022` (FR-012, NFR-003, NFR-006 and FR-030), and for the owner decisions of 2026-12-15; its API and database are the same as in `c4f338b`. The code was read against [REQUIREMENTS.md](REQUIREMENTS.md); test names and results were not taken on trust from earlier reports. Test evidence per acceptance test: [P0_ACCEPTANCE_MATRIX.md](P0_ACCEPTANCE_MATRIX.md).

**This is the author's audit, not independent acceptance.** Claude Code wrote part of this system.

## Result

| Class | Count | Items |
|---|---|---|
| Implemented and validated | 15 | FR-004, 005, 006, 008, 013, 019–024, NFR-001, 002, 004, 005 |
| Implemented with validation limitations | 8 | FR-002, FR-003, FR-009, FR-010, FR-011, FR-012, NFR-003, NFR-006 |
| Partially implemented | 1 | FR-001: warehouse name and time zone can only be set at installation. Accepted by the owner as a submission limitation (2026-12-15) |
| Deferred | 10 | P1: FR-007, 015, 016, 025–029, NFR-007, 008 |
| Unimplemented | 4 | P2, excluded by approval: FR-014, 017, 018. Also DOC-01, the product comparison |

Every P0 requirement has working code and passing tests. No P1 feature is claimed anywhere as done.

## How to read it

- **Validated** means: automated tests against a real PostgreSQL, and browser tests where a screen is involved, pass on `33ef0d0` locally, and in CI on `b619d80`, which has the same code. It does not mean hosted, load-tested or tried by warehouse staff.
- **With validation limitations** means: the code covers the requirement, but an important check is still missing. The last column says which one.
- **Second agent** shows whether an agent other than the author has checked the area.

## Functional requirements, P0

| ID | Class | Second agent | What is missing or limited |
|---|---|---|---|
| FR-001 Setup | Partially implemented | Not recorded for this slice | Zones, locations, products, limits and blocking are complete. The warehouse name, code and time zone come from the installation command (`pnpm db:seed`). The currency is a planning setting. There is no warehouse screen. Running `db:seed` again to change them has side effects (RV-06). **The owner accepted installation-only configuration as an explicit submission limitation (2026-12-15)** |
| FR-002 Receiving | With limitations | Codex, before the redesign | Codex found that a lost answer could record unexpected goods twice (UX-01). Fixed and tested by the author; Codex has not rechecked it |
| FR-003 Inspection, removal | With limitations | Codex, before the redesign | Removal of rejected goods uses the same corrected recovery code (UX-01). Held stock can be inspected again and released; goods marked *restricted* can only be removed |
| FR-004 Putaway, recovery moves | Validated | Both | — |
| FR-005 Stock views, audit | Validated | Codex, audit trail only | Deficits are shown per product and order, not per location |
| FR-006 Reservation | Validated | Claude Code | Slows as order history grows (FA-09) |
| FR-008 Release and picking | Validated | Both | Fixes FA-02 and FA-03 were checked by Codex |
| FR-009 Packing, dispatch | With limitations | Both | An incomplete or unidentified departure is recorded and blocks the order. The owner accepted this fail-closed behaviour as a submission limitation (2026-12-15). How it ends is still unresolved (D-036) |
| FR-010 Adjustments | With limitations | Claude Code | A second tab could record a gain again after a lost answer (RV-04). Corrected and tested by the author; Codex has not checked it |
| FR-011 Cancellation | With limitations | Both | Same limitation, D-036. The corrected cancellation text (UX-03) has not been rechecked |
| FR-012 Manager and worker screens | With limitations | Codex: FAIL on `8d80cc0` | UX-01 to UX-04 and RV-01 to RV-04 are corrected but not accepted. The visual interface (control tower, floor plan, worker messages): Codex reviewed `c226022` independently: visual verdict **PASS WITH LIMITATIONS** ([report](reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md)), VQ-01 to VQ-05 passed, FVA-01 to FVA-03 open. The author's own checks are in the [report](VISUAL_QA_REPORT.md). Functional acceptance remains outstanding. Not tried by real users or with a scanner |
| FR-013 Batch and expiry | Validated | Claude Code | — |
| FR-019 Forecast | Validated | Claude Code | One uplift for all products |
| FR-020 Labour | Validated | Claude Code | — |
| FR-021 Money estimates | Validated | Claude Code | Estimates, not accounting |
| FR-022 Intelligence centre | Validated | Claude Code | All approved triggers (BP-32) exist |
| FR-023 Weight limits | Validated | Not recorded for this slice | Illustrative limits, not certified |
| FR-024 Spatial data | Validated | Not recorded for this slice | Stored and shown. The UX-03 3D view (D-046) is a logical schematic and does not use the coordinates |

"Not recorded for this slice": the inventory core was merged by the owner (PR #3), but this repository holds no separate review report for it. Later reviews ran its tests again.

## Non-functional requirements, P0

| ID | Class | Evidence and limits |
|---|---|---|
| NFR-001 Atomic | Validated | Failures injected midway through commands roll everything back (AT-16) |
| NFR-002 Concurrent | Validated | Forced races on separate database connections (AT-05, 06, 23). Correctness only, no speed target |
| NFR-003 Safe retry | With limitations | The server part is validated (AT-02, 13, 14). The browser part failed the [final revalidation](reviews/FINAL_RELEASE_REVALIDATION_CLAUDE.md): a retry after an ended session, another user or a second tab could apply a command twice. Corrected in `c4f338b`, not accepted. **RV-02 is an open release blocker** ([final delivery](FINAL_DELIVERY.md)) |
| NFR-004 Authorization, audit | Validated | Role, warehouse and task checks on the server (AT-15). Refused requests are not written to the audit trail |
| NFR-005 Uncertain work | Validated | Doubtful work stays blocked and visible (AT-09, 11) |
| NFR-006 Setup, demo, usability | With limitations | `pnpm demo`, its walkthrough and the production image work on one Mac, and CI builds from a clean checkout on Linux. "Usable" was judged by AI agents and browser tests, not by managers or workers |

**Invariants INV-01 to 16:** held by database constraints, triggers and permissions. Checks that recompute all stock run after the stock scenarios, and one test proves that they detect stock changed outside the ledger.

## Approved after the baseline

| Item | State |
|---|---|
| FR-030 Floor plan in two dimensions, D-040 visual direction (first proposed as "D-039") | Approved by the owner, 2026-12-15. Built on `claude/visual-wms`, only reads data. Codex reviewed `c226022` independently: visual verdict **PASS WITH LIMITATIONS** ([report](reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md)), VQ-01 to VQ-05 passed, FVA-01 to FVA-03 open: insufficient floor-plan tile-border contrast (FVA-01), ambiguous zone capacity numerator labels (FVA-02), usability limits of a large floor plan (FVA-03). Not a claim of full accessibility compliance |

## P1, P2 and research

| Item | Class | Note |
|---|---|---|
| FR-007, 015 Replenishment | Deferred | Workers pick directly from storage |
| FR-016 Partial shipment | Deferred | Incomplete orders are held |
| FR-025 3D viewer | Deferred | The coordinates exist (FR-024) |
| FR-026 Simulated automation, FR-027 Assistant | Deferred | No code |
| FR-028 Cycle counts | Deferred | Single corrections exist (FR-010); there is no count process |
| FR-029 Minimum shelf life | Deferred | Only expired stock is excluded |
| NFR-007 Performance targets | Deferred | No measurement under load |
| NFR-008 Monitoring, accessibility | Deferred | Keyboard focus, tabs and phone layout are tested in part. No monitoring and no accessibility audit |
| FR-014, 017, 018 | Unimplemented | Outside the approved scope (P2) |
| DOC-01 Comparison with SAP, Oracle, Manhattan and others | Unimplemented | Domain sources are cited in [DOMAIN.md](DOMAIN.md), but no comparison was written. Make no claim of alignment with Gartner or with any product |

The interview keywords *automated* and *3D* are therefore covered only by scope decisions and coordinates, not by features.

## Unsupported or outdated claims found

| Claim | Where | Action |
|---|---|---|
| "Implementation and verification pending", "all acceptance tests are planned, not executed" | REQUIREMENTS | Status note added. The approved text is unchanged |
| Results still described for `bb2dd36`, CI pending | TEST_PLAN, status line and §2 | Updated |
| DOC-01 "Planned" | TEST_PLAN §2 | Now "Not done" |
| FR-001 "Met" without its limit | P0_ACCEPTANCE_MATRIX | Limit added |
| "Implementation and verification pending" in decisions D-013 to D-027 | DECISIONS | Left as written: it was true when each decision was accepted |

## To close the gaps
1. Codex checks UX-01 to UX-04 and RV-01 to RV-04 ([checklist](CODEX_ACCEPTANCE_CHECKLIST.md)). This covers FR-002, 003, 010, 012 and NFR-003.
2. Done for the submission: the owner accepted D-036's fail-closed behaviour and installation-only settings for FR-001 as limitations (2026-12-15). After submission: the departure reconciliation policy (FR-009, FR-011) and, if wanted, a settings screen (FR-001).
3. FVA-01 to FVA-03, if the owner wants them corrected after submission.
4. DOC-01 is either written from official sources or formally dropped.
