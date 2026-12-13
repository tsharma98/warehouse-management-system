# Test Plan

> **Status: planned, not executed.** Acceptance tests are defined for the approved Milestone 03 scope; no application code exists and **no results exist**. Record only real results in §8.

Tests trace to requirement IDs in [REQUIREMENTS.md](REQUIREMENTS.md). Tooling is chosen after architecture is accepted. Acceptance tests AT-01–AT-27 and the demo scenario are defined once, in REQUIREMENTS.md §4–5 (not duplicated here); AT-## also names EC-##.

## 1. Strategy
_Tooling TBD (architecture pending). Planned levels: unit, integration (API+DB, rollback, constraints), end-to-end demo, concurrency/idempotency, security/authorization. P0 AT-01–AT-24 gate submission; AT-25–27 and P1-T## are conditional on validated P0 and are not submission gates._

## 2. Acceptance criteria traceability
| Requirement | Acceptance criterion | Test ID(s) | Status |
|---|---|---|---|
| FR-001–006, 008–013 (P0 core) | See REQUIREMENTS.md §1 and §4 | per REQUIREMENTS.md Tests column | Planned |
| FR-019–024 (P0 amendments) | AT-18–AT-24 | AT-18, 19, 21, 22, 23, 24 | Planned |
| NFR-001–006 (P0) | Atomicity, concurrency, idempotency, authz/audit, uncertainty, reproducibility | AT-16; AT-05/06/23; AT-02/13/14; AT-15; AT-09/11; AT-20 | Planned |
| FR-025–027 (P1 optional) | AT-25–AT-27 | AT-25, AT-26, AT-27 | Conditional |
| FR-007, 015, 016, 028, 029; NFR-007, 008 (P1) | Refinements below | P1-T01–P1-T07 | Conditional |
| DOC-01 | Concise source-cited comparison with access limitations, no unsupported claims | Review | Planned |

Conditional P1 tests (run only if the P1 item is implemented; refine existing approved P1 intent, add no scope):
| ID | Covers | Expected |
|---|---|---|
| P1-T01 | FR-007 | Replenishment task respects pending capacity; dependent pick waits and is not double-served. |
| P1-T02 | FR-015 | Automated replenishment triggers deterministically and cannot overcommit capacity or stock. |
| P1-T03 | FR-016 | Authorized partial shipment deducts only shipped quantity; remaining demand reconciled, not lost. |
| P1-T04 | FR-028 | Count variance requires reconciliation via authorized adjustment; no blind overwrite; commitments revalidated. |
| P1-T05 | FR-029 | Lots below configured minimum shelf life are ineligible for allocation. |
| P1-T06 | NFR-007 | Documented performance targets measured on representative data. |
| P1-T07 | NFR-008 | Monitoring/accessibility checks as defined when implemented; no offline-sync claim. |

Additional architecture-derived adversarial checks (refine approved guarantees, add no features): incoming capacity release, concurrent mixed-SKU placement, stale adjustment, cancellation/confirmation races, physical uncertainty. IDs to be assigned once architecture is accepted.

## 3. Unit tests
| ID | Target | Scenario | Expected | Status |
|---|---|---|---|---|
| UT-001 | | | | Not started |

## 4. Integration tests
(API + database, transaction rollback, constraint enforcement.)
| ID | Scope | Scenario | Expected | Status |
|---|---|---|---|---|
| IT-001 | | | | Not started |

## 5. End-to-end workflows
| ID | Workflow | Steps | Expected | Status |
|---|---|---|---|---|
| E2E-001 | | | | Not started |

## 6. Concurrency & idempotency tests
| ID | Scenario (e.g. simultaneous actors on same stock; retried request) | Expected invariant | Status |
|---|---|---|---|
| CT-001 | | | Not started |

## 7. Security tests
(Authentication, role-based authorization, input validation, audit trail.)
| ID | Scenario | Expected | Status |
|---|---|---|---|
| ST-001 | | | Not started |

## 8. Validation results (actual runs only)
| Date | Commit | Suite | Command | Passed/Failed/Skipped | Notes / known failures |
|---|---|---|---|---|---|
| — | — | — | — | No runs yet | |
