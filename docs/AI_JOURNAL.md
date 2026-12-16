# AI Journal

Evidence of genuine AI-assisted learning and development. **Record only what actually happened** — no fabricated research, activities, test results or productivity metrics. Add entries chronologically; link to the docs where outcomes landed.

## Baseline
- **Knowledge gap:** The project owner has backend commerce and logistics experience but no direct warehouse management experience. Warehouse concepts, workflows and rules must be learned from scratch.
- **Strategy (see [DECISIONS.md](DECISIONS.md) D-001, D-002):** ChatGPT for domain learning/research/requirements/architecture/planning; Claude Code as primary implementation agent; Codex for independent review/testing/parallel implementation; Git repository as shared source of truth.

## Entry template
Copy for each entry; omit fields that don't apply.
```
### J-### — Title (YYYY-MM-DD)
- Tool / model:
- Question / goal:
- Prompt approach (summary):
- Output summary:
- Source verification (what was checked, against what, result):
- What was learned / corrected:
- Resulting artefact or decision (link: DOMAIN / REQUIREMENTS / DECISIONS / code):
- Validation (tests or review, actual results):
- Reflection (what worked / didn't):
```

## Entries
### J-001 — Project initialization (2026-12-12)
- Tool / model: Claude Code
- Goal: Create shared documentation structure and agent instructions (INIT-001).
- Output summary: Populated AGENTS.md, CLAUDE.md, README.md and `docs/` templates. No domain research, requirements or code produced.
- Source verification: N/A (no domain claims made).
- Resulting artefact: Docs structure; decisions D-001, D-002 recorded from owner-established strategy.

### J-002 — Learning roadmap and teaching adaptation (2026-12-12)
- Tool / model: ChatGPT.
- Goal: Learn sufficient physical warehouse operations within a few hours before requirements discovery.
- Prompt approach: Owner asked for prioritized modules, authoritative sources, realistic scenarios and one module at a time; then explicitly requested video/diagram/practical learning over reading-heavy material.
- Output: Ten-module roadmap; proposed 275-minute budget, hypothetical reference warehouse and checkpoints. Teaching adapted to diagrams, interactive simulations and operational decision exercises.
- Validation: Owner confirmed readiness and submitted exercise answers; video viewing not confirmed. No actual elapsed learning-time measurement.
- Resulting artefact: [DOMAIN.md](DOMAIN.md) research log and assumptions.

### J-003 — Infrastructure and capacity planning (2026-12-12)
- Tool / model: ChatGPT.
- Goal: Reason about physical storage, worker capabilities and receiving readiness.
- Prompt approach: Hypothetical incoming smartphones, refrigerators, ice cream and chemicals; freezer full, forklift operator unavailable.
- Owner reasoning: Assigned secure shelves, ground-level bulk, freezer and chemical zones respectively. Asked which goods remained to unload, proposed proceeding with non-cold goods while waiting, and provisionally retaining cold goods inside truck. In follow-up independently proposed checking future outbound movements, forecasting free space and reserving capacity for incoming ice cream while allowing intervening use.
- Correction: Truck refrigeration cannot be assumed, staging space is bounded, heavy goods may require equipment, and operator availability does not resolve full storage. Planned outbound is not actual released space.
- Source verification: SAP warehouse structures and OSHA safety guidance rechecked during consolidation (DOMAIN S-001, S-007). Capacity reservation/projection model remains exercise-derived; local regulatory compliance unverified.
- Resulting artefact: [DOMAIN.md](DOMAIN.md) §3.1, DR-001–006.
- Validation: Qualitative exercise review; no field validation or software tests.
- Reflection: Owner generated planning opportunities from physical constraints before software design.

### J-004 — Inbound discrepancy handling (2026-12-12)
- Tool / model: ChatGPT.
- Goal: Distinguish PO, ASN, receipt, quality and commercial obligations.
- Prompt approach: Shipment with missing/leaking shampoo, extra milk with shelf-life failures, and two phones sharing an observed serial number.
- Owner reasoning: Accept 90 shampoo and 140 milk, quarantine/investigate phones, record accepted quantities and contact supplier for remainder.
- Correction: Distinguish 5 missing from 5 damaged shampoo; milk +10 against ASN is not excess against PO; retain physical accountability for rejected goods; isolate serial conflict if justified; separate truck departure, receipt, quality release and PO closure. Owner explicitly requested a worked example of the correct approach.
- Source verification: Microsoft inbound load and quality management docs rechecked (DOMAIN S-002, S-003). Exact authorization and disposition policies remain assumptions.
- Resulting artefact: [DOMAIN.md](DOMAIN.md) §3.2, DR-007–013.
- Validation: Scenario arithmetic: 275 arrived, 248 accepted, 27 restricted under stated assumptions. No real receiving transaction or code test.
- Reflection: A unique serial constraint cannot account for a second physical item with the same observed identifier; exception workflow is necessary alongside integrity checks.

### J-005 — Putaway, batch handling and movement reconciliation (2026-12-12)
- Tool / model: ChatGPT.
- Goal: Reason about location eligibility, placement preferences and concurrent physical movement.
- Prompt approach: Allocate 240 incoming B002 shampoo bottles across forward/reserve locations; blocked rack and independent count discrepancy.
- Owner reasoning: 36 to P01, 204 to R02; mix batches because of demand; assign distinct workers; investigate 60 extra units at R01 before updating quantity.
- Correction: Both fewer-stop and consolidation strategies can be valid; mixed batches require policy and traceability; earlier eligible expiry should be accessible; other tasks may compete for capacity; a location discrepancy does not necessarily change total warehouse stock. Reconcile unrecorded transfer before considering adjustment. R01 discrepancy was independent of owner's original allocation.
- Source verification: SAP putaway rules, Microsoft stocking limits, slotting and cycle counting docs rechecked (DOMAIN S-004–006, S-008). FEFO details deferred to Module 04; reservation and recovery controls proposed, not approved.
- Resulting artefact: [DOMAIN.md](DOMAIN.md) §3.3, DR-014–021.
- Validation: Exercise reviewed; both proposed allocations preserve 240 incoming units and leave 156 total eligible free capacity. No implementation or concurrency tests executed.
- Reflection: Physical work is not an ACID transaction; cancellation and retries require explicit reconciliation of real-world state.

### J-006 — Milestone 01 consolidation (after Modules 01–03)
- Tool / model: ChatGPT.
- Goal: Persist shared domain knowledge and genuine learning evidence before Module 04.
- Output: Repository-ready DOMAIN.md and AI_JOURNAL.md based on templates at abe3d0b; J-001 preserved. Initial consolidation attempt ended without delivering files; owner requested clarification and deliverables were subsequently prepared.
- Source verification: Eight official sources opened during consolidation; exact repository templates inspected at baseline commit. No claim of field research or exhaustive vendor comparison.
- Validation: Documentation only; no implementation, tests, commit or push performed by ChatGPT. Owner must review and merge against current working tree.
- Resulting artefact: [DOMAIN.md](DOMAIN.md), this journal. Candidate rules are not approved requirements. Next: inventory management, accuracy and replenishment.

### J-007 — Milestone 01 verification and revised strategy (2026-12-13)
- Tool: ChatGPT; Git executed by owner.
- Evidence: Owner reported successful commit/push 4e8f3d3, two files changed, 152 insertions and 10 deletions; prior conversation independently checked remote commit. Owner synchronized Assessment Context and supplied revised strategy: finish Modules 04–05, then foundational requirements and architecture; Modules 06–10 overlap implementation.
- Reason: No application implementation yet; deadline Dec 16, target Dec 15. Original learning budget was an estimate, not measured productivity.
- Outcome: Incremental development strategy explicitly approved by owner; implementation scope still open.

### J-008 — Inventory reasoning and replenishment (2026-12-13)
- Tool: ChatGPT. Goal: Learn availability, reservations, identity, transaction integrity, FEFO, replenishment and cycle counts through visual simulations.
- Owner reasoning: Correct on-hand 320 and available 260; incorrectly called eligible 260 instead of 300. Selected correct batches for B and C; suggested 50-unit replenishment for B (10 short); proposed continuing verified replenishment while investigating 10 missing at R02; suggested tracking transit and retrying failures.
- Correction: Order B needs 60 additional B002 but pick face has 50 free; interleave 50 replenish/70 pick/10 replenish/10 pick. Separate restrictions from commitments; revalidate all commitments after discrepancies. Prevent simultaneous capacity conflicts before execution; retry logical confirmation with stable identity, not physical movement.
- Source verification: Microsoft inventory, reservations, replenishment, FEFO and cycle-counting pages reopened during consolidation (DOMAIN S-006, S-009–012). Proposed transactional controls are engineering recommendations.
- Result: DOMAIN §3.4, DR-022–032. Scenario arithmetic reviewed; no software tests or field observations.

### J-009 — Outbound execution and reconciliation (2026-12-13)
- Tool: ChatGPT. Goal: Learn release, picking strategies, short picks, packing, staging, dispatch and failure recovery.
- Owner reasoning: Initial release question not answered (focused on later cancellation/recovery). Correctly distinguished 20 missing shampoo from 10 short for Order B; proposed investigation/replenishment in parallel and planning for C. Proposed returning cancelled A goods and checking server status before retry. Correctly calculated all nine final balance values.
- Correction: Release A/B first under scenario deadlines, discrete picking is a reasonable baseline but throughput unknown. Protect other commitments, block cancelled packages, verify and return goods to compatible locations. Dashboard checks cannot guarantee idempotency; transactionally protect the same logical dispatch confirmation.
- Source verification: Microsoft waves, short-pick and packing and SAP goods issue pages reopened during consolidation (DOMAIN S-013–016).
- Result: DOMAIN §3.5, DR-033–042. Final shampoo 60/10/50, toothpaste 25/15/10, soap 5/5/0 (on-hand/reserved/available). No code tests executed.

### J-010 — Milestone 02 handoff preparation (2026-12-13)
- Tool: ChatGPT. Goal: Consolidate foundational discovery and enable requirements/architecture without waiting for remaining modules.
- Output: Updated DOMAIN, AI_JOURNAL, PROGRESS; separate candidate requirements and handoff in MILESTONE_02_HANDOFF.md. Baseline 4e8f3d3; prior milestone artifacts reused, PROGRESS baseline inspected on GitHub. Direct Git network access unavailable in container; no remote modification.
- Validation: Documentation review and package checks only. Owner to review/commit; no product implementation, field research or acceptance tests performed. No claim of specialized compliance or full vendor comparison.

### J-011 — Milestone 03 scope amendment from owner interview notes (2026-12-13)
- Tool: ChatGPT (analysis); Claude Code (documentation integration, DOC-003).
- Summary: Owner supplied original handwritten interview keywords after initial scope approval. ChatGPT mapped keywords against the approved baseline and identified gaps in financial visibility, intelligence, heavyweight constraints and 3D; proposed four P0 additions, three P1 extensions and parallel benchmarking. Owner explicitly approved all eight amendments. This is an example of revised requirements based on new primary context, not field research or implemented features. No application tests executed; external benchmarking remains outstanding.
- Integration check (Claude Code): prepared files merged into docs/; FR/NFR/D/AT identifiers verified unique and cross-linked; DR references in MILESTONE_02_HANDOFF.md verified present in DOMAIN.md. Documentation only; no tests run.
- Resulting artefact: [REQUIREMENTS.md](REQUIREMENTS.md), [DECISIONS.md](DECISIONS.md) D-003–D-012, [MILESTONE_03_HANDOFF.md](MILESTONE_03_HANDOFF.md).

### J-012 — Milestone 04 independent architecture review (2026-12-13)
ChatGPT proposed architecture, owner revised Fastify/Drizzle to familiar Express/TypeORM and selected Railway/Supabase, approved D-013–018 and BP-01–32. Shared review draft independently inspected by Claude Code and Codex; both reported READY WITH REQUIRED FIXES at local dcea84d, no code/tests or remote verification. Claude identified 19 findings and simpler schema; Codex identified 8 findings including overlapping source claims after loss, physical cancellation race and unidentified custody conservation. Consolidation adopted receipt layers, commitment-linked custody, task-derived claims, coarse lifecycle, explicit repacking, physical reconciliation, history coverage and private DB schema. Rejected blanket refusal to record actual loss, unsafe aggregate int casts and any downgrade of AT-18–24 to P1. Owner accepted groups A–G and D-019–027. Original reports and disposition retained. This is design validation, not measured productivity or application verification.
- Integration check (Claude Code, DOC-004): the package was integrated into docs/ on branch claude/doc-004 from dcea84d, which `git ls-remote` confirmed as remote main. D-001–012 were verified byte-identical, REQUIREMENTS §1–7 unchanged (§8 appended only), and BP-01–32, the role matrix and BP-32 rules identical to the owner-approved policy file. No superseded draft structures appear in the accepted architecture. The original reviews are stored unchanged in [reviews/](reviews/), renamed so agent tooling does not load `CLAUDE.md` as instructions; the task prompts are in [handoffs/](handoffs/). Documentation only; no application code or tests.

### J-013 — FOUNDATION-001 implementation (2026-12-13)
- Tool / model: Claude Code (Claude Opus 5.5), the primary implementation agent.
- Goal: Implement the FOUNDATION-001 skeleton from [handoffs/FOUNDATION_001_PROMPT.md](handoffs/FOUNDATION_001_PROMPT.md) on branch `claude/foundation-001` (own worktree) from baseline 40538b3.
- Prompt approach: Owner-authorised task prompt. The agent first read the governing docs (D-013–D-027, BP-01–32, ARCHITECTURE, TEST_PLAN). The scope excluded inventory logic and FOUNDATION-002.
- Source verification:
  - `git ls-remote` confirmed 40538b3 is remote `main`; PROGRESS was corrected to match.
  - Dependency versions were taken from the npm registry at implementation time, not from model memory. TypeScript 7 was rejected because typescript-eslint 8.75 requires `<6.1` (D-029).
  - The PostgreSQL 17 pin is based on Supabase's published platform docs and changelog.
  - TypeORM 1.x migration behaviour was checked against its 1.0 upgrade notes.
- Learned / corrected:
  - Tests found two defects, both fixed. (1) A date assertion depended on ICU's zone name, which is `Asia/Calcutta` rather than `Asia/Kolkata`, so it now asserts offsets. (2) TypeORM 1.x reports a closed pool as `Driver not Connected`, which returned 500; the error mapping now returns 503.
  - Type-aware lint found unsafe `any` flows in tests and in the pg type parser.
- Validation (actual results, details in [TEST_PLAN.md](TEST_PLAN.md) §8):
  - Clean frozen install; lint, typecheck and build pass.
  - Migrations apply to an empty database, and a rerun is a no-op.
  - 33 unit, 56 real-PostgreSQL integration and 4 Playwright tests passed.
  - Mutation check: removing the DATE parser made both date tests fail.
  - Manual outage check: stopping the database container produced generic 503s, and service recovered with the session intact.
- Not done: CI result pending (first run triggered by the owner-authorised branch push). Hosted smoke test not run (no credentials). Independent review pending.
- Resulting artefact: application code under `apps/`, `packages/` and `infra/`; [DECISIONS.md](DECISIONS.md) D-029/D-030 (provisionally accepted by the owner, pending independent validation); [PROGRESS.md](PROGRESS.md); README local setup.
- Reflection: Running against a real database caught the outage mapping defect, and the mutation check confirmed the date tests can fail. This records implementation activity, not measured productivity.

### J-014 — FOUNDATION-001 independent validation by Codex (2026-12-14)
- Tool / model: Codex, as independent reviewer. Claude Code recorded this entry from Codex's preserved report and did not take part in the review.
- Goal: Validate candidate `522dbca` against the docs and [handoffs/CODEX_VALIDATION_PROMPT.md](handoffs/CODEX_VALIDATION_PROMPT.md), independently of Claude Code's own tests.
- Method (from the report):
  - Separate worktree and isolated PostgreSQL. The shared `wms-db-1` was not touched.
  - Reproduced the full suite, then added temporary adversarial tests that use real database-lock barriers.
  - Ran database, managed-role and outage probes, plus static credential checks.
- Result: **FAIL**. All 93 original tests reproduced, but the adversarial suite gave 4 passed and 3 failed.
  - F-01 (High): obsolete credentials could still issue a session.
  - F-02: session replacement was non-atomic.
  - F-03: concurrent reset violated `user_sessions_revoked_ck`.
  - F-04: hosted provisioning relied on superuser-only `ALTER ROLE` attributes.
- Not verified by Codex: CI (no `gh`; GitHub API returned 403) and the hosted smoke test (no access).
- Artefacts:
  - [reviews/FOUNDATION_001_REVIEW_CODEX.md](reviews/FOUNDATION_001_REVIEW_CODEX.md) (unchanged);
  - [reviews/FOUNDATION_001_REVIEW_CODEX_EVIDENCE.md](reviews/FOUNDATION_001_REVIEW_CODEX_EVIDENCE.md).
- Reflection: The original suite was all green, yet the concurrency and fault-injection tests exposed real defects. This supports AGENTS §9: the implementer's own tests are not enough for approval.

### J-015 — FOUNDATION-001-FIX-001 remediation (2026-12-14)
- Tool / model: Claude Code (Claude Opus 5.5), the implementer, working on `claude/foundation-001` in its own worktree.
- Goal: Fix F-01 to F-04 from [handoffs/FOUNDATION_001_FIX_001_PROMPT.md](handoffs/FOUNDATION_001_FIX_001_PROMPT.md) without changing architecture or scope.
- Approach:
  1. Re-ran Codex's unmodified adversarial file on `522dbca` and reproduced its result: 4 passed, 3 failed.
  2. Wrote permanent regression tests (IT-F09) that reuse Codex's lock-barrier reproductions and add production-seed and lock-order cases.
  3. Ran IT-F09 against the reverted original source: 5 of 6 failed.
  4. Fixed the code until IT-F09 passed 6/6 and Codex's file passed 7/7.
- Learned / corrected:
  - **F-01 root cause:** the session INSERT's FK check takes only `FOR KEY SHARE`, which does not conflict with an UPDATE of the user row. An explicit `FOR SHARE` in the issuance transaction closes the race.
  - **Deadlock found by mutation:** with the old per-user seed order, that new lock deadlocks (`40P01`), because login can revoke another user's session. Hence the lock order in D-031.
  - **F-04 cause:** a non-superuser `CREATEROLE` administrator cannot even set `NOSUPERUSER`, `NOCREATEDB` or `NOBYPASSRLS`. Restrictive attributes therefore have to be set at `CREATE ROLE`.
  - **Pre-flight check:** confirmed that Node's `--env-file` never overrides a variable already set in the environment. Without that, the simulation's CLIs could have reached the shared local database.
- Validation (actual results in [TEST_PLAN.md](TEST_PLAN.md) §8):
  - lint, typecheck and build pass;
  - 33 unit, 62 integration and 4 E2E tests pass;
  - `pnpm test:provisioning` passes 100 simulated checks;
  - diff and secret checks pass.
  - GitHub Actions had already passed on `522dbca`; Claude Code read this through the public GitHub API.
- Not done:
  - CI on the remediation (triggered by the owner-authorised push; result pending);
  - independent re-validation;
  - the hosted smoke test (no access). F-04 is validated by simulation only.
- Resulting artefacts:
  - code under `apps/api/src/` and `infra/db/`, plus IT-F09;
  - [FOUNDATION_001_REVIEW_DISPOSITION.md](FOUNDATION_001_REVIEW_DISPOSITION.md);
  - D-031 (accepted by the owner) and D-032 (provisionally accepted pending hosted validation), and status notes on D-029 and D-030, which stay provisional.
- Reflection: Each fix came with evidence that the test can fail: tests failing on the original, and a mutation for the lock order. This records activity, not measured productivity.

### J-016 — FOUNDATION-001 revalidation and acceptance (2026-12-14)
- Tool / model: Codex (independent reviewer); acceptance by the project owner.
- Source: reported by the owner in the [FOUNDATION-002 handoff](handoffs/FOUNDATION_002_PROMPT.md). Claude Code did not see Codex's revalidation report or the CI runs. It confirmed only that local `main` holds merge commit `c83dbcf` (PR #1).
- Result, as reported:
  - Both updated CI runs passed on `080275d`.
  - Codex's targeted revalidation passed: 33 unit, 69 integration and adversarial, 4 E2E tests, 100 provisioning checks.
  - The owner accepted D-029, D-030 and D-031 and merged PR #1. D-032 stays provisional until actual hosted validation, which is still outstanding.
- Reflection: The review → fix → independent revalidation loop (J-014, J-015, this entry) closed before the next slice began, as AGENTS §9 intends.

### J-017 — FOUNDATION-002 transactional command kernel (2026-12-14)
- Tool / model: Claude Code (Claude Opus 5.5), the implementer, in worktree `../wms-foundation-002` on `claude/foundation-002` from `c83dbcf`.
- Goal: Implement the command kernel from [handoffs/FOUNDATION_002_PROMPT.md](handoffs/FOUNDATION_002_PROMPT.md) (D-023–D-026, ARCHITECTURE §4, AT-14, AT-16) without inventory or workflow logic.
- Approach:
  1. Read the accepted contracts and both architecture reviews' kernel notes (R-12, the D-023 notes, AR-06).
  2. Ran the baseline integration suite in the new worktree: 62 passed.
  3. Built the kernel, a migration and the operation lookup.
  4. Tested through test-only probe commands in a disposable schema, so no production endpoint is fake.
  5. Injected four kernel defects one at a time to confirm the tests can fail.
- Learned / corrected:
  - **Append-only vs insert-last.** The operation row cannot be inserted first and updated later, because history is append-only. Making the audit → operation FK deferred lets history written during execution reference an operation row inserted last, in the same commit. The FK is still enforced at COMMIT (tested: 23503).
  - **READ COMMITTED recheck.** The session check after `FOR SHARE` on the user runs as a separate statement, so it sees revocations committed while the command waited for the lock. Tested by revoking during a lock wait.
  - **Deadlock victim.** The test makes the kernel the transaction that waits first, so its own deadlock check (after `deadlock_timeout`) finds the cycle and aborts it.
  - **Migration safety.** Leftover hand-inserted operations in a reused test database would block the NOT NULL `outcome` column. The integration setup now rebuilds the test schema rather than the migration inventing outcomes.
- Validation (actual results in [TEST_PLAN.md](TEST_PLAN.md) §8):
  - frozen install, lint, typecheck and build pass;
  - 71 unit, 100 integration and 4 E2E tests pass;
  - 100 simulated provisioning checks pass;
  - migration down/up works;
  - each of the four mutations failed the intended tests (8, 2, 2 and 7 failures).
- Not done:
  - independent review;
  - CI (nothing committed);
  - hosted validation (blocked);
  - business-level AT-14/AT-16 for real commands (INV-CORE onward).
- Resulting artefacts:
  - `apps/api/src/modules/operations/`, `apps/api/src/time.ts`, `packages/contracts/src/operations.ts`;
  - migration `1797206400000-CommandKernel`;
  - IT-K01–K05 and UT-K01–K03;
  - D-033, proposed here and later accepted by the owner, subject to the replay and authorization contracts.
- Reflection: Mutation checks showed which assertions carry each guarantee. For example, the clock-after-lock rule is tested only through a lock-wait barrier. This entry records activity, not measured productivity.

### J-018 — FOUNDATION-002 independent review and acceptance (2026-12-14)
- Tool / model: Codex, as independent reviewer; acceptance by the project owner. Claude Code recorded this entry from Codex's preserved report and the [INV-CORE handoff](handoffs/INV_CORE_PROMPT.md). It took no part in the review.
- Method (from the report): reproduced the full suites on candidate `93893a7` and added two temporary targeted tests. A migration probe covered apply, rerun, rollback and re-upgrade with existing foundation data. The implementer's mutation evidence was inspected, not rerun.
- Result: **PASS**, with no material defect. Results: 71 unit tests; 100 integration tests plus Codex's 2; lint, typecheck and build pass. Codex listed non-blocking obligations for INV-CORE: deferred operation FKs, audit and conservation evidence, and `ctx.now`/`businessDate` for expiry. As reported by the owner, both CI checks passed, D-033 was accepted and PR #2 was merged as `525bf67`.
- Artefact: [reviews/FOUNDATION_002_REVIEW_CODEX.md](reviews/FOUNDATION_002_REVIEW_CODEX.md) (unchanged). The review-only probes were not copied into the repository.

### J-019 — INV-CORE inventory engine and master data (2026-12-14)
- Tool / model: Claude Code (Claude Opus 5.5), the implementer, in worktree `../wms-inv-core` on `claude/inv-core` from `525bf67`.
- Goal: implement the shared inventory core from [handoffs/INV_CORE_PROMPT.md](handoffs/INV_CORE_PROMPT.md) without the inbound, allocation or outbound workflows, then document stable contracts for two parallel agents.
- Approach:
  1. Ran the baseline integration suite against a separate PostgreSQL in its own Compose project and port: 100 passed. The shared database was not touched.
  2. Put every rule that one row or reference can express into the database: ledger-only balances, composite warehouse FKs, deferred operation FKs, and a custody check at COMMIT. Cross-row rules (eligibility, claims, placement) run under the warehouse lock.
  3. Wrote an invariant oracle and asserted it after every mutating scenario. Tested concurrency with lock-wait barriers.
- Learned / corrected (found by the new tests, all fixed):
  - A PL/pgSQL `CASE` over `NEW.field` fails when the field does not exist on one of the trigger's tables; IF/ELSE does not.
  - TypeORM returns `[rows, count]` for `UPDATE … RETURNING`. It silently gave an audit row a null entity id, so updates are now re-read.
  - A count query bound an unused parameter, so `/lots` returned 500.
  - A review of the grants found that the runtime role could insert a balance already holding stock, bypassing the ledger. An INSERT guard closed it, and a test covers it.
  - Re-running E2E on the persisted database failed 2 tests: fixed zone names collided with the previous run's rows. Names now carry the per-run suffix; two consecutive runs pass.
- Validation (actual results in [TEST_PLAN.md](TEST_PLAN.md) §8):
  - 132 unit, 143 integration and 7 E2E tests pass;
  - 100 simulated provisioning checks pass;
  - lint, typecheck and build pass;
  - migration down/up works on the development database and in a test.
- Not done (at the time): commit (authorised later, see J-020), independent review, CI, hosted validation, worker screens (not needed by this slice), and client key persistence across reload.
- Resulting artefacts: migration `1797292800000-InventoryCore`; `modules/catalog`, `modules/inventory`; setup and inventory screens; [INV_CORE_CONTRACTS.md](INV_CORE_CONTRACTS.md); D-034 (proposed).
- Reflection: The first three defects passed typecheck and lint and appeared only against real PostgreSQL. The INSERT-guard gap was found by reviewing the grants, not by a test, so the grant tests were extended to cover it. This entry records activity, not measured productivity.

### J-020 — INV-CORE owner policies (D-035) and publication (2026-12-14)
- Tool / model: Claude Code (Claude Opus 5.5), the implementer, on `claude/inv-core`.
- Input: the owner's [publication message](handoffs/INV_CORE_PUBLICATION_PROMPT.md). It provisionally accepted D-034, settled the three readings from the contracts §11 as D-035, confirmed the frozen contracts and authorised commit, push and PR (no merge).
- Approach: kept the changes to INV-CORE's own surface:
  - an eligibility reason for blocked locations;
  - layer provenance columns and checks;
  - one adjustment-layer primitive;
  - one identification primitive.

  Workflow enforcement is left to the consuming slices and listed in the contracts §11. Where the policy is silent, the readings applied are recorded for the owner rather than decided silently.
- Learned / corrected (found by the checks, all fixed):
  - The invariant oracle still encoded the old metadata rule and flagged the new adjustment layers, so the oracle was updated with the policy.
  - The provisioning simulation found that the new trigger function kept PostgreSQL's default EXECUTE grant to PUBLIC, which the integration suite did not check. The function is now revoked, and a new assertion fails without the fix.
  - A JS `Date` cannot carry PostgreSQL's microseconds, so the identified layer copies the arrival time inside the database. A test uses a microsecond arrival time.
  - The local databases held an earlier revision of the uncommitted migration, so moving them needed a one-time placeholder in the scratch refresh script.
- Validation (actual results in [TEST_PLAN.md](TEST_PLAN.md) §8): 132 unit, 146 integration and 7 E2E tests pass; 100 simulated provisioning checks pass; lint, typecheck and build pass.
- Reflection: Independent checks (the oracle, the provisioning verifier) caught both issues that typecheck, lint and the feature tests did not. This entry records activity, not measured productivity.

### J-021 — INV-CORE CI failure investigation and edit-flow fix (2026-12-14)
- Tool / model: Claude Code (Claude Opus 5.5), on PR #3 (`claude/inv-core`).
- Observation: on `2ec4ae4`, the push-event CI run failed at E2E and the pull_request run passed. Claude Code read only public API data; the job log needs authentication.
- Approach:
  1. Tried to reproduce: an empty E2E database in CI mode with UTC and a C locale, then 12 repeated runs. All passed.
  2. Reviewed the new E2E flows for timing races. This found a real defect: editors reset on background refetch, and zone rename could overwrite a concurrent rename.
  3. Fixed it, wrote E2E tests that force the refetch deterministically, and confirmed that both tests fail against the old code (3 of 3 runs) and pass with the fix (5 of 5 runs).
- Not established: whether this race caused the CI failure. That stays open until a CI log is read.
- Correction: the secret scans recorded for the first INV-CORE commit had examined no file. A zsh loop over an unsplit file list was the cause. They were redone correctly over every change since `main`, and the pattern was first checked against a synthetic positive. Result: clean. TEST_PLAN §8 marks the earlier result invalid instead of deleting it.
- Reflection: Treating an unexplained single CI failure as a symptom rather than noise uncovered a lost-update path that the server's version check could not catch, because the client sent the newer version. This entry records activity, not measured productivity.

### J-022 — INBOUND completion takeover (2026-12-14)
- Tool: Codex, continuing Claude Code's uncommitted `claude/inbound` work at baseline `669eac3`; no new worktree, commit, push or merge.
- Preserved the existing migration, workflow modules, contracts, interfaces and tests. Initial checks passed: 136 unit, 173 integration, 9 browser tests. Claude's last extended browser scenario passed when rerun; its earlier result was not assumed.
- Found normal QC/putaway lacked frozen-source and post-start blocked-source checks. Added workflow-owned validation, source-linked discrepancy freezes, six PostgreSQL regressions and worker unexpected-intake persistence through the existing task command slot. Extended the browser flow with a lost unexpected-intake response/reload/replay.
- Final evidence and limitations are recorded in TEST_PLAN §8 and INBOUND_CONTRACTS. RESERVE-ADJUST was read for compatibility only; fixtures test its shared-contract effects without merging or mutating that branch. This was implementation completion, not independent review. No measured productivity claim.
- Publication follow-up: the owner accepted the handoff for integration and independent validation and authorized the exact candidate commit, push and PR to main. Prior successful checks are retained without rerunning them. Publication verification covers the staged diff, frozen files, migration ownership, recorded evidence and credential/generated-artifact exclusion; neither branch is authorized for merge.
### J-023 — RESERVE-ADJUST implementation (2026-12-14)
- Tool: Codex, isolated `codex/reserve-adjust` worktree from merged INV-CORE `669eac3`.
- Activity: read approved warehouse/order/adjustment rules and frozen inventory contracts; implemented manager order creation/edit, atomic full allocation, physical adjustments, loss reconciliation and replacement lineage with matching screens. Reused the command kernel and inventory primitives; no inbound/task implementation edits or new dependencies.
- Validation: 141 unit, 170 PostgreSQL integration, four targeted Chromium workflow tests and 100 managed-provisioning simulation checks passed; lint/typecheck/build passed. Actual commands, scope and corrected development failures: TEST_PLAN §8.
- Owner interaction: explicitly approved fixture-only changes to legacy inventory tests for the real order-line FK; no application policy invented. D-034/D-035 accepted by owner in milestone instruction.
- Observation: browser tests verified a committed physical confirmation with its response deliberately aborted, then reload/retry without another movement. Reconciliation tests distinguish a verified count from unresolved started-work backing. Shared contracts and subsequent-slice obligations are recorded in RESERVE_ADJUST_CONTRACTS.md.
- State: uncommitted, no push/merge; independent review and hosted validation remain separate. No productivity metrics or independent approval claimed.

### J-024 — Milestone B combined integration (2026-12-14)
- Codex merged pinned INBOUND then RESERVE-ADJUST in the existing isolated integration worktree with owner-authorized local merge commits. Resolved shared registrations, migration tests and documentation; no frozen primitive, policy or dependency changes.
- Added seven real-handler cross-slice tests, including both forced lock orderings of loss versus confirmation. Ran frozen install, migrations/rerun, lint/typecheck/build, 145 unit, 210 PostgreSQL integration and 13 browser tests, plus final seven-test focused rerun and read-only provisioning verifier. Actual evidence: TEST_PLAN §8 and MILESTONE_B_INTEGRATION.
- Final tests/docs remain uncommitted, no push or GitHub PR merge. Independent review is still required; this activity does not self-approve the implementation. No productivity metrics claimed.

- Authorization follow-up: owner authorized the final local integration commit, preservation as the Milestone B acceptance candidate and separate OUTBOUND + RECOVERY implementation. No push, main merge or independent validation waiver.

### J-025 — OUTBOUND + RECOVERY autonomous implementation (2026-12-14)
- Owner authorized final Milestone B local commit and separate operational continuation while unavailable. Codex preserved candidate `8317e23` and created `codex/outbound-recovery` in `/private/tmp/wms-outbound-recovery`; no published branch or main change.
- Read approved requirements, architecture, implementation plan, decisions and both slice handoffs. Implemented outbound/recovery via existing kernel, ledger, commitments, generic task path and persistent pending-command mechanism; no dependencies or frozen inventory changes. Added scoped snapshot/task references, append-only package contents, manager controls and worker scan/stop flows.
- Initial acceptance: 15 PostgreSQL scenarios passed; expanded combined run passed 234 tests including 24 new scenarios. Browser work found missing manager refresh and unused package-field submission on source reconciliation; corrected. Subsequent checks and final results remain in progress, not assumed. D-036 records the pre-existing unresolved abnormal-departure policy; no terminal policy invented or independent review claimed.

- Final actual validation: 150 unit, 240 PostgreSQL integration (30 new operational scenarios), 15 browser tests and 100 provisioning simulation checks passed; install, clean migrations/rerun, lint/typecheck/build and read-only verifier passed. The receiving-to-dispatch browser flow includes aborting a committed dispatch response, reload and exact replay. Expiry recovery/new receipt/replacement/repack/dispatch is proven through production commands. Existing B candidate remains 8317e23; final implementation is locally committed under owner authorization, without push or independent approval.

### J-026 — PLAN-INTEL implementation and validation (2026-12-14)
- Owner authorized final approved planning milestone implementation and local candidate commit from `1c6b421` on isolated `codex/plan-intel`. Read the repository baseline, approved BP-21–32/D-027/028, frozen INV-CORE and operational handoffs; preserved existing inventory semantics and unresolved D-036 behavior. No paid/hosted infrastructure, push or main merge.
- Implemented manager planning settings and Centre, real/synthetic covered demand, backlog-aware shortage, distinct-order workforce, exact rational cost/labor calculations, immutable synthetic history batches and deterministic read-only recommendations. Reused the kernel, role checks, snapshot transactions, frozen stock/load SQL, design components and persistent exact-request recovery; no dependency added.
- Final validation passed 157 unit, 262 PostgreSQL integration, 19 browser and 100 provisioning simulation checks, frozen install, clean eight-migration apply/no-op rerun, lint/typecheck/build, schema verifier and frozen-path/diff checks. Added a historical CANCELLING-vs-CANCELLED regression and explicit covered-date evidence. TEST_PLAN records actual failures and reruns. A screenshot of the working manager Centre was inspected; no external research or productivity metrics claimed.
- Independent review and owner acceptance remain required; no self-approval. Hosted/provider/scanner/performance evidence is not inferred from local simulation.

### J-027 — Final acceptance review, remediation and submission preparation (2026-12-14)
- Tool / model: Claude Code (Claude Opus 5.5), authorized by the owner to work through seven packages without intermediate approval.
- Goal: Review the complete candidate `2e0b7db`, mostly written by Codex, then fix material defects and prepare the demo, deployment and submission.
- Approach: Ran every suite on the untouched candidate (all 438 tests passed), read the operational slices against the requirements, then wrote temporary API and browser probes for suspected gaps. Committed the report before changing any code.
- Result: **CHANGES REQUIRED**, nine findings, three High. Eight are fixed; FA-09 is a recorded limitation. Two more defects were found later and fixed (FA-10, FA-11).
- What was learned / corrected:
  - All inventory invariants held in every High finding. The defects were an order that could never finish and screens that misreported a hold, which the invariant oracle cannot see.
  - A failing browser test was first suspected to be a timing problem in the test. It was a real race in the app: an older list response overwrote a newer one (FA-11).
  - The new overview page shared a query cache with the settings form and broke it. The existing browser test caught that regression before commit.
  - A `railway.json` was written and then deleted, because Railway's documentation says new services no longer accept it.
- Source verification: Railway and Supabase documentation for health checks, Dockerfile detection, pooler modes and TLS. Points that need a real host are marked in [DEPLOYMENT.md](DEPLOYMENT.md).
- Validation: [TEST_PLAN.md](TEST_PLAN.md) §8, including one unexplained setup failure. No hosted or CI result is claimed.
- Artefacts: [review](reviews/FINAL_ACCEPTANCE_REVIEW_CLAUDE.md), [remediation](FINAL_ACCEPTANCE_REMEDIATION.md), [matrix](P0_ACCEPTANCE_MATRIX.md), [case study](AI_CASE_STUDY.md), [handoff](FINAL_HANDOFF.md).
- Reflection: Reviewing another agent's code worked well, but the same agent then fixed the findings, so a second reviewer is still needed. This entry records activity, not measured productivity.

### J-028 — Final correctness revalidation and backend engineering review (2026-12-14)
- Codex, owner-authorized review-only task on `codex/final-review`, candidate `45daa6e`. Read the approved baseline, original Claude review/remediation and handoff; inspected the requested Buncha controller directory read-only as a preference, without copying its source.
- Independently exercised Claude's cancellation/task/hold fixes and new demo/image paths. Found a runtime/reset URL mismatch that populates a non-demo database; a 205-order boundary probe also exposed earlier Codex list truncation. Earlier Codex code is explicitly self-assessment, not independent approval. D-036 remains Open and fail-closed.
- Actual evidence: candidate 270 integration cases and 158 unit cases pass; final additional API probes 12/12 and browser suite 23/23 pass. Preserved initial reviewer fixture failures and the initial browser 20/1 failure followed by three focused passes. Image/TLS/demo rehearsal and read-only provisioning verifier pass. Isolated database 55493 and apps 3311–3313 only; no owner's demo resources, production implementation, policies, push or deployment changed.
- Measured 234 SQL query call expressions (143 on `ctx.manager`) and four registered entities; documented concrete before/after proposals, transaction-preserving persistence choices and incremental refactoring risks/coverage. No new architecture decision approved. [Verdict](reviews/FINAL_ACCEPTANCE_REVALIDATION_CODEX.md), [engineering plan](reviews/FINAL_ENGINEERING_QUALITY_CODEX.md), [execution evidence](reviews/evidence/FINAL_REVIEW_EXECUTION.md).

### J-029 — Targeted FRV remediation checkpoint (2026-12-14)
- Codex, owner-authorized production fixes only for FRV-01/02/03 on the same worktree after preserved `d31d281`. Implemented paired local demo URL/connected-identity guards and read-only keep, paginated/filtered order API and metadata, minimal overview count compatibility, and response/render synchronization with a real delayed-reply barrier. OrdersPage and Claude's worktree untouched; exact UI integration handoff written.
- Promoted useful reviewer probes to durable cancellation/held-recovery regressions; replaced the defect-expecting pagination probe with working boundary/authorization/snapshot tests. Added dedicated disposable demo-isolation fixtures and local/CI provisioning configuration. No new dependency, migration, frozen inventory or policy change.
- Actual validation: 178 unit, 334 full PostgreSQL integration and final 23 browser cases pass; delayed browser case 3/3; lint/typecheck/build, local guarded demo/walkthrough/keep and production image rehearsal pass. Recorded initial unused-import lint failure, reruns and intentional pnpm-wrapper shutdown output in TEST_PLAN. Original review failures preserved; no self-approval or hosted/CI result claimed. Removed only owned test resources; no push/merge/deploy.
- [Checkpoint, exact contract and independent review requirements](FINAL_REVIEW_REMEDIATION_HANDOFF.md). Broader engineering refactoring and FA-09 remain deferred; D-036 remains open and fail-closed.

### J-030 — Product experience redesign (2026-12-14)
- Numbering: written as J-028 on `claude/product-ux`; renumbered during release integration because J-028 and J-029 were already used on `codex/final-review`.
- Tool / model: Claude Code (Claude Opus 5.5), authorized by the owner to make routine frontend decisions and local commits without intermediate approval.
- Goal: Make the working application a coherent, professional product without weakening any safety check.
- Approach: Captured every screen on demo data first, then rebuilt shared components, the manager screens and the worker flow. Compared the API paths used before and after to check that no command was lost.
- Result: [Handoff](PRODUCT_UX_HANDOFF.md) with before/after screenshots. Only `apps/web`, browser tests and docs changed.
- What was learned / corrected:
  - Screenshots found defects that type checks and tests did not: text squeezed to one letter per line, bars that could not be compared, and audit rows with identical old and new values.
  - A scripted keyboard and phone check found that closing a drawer lost the keyboard focus, and that Orders scrolled sideways on a phone. Both are fixed and covered by browser tests.
  - One browser test failed intermittently. The trace showed a correct 409: the test cancelled an order before its refresh had finished. The old test had the same gap. "Refresh order" now shows when it is busy, and the test waits for it.
- Validation: [TEST_PLAN.md](TEST_PLAN.md) §8, including a failing integration test that was diagnosed but not changed.
- Reflection: The same agent designed, implemented and judged the screens. User feedback and an independent review are still needed.

### J-031 — Independent PRODUCT-UX release review (2026-12-14)
_Numbered J-029 on `codex/ux-review`; renumbered here because J-029 and J-030 were already taken._
- Tool / model: Codex (GPT-6); owner-authorized review-only branch `codex/ux-review`, exact Claude candidate `8d80cc0` against `45daa6e`.
- Activity: read approved contracts and handoff; compared changed browser assertions; ran isolated unit/integration/production-browser checks and temporary fault-injection probes; inspected actual screenshots. No application implementation or other worktree changed.
- Result: **FAIL**. A changed/reloaded manager retry duplicated five unidentified units into ten; persisted order release did not lock header revalidation; a cancellation completed through physical loss falsely claimed a return. An optional inventory-tab labelling issue was also confirmed.
- Validation: 179 unit, 270 integration and 27 browser tests passed; eight focused reproducers/control checks and one accessibility probe passed. Setup failures, host ENOSPC and coverage limits are recorded in [the review](reviews/PRODUCT_UX_REVIEW_CODEX.md) and TEST_PLAN. Concurrent release integration was not reviewed.
- Lesson: an identical-payload drawer retry passing does not establish recovery across changed form state, page navigation or reload. Review evidence and recommendations are local; no policy approval or measured productivity claim.

### J-032 — Release integration (2026-12-15)
- Tool / model: Claude Code (Claude Opus 5.5), authorized by the owner to work alone for several hours, with local commits and later a push and one pull request.
- Goal: Turn two parallel branches, one per agent, into one validated release candidate.
- Approach: Merged the branches, connected the redesigned order list to Codex's paging API, reviewed Codex's remediation, and corrected the findings of Codex's parallel review of the redesign.
- Result: [Handoff](RELEASE_INTEGRATION_HANDOFF.md). All local checks pass. Codex's revalidation is pending.
- What was learned / corrected:
  - Each agent found a real defect in the other's work that its author's tests had missed: Codex found duplicate goods after a lost answer, and Claude Code found a demo reset that `PGPORT` could redirect.
  - A merge without conflicts was not a correct merge. Two clashes showed up only when the tests ran.
  - The redesign's own test for lost answers passed because it repeated the identical form. It proved less than its name claimed.
  - A failing browser test looked random, but the page snapshot showed the cause: a label I had added matched two fields.
- Validation: [TEST_PLAN.md](TEST_PLAN.md) §8.
- Reflection: The agent that wrote the corrections also tested them, so an independent check is still needed.

### J-033 — Release convergence documentation and UX branch publication (2026-12-15)
- Numbering: written as J-031 on `codex/ux-review`; renumbered here because J-031 and J-032 were already taken.
- Codex, owner's updated convergence assignment. Existing UX review/evidence `277ec3f`, continuation `991df71` and verdict remain intact. The earlier standards branch `7dc4a2a` was created before this strategy update; it is preserved locally without deletion, reactivation or publication. No new development branch or PR is created.
- Adapted engineering standards, formatting recommendations, cleanup sequence, review checklist and conditional regression gates into documentation on the existing UX branch. Preserved prior raw validation logs and original handoff with exact source attribution; no formatter tooling/dependency or backend implementation was imported. Next backend milestone starts from accepted consolidated main.
- Verified current local links, unchanged UX source/report/evidence, and byte-identical copied historical evidence. Application suites were not repeated for documentation. Local integration commit `33ef0d0` contains `991df71` and `b3b0119` by Git ancestry only; behavior/all-PR incorporation is not independently accepted.
- Owner explicitly authorizes ordinary publication of `codex/ux-review`, superseding the earlier no-push handoff for that action. [Convergence handoff and exact remaining work](RELEASE_CONVERGENCE_CODEX.md). No force-push, branch deletion, main merge, deployment or PR closure authorized.

### J-034 — Submission readiness (2026-12-15)
- Tool / model: Claude Code (Claude Opus 5.5), owner-assigned, documentation only, on the release branch.
- Goal: Let an evaluator understand, run and judge the system without help, and without claims the repository cannot support.
- Approach: Read the code against every approved requirement. Rehearsed both demos in a browser. Followed the README quick start from a clean clone. Read the deployment steps as an operator would, and checked host limits in the Supabase and Railway documentation.
- Result: [README](../README.md), [requirements audit](REQUIREMENTS_AUDIT.md), [demos](DEMO.md), [case study](AI_CASE_STUDY.md), [deployment audit](DEPLOYMENT_READINESS.md), [backend plan](BACKEND_QUALITY_PLAN.md).
- What was learned / corrected:
  - The first version of the audit listed 20 requirements as fully validated. Counting the missing independent checks and open decisions reduced that to 16.
  - FR-001 had been marked "Met", but a manager cannot edit the warehouse's name or time zone.
  - The old demo text said that a wrong storage location "is refused". The screen offers it as a disabled choice with a reason. Only running the steps showed the difference.
  - The app's default of 10 database connections could exceed the host's limit while a new version replaces the old one. The guide now sets 5.
- Validation: [TEST_PLAN.md](TEST_PLAN.md) §8. The application suites were not run again, because no code changed.
- Reflection: This is the author's audit of a system it partly wrote. It does not replace Codex's recheck or the owner's acceptance.

### J-035 — Final release revalidation (2026-12-15)
- Tool / model: Claude Code (Claude Opus 5.5), new session without the earlier context, owner-assigned, review only.
- Goal: Attack the release candidate `3f55ebe` instead of trusting its handoff.
- Approach: Read the recovery code for assumptions, then wrote 17 browser and API probes that assert the required behaviour. Compared every pull request with the candidate by content.
- Result: **FAIL**. [Report](reviews/FINAL_RELEASE_REVALIDATION_CLAUDE.md), four release blockers, all in browser recovery.
- What was learned / corrected:
  - All existing suites passed. The defects were in combinations nobody had tested: a lost answer together with an ended session, another user or a second tab.
  - The rule "a 4xx answer means nothing was recorded" is true for a first attempt and false for a retry.
  - Four probes first failed because of errors in the probes. Each was checked before it was counted as a finding.
- Validation: [evidence](reviews/evidence/final-revalidation-claude/).
- Reflection: The same model family wrote and reviewed this code. A fresh context helped, but it is not a second opinion.

### J-036 — Correcting the revalidation's blockers (2026-12-15)
- Tool / model: Claude Code (Claude Opus 5.5), owner-assigned, same session as J-035.
- Goal: Fix RV-01 to RV-04 in the browser without touching business rules, and prove it.
- Approach: One rule for all saved commands: a command stays until its outcome is proven. Adjustments lost their separate mechanism and now use the shared one.
- Result: `c4f338b`, 8 new browser tests and 2 unit tests. [Checklist for Codex](CODEX_ACCEPTANCE_CHECKLIST.md).
- What was learned / corrected:
  - The first attempt needs the user check too. Otherwise the server records it under the new user while the browser saves it under the old one, and a later retry applies it again.
  - "Check status" had the same flaw as Retry: asked as another user, the server has no record, and the page would have offered Discard.
  - Older tests waited for the banner text to change, which also happens while a retry is on its way. They now wait until no command is saved.
- Validation: [TEST_PLAN.md](TEST_PLAN.md) §8. The new tests were also run on the code before the correction, where all 8 fail.
- Reflection: The same agent found and fixed these defects. Codex has to check them.

### J-037 — Visual design specification (2026-12-15)
- Tool / model: Claude Code (Claude Opus 5.5), owner-assigned, design only.
- Goal: Turn the owner's feedback, "it should feel like an advanced WMS, with the warehouse visible as a floor plan", into a plan that can be built.
- Approach: Looked at every screen in a browser, then read the data model and API before drawing anything. Built a mockup from the demo's real figures to test the layout rules.
- Result: [VISUAL_DESIGN_SPEC](VISUAL_DESIGN_SPEC.md), [mockup](design/control-tower-mockup.html).
- What was learned / corrected:
  - The floor plan needs no new data. Zones, types, limits, load, aisle and rack were already there.
  - Real figures exposed a trap: a rack with 20 of 100 units is full by weight. Colour by units would have hidden it.
  - Some requested areas do not exist as places. Dispatch happens at staging, and cold storage is only a tag.
- Validation: The mockup was opened in Chromium at 1280 and 390 px, without script errors or sideways scrolling. No application code was written.
- Reflection: Screens were judged by an AI with three demo products. A manager with a full warehouse may set other priorities.

### J-038 — Visual design specification, second part (2026-12-15)
- Tool / model: Claude Code (Claude Opus 5.5), owner-assigned, design only.
- Goal: Cover cancellations, planning, tasks and the worker screen, and turn the specification into tasks that can be built.
- Approach: Scripted the missing situations in a disposable demo (an order in picking, a cancelled order with returned and lost goods, a half-received delivery, a lost answer) and looked at each screen.
- Result: [specification](VISUAL_DESIGN_SPEC.md), [plan](VISUAL_IMPLEMENTATION_PLAN.md), [second mockup](design/workflows-mockup.html), screenshots.
- What was learned / corrected:
  - The first part said that returned and lost units need an API change. They do not: movements carry the task and the commitment. Checked on one cancelled order, 12 = 6 + 2 + 4.
  - Full-page screenshots hid a real problem. Only the visible part of the phone screen showed that the worker does not see why a scan was refused.
- Validation: Both mockups opened in Chromium without script errors or sideways scrolling. No application code was written.
- Reflection: The browser tests checked that the message exists, not that a person can see it.

### J-039 — Visual interface (2026-12-15)
- Tool / model: Claude Code (Claude Opus 5.5), owner-assigned, separate branch.
- Goal: Build the specified control tower, floor plan and visual workflows without touching the server or the safety of commands.
- Approach: Data rules first as small tested functions, then the screens. Every screen was looked at in a browser on desktop and phone before the next one.
- Result: [handoff](VISUAL_HANDOFF.md) with screenshots, limits and a review checklist.
- What was learned / corrected:
  - Looking at the screens found faults that no test reported: steps of an order printed over each other on a phone, bars reduced to stubs, a cut-off option.
  - An existing test found a real defect: after the inventory tab moved into the address, the focus was ahead of the selection.
  - The API names a refused location but not whether it was the source or the destination. The screen marks a field only when it can be sure.
- Validation: [TEST_PLAN.md](TEST_PLAN.md) §8.
- Reflection: Author and tester are the same agent. The demo has nine locations; a real warehouse may show other problems.

### J-040 — Visual quality check (2026-12-15)
- Tool / model: Claude Code (Claude Opus 5.5), owner-assigned, documents only.
- Goal: Judge the visual interface honestly, compare its figures with the data, and prepare a demonstration and the integration.
- Approach: Built a busy warehouse with 247 locations beside the small demo. A script calculated the figures with its own SQL and compared them with the screens.
- Result: [report](VISUAL_QA_REPORT.md), [walkthrough](VISUAL_DEMO.md), [integration checklist](VISUAL_INTEGRATION_CHECKLIST.md).
- What was learned / corrected:
  - The demo was too small to show the main weaknesses. With 247 locations the control tower became about nine screens long, and expired stock came after 51 places that were only nearly full.
  - The first comparison reported 52 differences, and all were faults of the script. One of them could also have hidden a real error.
  - The comparison first found nothing wrong. Repeated after the rehearsal, it found picked goods shown as waiting for putaway. The data of the first round did not contain that situation.
- Validation: [TEST_PLAN.md](TEST_PLAN.md) §8.
- Reflection: The same agent built and checked the screens. A good result here is no acceptance.

### J-041 — Corrections and final delivery (2026-12-15)
- Tool / model: Claude Code (Claude Opus 5.5), owner-assigned, branch `claude/visual-wms`.
- Goal: Correct the five selected findings of the quality check, validate the whole candidate, and hand it over.
- Approach: Data rules as small tested functions first. Then the same scripted warehouse with 247 locations as before, so that the results can be compared.
- Result: candidate `c226022`, [final delivery](FINAL_DELIVERY.md).
- What was learned / corrected:
  - The quality report said that picked goods need an API change. They do not: the stock record names the order commitment, and this never changes for one entry.
  - When that record cannot be read, the page says "not known" instead of choosing the likely answer.
  - The attention list needed no new policy. Planning already rated expired goods higher than nearly full places; the screen had ignored it.
  - The deployment guide assumed `psql`. The machine used here does not have it, so a Docker alternative was rehearsed and added.
- Validation: [TEST_PLAN.md](TEST_PLAN.md) §8. The new browser tests were run on the old screens and failed there.
- Reflection: For the third time, the same agent built and checked the work. RV-02 and the independent review stay open.

### J-041A — Release gate for the submission (2026-12-15, `5ac0199`)
- *Written on 2026-12-16 during FINAL-DELIVERY-01, from the commit, PROGRESS and the documents it changed. No entry existed at the time.*
- Tool / model: Claude Code (Claude Opus 5.5), owner-assigned, documentation and read-only checks, branch `claude/visual-wms`.
- Goal: One document saying what blocks the release, what the owner must decide, and how to submit either way.
- Result: [RELEASE_GATE](RELEASE_GATE.md): Git verified (candidate `c226022` equal locally and remotely, PRs #4 to #8 contained, no stashes), the owner's open decisions quoted exactly, deployment prerequisites, and submission procedures A (RV-02 closed in time) and B (still open).
- What was learned / corrected: CI on this commit failed in the browser tests on the same application tree. It was not noticed then; the closeout found it (J-042A).
- Validation: none needed for documentation. No approvals recorded.

### J-041B — Owner decisions of 15 December (2026-12-15, `0e21af7`)
- *Written on 2026-12-16 during FINAL-DELIVERY-01, from the commit, PROGRESS and the documents it changed. No entry existed at the time.*
- Tool / model: the owner decided; Claude Code (Claude Opus 5.5) recorded.
- Result: FR-030 (2D floor plan) approved; the visual direction approved; D-037 (Dockerfile) approved subject to hosted validation; FR-001 and D-036 accepted as submission limitations; D-038 pending; D-032 provisional.
- What was learned / corrected: the visual direction had been proposed as "D-039", a number Codex had already used for its unadopted standards proposal. It was recorded as **D-040**; older mentions were left as written. Lesson: agents on separate branches can collide on IDs, and nobody checks unless the log is shared.
- Human judgment: the owner, not an agent, chose which open questions become documented limitations rather than late code.

### J-041C — Codex's independent final visual acceptance (2026-12-15, `cfc4c4e`, merged as `55face5`)
- *Written on 2026-12-16 during FINAL-DELIVERY-01, from the commit, PROGRESS and the documents it changed. No entry existed at the time.*
- Tool / model: Codex, review only, branch `codex/ux-review`.
- Goal: Independently check the visual interface `c226022`.
- Result: **PASS WITH LIMITATIONS** for the visual implementation ([report](reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md)). VQ-01 to VQ-05 verified in the running application; build and typecheck, 36 focused unit tests, the standard demo and 23 independent browser and SQL scenario groups passed. Open: FVA-01 to FVA-03 (tile contrast below the proposed 3:1, quantity labels, large floor plans).
- Source handling: the owner authorized publishing the report and publication-safe evidence only; local paths and schema details were minimized, and four copied author inputs were excluded. The RV-02 investigation was not resumed.
- Reflection: this verdict covers the visual interface only, not release acceptance.

### J-041D — One entry point for the assessment, and D-041 (2026-12-15, `fb32260`)
- *Written on 2026-12-16 during FINAL-DELIVERY-01, from the commit, PROGRESS and the documents it changed. No entry existed at the time.*
- Tool / model: Claude Code (Claude Opus 5.5), owner-assigned, documentation and a local start, branch `claude/visual-wms`.
- Result: the README became the single assessment entry point (exact candidate, setup, credentials procedure, workflows, limitations). It links Codex's merged report instead of owner-reported wording. D-041 records the owner's **design direction**, manual reconciliation of uncertain inventory operations: not implemented. A Railway and Supabase checklist was prepared, not executed.
- Validation: `c226022` started on a new isolated demo database, and manager and worker could both sign in ([TEST_PLAN](TEST_PLAN.md) §8).

### J-041E — The owner deploys assessment staging (2026-12-15)
- *Written on 2026-12-16 during FINAL-DELIVERY-01, from the owner's report as recorded in `fc6a6a7` and from the owner's answers on 2026-12-16. No entry existed at the time.*
- Tool / model: none. The owner did this without an agent; the agents had no access to Railway or Supabase.
- What happened: the owner deployed `claude/visual-wms` at `c226022` to Railway (application) with Supabase PostgreSQL (data), using [DEPLOYMENT](DEPLOYMENT.md). Supabase provisioning succeeded. Synthetic data only.
- Deviation: the plan said deploy from `main` after RV-02 closes. The owner chose to deploy a staging environment for the assessment first; it is labelled as staging, not a release.
- Camera, first observation: the owner reports trying to scan with the phone on the hosted application and finding no camera scanning. It did not exist yet; scan fields accepted typed input only. This led to UX-01 (J-043).

### J-042 — Handling of uncertain inventory operations (2026-12-15)
- Tool / model: Claude Code (Claude Opus 5.5), owner-assigned, documentation only, branch `claude/visual-wms`.
- Goal: Assess conservative, fail-closed handling of uncertain inventory operations under D-041, then record the owner's decisions.
- Approach: Read D-024, D-036, D-038, D-041, ARCHITECTURE §4, the published RV findings and the command code of `c226022`. Codex's unpublished RV-02 evidence was deliberately not opened.
- Result: [assessment](RELEASE_SAFETY_01_ASSESSMENT.md); D-042 and D-043; NFR-009 as a proposal; the owner-reported assessment staging recorded.
- What was learned / corrected:
  - Keys are unique per user, not per warehouse. That is the structural root of RV-02, and today only the browser guards it.
  - A new error code for the cross-user refusal would have reopened RV-01: the browser treats an unknown 409 after a lost answer as proof that nothing was recorded.
  - Removing the browser's *Discard* without a server-side void leaves commands that never reached the server with no way to close. This was raised to the owner, not decided.
- Validation: none. No tests were run, and none were needed for documentation.
- Reflection: The assessing agent also wrote the code assessed. RV-02 stays open until Codex validates a correction.

### J-042A — Engineering closeout and demo-data recovery procedure (2026-12-15, `0ee9d06`)
- *Written on 2026-12-16 during FINAL-DELIVERY-01, from the commit, PROGRESS and the documents it changed. No entry existed at the time.*
- Tool / model: Claude Code (Claude Opus 5.5), owner-assigned, documentation and read-only checks, branch `claude/visual-wms`.
- Result: CI checked through the public GitHub API, green on `c226022`, `ce20062`, `0e21af7`, `fb32260` and `fc6a6a7`. Every SHA, link and anchor in the submission documents resolved. [DEMO_DATA_RECOVERY](DEMO_DATA_RECOVERY.md) prepared: recover the hosted demo data by building a replacement database, never in place. **Not executed.** An immutable assessment tag proposed, not created.
- What was learned / corrected:
  - **An unrecorded CI failure on `5ac0199`** (browser tests, same application tree as the green runs). It was recorded, not rerun.
  - Railway's metadata was not reachable by the agent, so the deployed commit could only be confirmed by the owner.
  - Stale "not deployed" statements were found across the documents and listed, not corrected. FINAL-DELIVERY-01 corrected them (J-048).

### J-043 — Camera scanning and visual refinement (2026-12-15)
- Tool / model: Claude Code (Claude Opus 5.5), owner- and Central Command-assigned exceptions to the freeze, branch `claude/visual-wms`.
- Goal: Let workers scan labels with the phone camera (UX-01), then apply the owner's "Operational Precision" visual specification (UX-02), without touching the backend.
- Approach:
  - All worker scan inputs already went through one `ScanField`, so the camera went there.
  - The scanner rules (one result, camera release, errors) are a framework-free module with unit tests.
  - Labels are proven readable by decoding them with ZXing's own readers, and a browser test feeds Chromium's fake camera a generated label video.
  - UX-02 changed central tokens first, then shared components, then three places that misused a token.
- What was learned / corrected:
  - The demo product barcodes have invalid EAN-13 check digits, so they are printed as Code 128. An EAN-13 label would have been refused by any scanner.
  - The first camera-button name contained the field label, so Playwright's `getByLabel('Scan location')` matched both the field and the button. Existing tests would have failed. The button is now "Scan with camera", described by the field label.
  - Focusing the field from a timeout raced the dialog returning focus to its button. It now happens in an effect after the dialog closed.
  - Four browser "failures" came from a reused test database that had grown past list pages. All four pass on a new database, so they were not regressions. One genuine defect was in my own new test (order dependence), and it was corrected.
  - The approved control border `#CBD5E1` reaches only 1.48:1, so form controls use the approved strong boundary `#8492A6` instead (measured 3.00–3.16:1).
- Validation: [TEST_PLAN.md](TEST_PLAN.md) FINAL-UX.
- Reflection: The same agent built and tested both changes. A fake camera is not an iPhone; physical-device acceptance belongs to the owner.

### J-044 — Spatial operations: control tower and 3D floor plan (2026-12-15)
- Tool / model: Claude Code (Claude Opus 5.5), owner-assigned UX-03, branch `claude/visual-wms-3d`.
- Goal: refine the control tower and add a 3D view of the floor plan in three reversible increments, without touching the backend.
- Approach:
  - The control tower changes came first, so they can ship without the 3D.
  - The layout is a pure function with its own tests. The business-state mapping was moved out of the 2D plan into a shared module before the renderer existed, so 2D, 3D and table cannot disagree.
  - Drei was evaluated through its install tree and rejected.
  - A large warehouse (1,393 places) was generated through the public API in an isolated database. Performance was measured in a headed browser with a GPU and in headless software rendering.
- What was learned / corrected:
  - The attached specification and reference images never arrived. The written assignment became the specification, and the gap is recorded in D-046.
  - The first camera angle drew the demo warehouse as a thin diagonal strip. The home direction and fit were tuned against screenshots of the demo and the large warehouse.
  - My first test fixture assumed that a receipt exception creates unidentified stock. It does not, so the test uses the unexpected-goods endpoint.
  - Clicking a controlled checkbox can race the URL update, so the test checks the state after the click.
  - A selected place behind a rack was hidden; its outline is now drawn through.
  - Lowering a capacity below the load and deactivating an occupied location were both refused by the server. The generator was wrong, not the server.
- Validation: [TEST_PLAN.md](TEST_PLAN.md) UX-03.
- Reflection: the same agent built and tested this. The reference images were never seen, so the visual direction needs the owner's check. Software rendering is slow on large warehouses.

### J-045 — Control tower redesigned to the owner's specification (2026-12-15, `a1fc475`, `be8fe81`, `c0e8b48`)
- Tool / model: Claude Code (Claude Opus 5.5), owner-assigned UX-03A-R1, branch `claude/visual-wms-3d`.
- Goal: Rebuild the control tower presentation to a specification the owner wrote after rejecting the UX-03A version.
- How it started: the owner sent a mockup image and asked whether the control tower was going to look like it. It was not, so the owner wrote an exact specification: KPI cards with given sizes, zone cards flat on the workspace with an icon and per-location rows, Needs attention as one surface.
- Approach: same data, ranking and links; only the presentation changed. Location rows were sorted by an existing pressure ranking; icons come from the zone's flow area or capabilities shared by all its locations.
- What was learned / corrected:
  - **Rounding defect (`a1fc475`), found during the work:** `(57 / 100) * 100` is `56.99999999999999` in JavaScript, so a location holding 57 of 100 units read "56%", and 110 of 100 read "111%". Multiplying first gives the exact value. Fixed in three places with a test.
  - The first screenshot showed the old design: the demo served a build from before the change. Looking at the screenshot, not trusting the command, caught it.
  - At 1280 px the zone type line was cut off. Screenshots showed it; the truncation was removed and the shots retaken (`c0e8b48`).
  - The owner kept the per-location capacity indicators and again ruled out any zone-level percentage.
- Validation: 330 unit tests; focused browser tests 31 of 31 on the second run, the first having the known intermittent `visual.spec.ts:149` ([TEST_PLAN](TEST_PLAN.md) UX-03A-R1). The owner looked at the screenshots and replied "approved".
- Human judgment: the owner's image and rejection set the design; the agent's first interpretation of the written assignment (J-044) was not what the owner wanted.

### J-046 — Closeout, CI and a rate limit (2026-12-15)
- Tool / model: Claude Code (Claude Opus 5.5), owner-assigned closeout, read-only.
- Goal: Confirm CI on `be8fe81` and `c0e8b48`, verify the branch heads and that `claude/visual-wms` could be fast-forwarded, give the owner the exact Git commands and a rollback point, stop the demo servers. No merge, tag, redeploy or database reset.
- What happened: the agent polled the unauthenticated GitHub API (60 requests an hour) and exhausted it. The owner checked CI in the browser and reported both runs green; once the limit reset, the API confirmed success (runs 49593231181, 49597549071, 49598460488). The demo servers were stopped.
- Owner actions afterwards (owner-reported): `claude/visual-wms` fast-forwarded to `c0e8b48`; the hosted application redeployed from it.
- Lesson: poll slowly, or ask the owner, when the only access is a rate-limited public API.

### J-047 — The owner validates the hosted application (2026-12-15)
- *Recorded from the owner's report; no agent could see the hosted application signed in.*
- Tool / model: none. The owner, on https://mywarehouse.up.railway.app running `c0e8b48`.
- What the owner did:
  - Ran the full inbound-to-outbound lifecycle.
  - Reconciled physical identified inventory to **exactly 98 units**, and milk to **exactly 26 units**.
  - Scanned labels with the phone camera successfully. This is the second camera observation; the first, before UX-01, found no camera scanning at all (J-041E). Which barcode formats, lighting conditions and failure cases were tried was not recorded, so none of them is claimed.
  - Approved the control tower and the 3D view visually.
- Why it matters: the first evidence that the system works outside the agents' machines, by a person, on a real phone. The agents' own tests ran only in Chromium with a synthetic camera.
- Still not done: independent functional acceptance; RV-02.

### J-048 — Assessment submission consolidation (2026-12-15 to 16, FINAL-DELIVERY-01)
- Tool / model: Claude Code (Claude Opus 5.5), owner-assigned, documentation and Git only, new branch `assessment/final` from `c0e8b48`. The session ran out of context once and continued from a summary.
- Goal: One branch for the evaluator, every document audited, the journal and case study complete, validation by who checked, PRs and branches audited, owner actions prepared. No code, dependency, migration, database or deployment change; nothing closed, tagged, merged or deleted.
- Approach:
  - Asked the owner four facts no agent could know: the deployed commit (`c0e8b48`), whether to publish the hosted address (yes), where testing happened (all hosted), and what the earlier camera failure was (no camera scanning existed yet).
  - Confirmed the deployed web build read-only: the hosted page loads the same content-hashed files a local build of `c0e8b48` produces.
  - Inventoried branches, worktrees, stashes and the five open PRs; checked every PR head is an ancestor of `c0e8b48` and every file it changed is present, except one screen removed on purpose by the redesign.
  - Read every Markdown document (about 75) and marked historical ones with a banner, instead of rewriting them.
- What was learned / corrected:
  - About twenty documents still said "not deployed" or named `c226022` as the final candidate.
  - The journal had no entries for six steps on 15 December (J-041A to J-041E, J-042A, added from the commits) or for anything after J-044. The owner reminded the agent that the journal must record every AI-assisted step; this entry and J-045 to J-047 close that gap.
  - The README linked to documents that did not exist yet; links and anchors were checked before committing.
  - The first full browser run on `c0e8b48` failed one camera test; a first rerun was invalid (the filter was not applied, on a used database) and is not counted. A correct rerun of the camera spec passed (the failing test 3 of 3 alone), and a second full run on a new database passed 76 of 76. Recorded as intermittent, not hidden; the cause was not investigated, as no code change was allowed.
- Validation: [TEST_PLAN](TEST_PLAN.md#final-delivery-01--assessment-submission-2026-12-15): lint, typecheck, build; 330 unit; 336 integration; browser 75 of 76, then 76 of 76.
- Result: [SUBMISSION](SUBMISSION.md), [INDEX](INDEX.md), D-047 (proposed), updated README, PROGRESS, TEST_PLAN, case study.
- Reflection: the author audited its own documents. The owner decides on publication, the tag, the default branch and the PRs.


### J-049 — Experimental dedicated replenishment (2026-12-16, `claude/replenishment`)
- Tool / model: Claude Code (Claude Opus 5.5), owner-assigned optional phase, REP-01 to REP-05 only. Codex works on automatic assignment in parallel and may also record a J-049; renumber at integration. The session ran out of context once and continued from a summary.
- Goal: dedicated pick faces, min-max and demand replenishment, worker execution and outbound dependencies, built on the frozen submission without changing it, with an isolated database, ports and demo.
- Approach:
  - Read the architecture first. Chose to reuse the task, claim, placement, ledger and kernel primitives, adding a task type and one movement type rather than a new mechanism.
  - Chose "orders wait for replenishment, and are reserved automatically on arrival" (D-053) over transferring a commitment from reserve to the pick face, which would have changed frozen commitment semantics.
  - One evaluation serves the preview and the command, so what the manager sees is what gets created.
  - Committed and validated one increment at a time.
- What was learned / corrected:
  - A commit included a lint error because `eslint … | tail` hid the exit code. Since then, exit codes are checked directly. The commit was amended before it was pushed.
  - The first concurrency test awaited tracking wrappers and released the lock barrier without a mode. It failed, and left a lock that caused a deadlock in the next test. Rewritten on the existing barrier pattern.
  - Three test assertions assumed creation order under the fixed test clock, where every row has the same timestamp. They now compare as sets, or select by a property.
  - The first queue of waiting orders served whatever fitted, so a later, smaller order could overtake an earlier one indefinitely. Changed to strict FIFO per SKU. Orders that can never fit, or are held by another SKU, are passed over so nothing blocks for good.
  - The new browser spec passed alone but failed in the full suite: it read the strategy button before the page had loaded. Fixed by waiting for the page. A second full run on the reused database then failed three older specs whose fixtures had fallen off the first page of lists. A fresh database gave 78/78. All three runs are recorded.
  - Planning initially ran only after a held reservation and after confirmations. An applied reservation also lowers a pick face's free stock, so it now plans too (`ORDER_RESERVED`).
- Validation (actual): see [TEST_PLAN](TEST_PLAN.md) §8 REPLENISHMENT.
  - 370 integration tests (336 + 34 new) and 78/78 browser tests on a fresh database.
  - Unit tests, lint, typecheck and build.
  - The fixture `pnpm demo:replenishment` on the isolated demo database, after which the assessment's own walkthrough still passed with dedicated picking enabled.
- Reflection: the same agent designed, built and tested this; D-050 to D-054 are proposals for the owner, and nothing is independently reviewed.

## 2026-12-16 — AUTO-01/02, Codex

Owner-authorized experimental extension from verified assessment/final/tag `f4fbd7d`, matching Claude's replenishment baseline. Inspected docs, schema, task commands and planning data; found no per-worker shifts/skills/zone grants or stored task priority. Added explicit manager-maintained automatic availability, deterministic queue/workload ranking and read-only executability providers using existing guards, inside the existing command transaction. Added manager controls, policy/integration/browser tests and an existing-data migration test. New fixture failures (strict location payload and password-hash constraint) were corrected; browser testing prompted replacing an async checkbox with an explicit confirmed-state toggle. Actual results are in TEST_PLAN. No subagents, independent approval, hosted changes or replenishment implementation.

### J-050 — Operational automation integration (2026-12-16, `feature/operational-automation`, INT-01)
- **Tool / model:** Claude Code (Claude Opus 5.5), owner-assigned INT-01. It integrates Claude Code's replenishment (`d1144a0`) and Codex's automatic assignment (`cbae9b2`). Codex's journal entry above has no J-number, so J-049 needs no renumbering.
- **Goal:** one branch with both features. Both histories and both agents' evidence are kept, the owner's operational directions (D-055) are met, and the submission and hosted application are untouched.
- **Approach:**
  - Two `--no-ff` merges on the frozen baseline. Eight conflicts were resolved by keeping both sides; the decisions are in [OPERATIONAL_AUTOMATION_HANDOFF](OPERATIONAL_AUTOMATION_HANDOFF.md) §2.
  - The only behavioural integration change is a one-line registration of the replenishment provider that was built for this contract.
  - Then focused acceptance tests, an `--automatic` variant of the demo fixture, and clean-install and upgrade checks on a fully isolated database.
- **What was learned / corrected:**
  - **Mutation check.** The new acceptance tests were checked against a mutation: removing the provider registration fails three of the four. Only the MANUAL-mode test, which should not depend on it, still passes.
  - **First wrong expectation, in the scripted demo walkthrough.** It expected a refill to be planned right after a reservation emptied a full pick face's free stock. The planner correctly reports NO_ROOM, because reserved units stay on the face until they are picked (D-052). The script now releases and picks first, and the refill follows.
  - **Second wrong expectation.** The script used the task status `DONE` instead of `COMPLETED`.
  - Both errors were in the verification script, not in the application.
- **Validation (actual):** see [TEST_PLAN](TEST_PLAN.md), INT-01.
- **Reflection:** the integrator is also the author of one side, and D-056 is a proposal. Codex's side was integrated as delivered, without changing its code. Independent review of the integrated branch is still needed.

## INT-02 — Codex corrections, acceptance and release preparation (2026-12-16)

Read the integrated handoff, REP/AUTO handoffs, decisions/test plan and genuine independent REVIEW-REP-01 evidence; inspected integrated source from exact 04096ea. Created isolated correction worktree/branch and fresh local database/ports, preserving original branches and hosted state. Owner's amendment explicitly authorized ordinary autonomous corrections/testing/commits/push; recorded directions only in D-057 without accepting proposed designs.

Corrected the four independently reproduced findings: shared configured capacity and FIFO progression; outstanding-source role protection plus provider/execution check; authorized deactivation of unusable policies; truthful planning feedback. Preserved failed reviewer evidence and added focused regression tests. Also reproduced and fixed a redundant Date re-sort that lost stored timestamp precision. Original-validation regressions/mutations fail where expected; final tests pass. Draft fixture/probe mistakes and the old browser wording assertion were corrected and disclosed in the acceptance record, rather than represented as product defects or hidden successful runs.

Actually executed lint/typecheck/build, 342 unit, 411 integration, 81 browser, 100 provisioning checks and the production-image TLS/smoke/walkthrough/SIGTERM rehearsal. Validated full external workflow on clean and upgraded fixtures, including manager/3D and mobile task execution. Used row fingerprints for populated schema preservation, the compiled baseline app walkthrough on upgraded schema, actual old response-schema rejection after replenishment data, and atomic down refusal. Inspected captured 3D/mobile/manager screenshots; recaptured the control tower after waiting for its data. No hosted action, physical-device test, independent approval of our corrections, deployment or unrelated correctness investigation was fabricated.

Prepared current handoff, design consequence/alternative table and owner-only release/rollback instructions; checked current official Railway/Supabase documentation for platform guidance. Full evidence: [INT02_ACCEPTANCE_CODEX](reviews/INT02_ACCEPTANCE_CODEX.md). Final publication and CI are reported after execution; optional seed branch must not delay the corrected candidate.
### J-051 — Rich demonstration data (2026-12-16, DATA-01)
- Tool / model: Claude Code (Claude Opus 5.5), owner-assigned and autonomous while the owner slept. Branch `claude/rich-demo-data` from the frozen baseline `f4fbd7d`. The session ran out of context once and continued from a summary. J-049 and J-050 are used on parallel branches.
- Goal: a rich, multi-category, clearly synthetic dataset for demonstrations, added by a new `pnpm demo:populate` that never deletes, resets, replaces or duplicates existing data. No new features or business rules.
- Approach:
  - Read the API contracts and the existing demo script, then chose to drive everything through the public API as the warehouse's own users. Every stock change therefore goes through the real commands, ledger, reservations, capacity checks and audit trail.
  - Found that a warehouse has one active synthetic history and a new upload replaces it, so the data goes into a separate warehouse, FC01, instead of DEMO (D-058, proposed).
  - Gave every command a deterministic idempotency key, so a second run replays instead of repeating.
  - Kept the plan (deliveries, 260 orders, capacities, 91-day history) pure and unit-tested.
- What was learned / corrected:
  - The first run failed 2 of about 4,900 commands. One packaged-food delivery (1,080 units) exceeded the 1,000-unit dock, so dock capacity was raised. Reporting a pick exception holds the order's other picks, so the short pick became the last pick.
  - Afterwards the HELD outcomes are counted and printed: the run confirms that only the 8 intended shortage orders are held.
  - Integer-looking coordinates such as 7.800000000000001 failed the metres format and were rounded.
  - Lint found 2 errors in the new files; both fixed.
- Validation: [TEST_PLAN](TEST_PLAN.md#data-01--rich-demonstration-data-2026-12-16): clean, repeat, interrupted-and-resumed runs; DEMO checksums unchanged; SQL ledger, capacity and reservation checks; screenshots; lint, typecheck, build, unit, integration and browser suites.
- Reflection: author validation only. Pick and stage task totals differed by one between two clean builds, because they follow the application's allocation; recorded rather than forced.

Extended-demo integration (Codex, 2026-12-16): exact owner-pinned 17b0d2e + 930bb2d merged in isolated feature/assessment-extended-demo worktree. Preserved source refs; four conflicts retained both sets of scripts/docs. Corrected package JSON tail during initial setup before validation. Added explicit non-resetting FC01 existing-database mode because source guards reject requested hosted seeding. Initial typecheck/build/lint, 22 focused integration and 11 seed unit checks passed; broader validation follows push. No hosted credentials/actions or optional extension imported.

### J-052 — Skill-aware workforce allocation (2026-12-16, WF-03)
- **Tool / model:** Claude Code (Claude Opus 5.5), owner-assigned. Branch `claude/worker-skills`. The owner first named `17b0d2e` as the baseline, then chose `d04c3c9` so the FC01 seeder could carry the data.
- **Goal:** the smallest complete extension of the automatic assignment engine: skills, permitted zones and equipment authorizations, mandatory for automatic and manual assignment and for the start of work, with reasons and seed data.
- **Approach:**
  - Read the engine, the task commands and every place an assignee is written (`assign`, `insertTask`, outbound `newTask`, `start`).
  - One pure check (`qualificationGaps`) with one task-zone query, called at those four points.
  - One additive migration on the existing membership and zone rows; versioned, audited manager commands.
  - The FC01 profiles were designed from the fixture's actual assignments, queried after a real populate, so no assigned task loses its worker.
- **Corrected during the work:**
  - Applying the zone requirement before the member authorizations raised a transient warning; members now come first.
  - The queue blamed qualifications when qualified members were merely unavailable; fixed.
  - The editor's remount key swallowed its close callback; fixed.
  - Two browser-test assumptions about shared data and server-controlled checkboxes; fixed.
- **Validation:** [TEST_PLAN](TEST_PLAN.md) WF-03.
- **Reflection:** author validation only; independent review pending. D-059's design details remain Proposed.
