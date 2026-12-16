# Documentation index

Every Markdown document in the repository, audited on 15 December 2026 for the assessment submission (FINAL-DELIVERY-01). Start with the [README](../README.md), then [SUBMISSION](SUBMISSION.md).

**Status words.**
- **Current:** describes the submitted state (`c0e8b48`).
- **Living:** kept up to date as work happens: an append-only log or a register.
- **Historical:** true for the commit or day it names. Kept unchanged as a record; later documents supersede it for the current state, and a note at its top says so.
- **Plan:** future work, not started.

For any claim, the evidence words mean:
- **Proposed:** written down, not built.
- **Implemented:** built by an agent.
- **Tested:** the author's automated tests pass.
- **Independently reviewed:** another agent checked it.
- **Owner-verified:** the owner used it.
- **Deferred:** decided not to do now.

## Read first

| Document | What it is | Status |
|---|---|---|
| [README](../README.md) | Evaluator entry point: product, hosted address, local setup, validation, limitations | Current |
| [SUBMISSION](SUBMISSION.md) | Exact commits, validation by who checked, branches, PRs, tag proposal, owner actions, checklist | Current |
| [AI_CASE_STUDY](AI_CASE_STUDY.md) | How three AI tools and the owner built this, and what went wrong | Current |
| [AI_JOURNAL](AI_JOURNAL.md) | Chronological record of every AI-assisted step, J-001 onwards | Living |
| [DEMO](DEMO.md) | Scripted walkthrough of all workflows | Current; 3D and camera steps added for `c0e8b48` |

## Product definition

| Document | What it is | Status |
|---|---|---|
| [PROJECT_BRIEF](PROJECT_BRIEF.md) | Why, scope, roles of the people and agents | Current |
| [DOMAIN](DOMAIN.md) | Warehouse knowledge learned for this project | Current |
| [REQUIREMENTS](REQUIREMENTS.md) | Functional and non-functional requirements, acceptance tests AT-01 to AT-24 | Current (FR-024 and FR-030 notes updated) |
| [REQUIREMENTS_AUDIT](REQUIREMENTS_AUDIT.md) | Each requirement against code and tests | Current; author's audit, not independent |
| [ARCHITECTURE](ARCHITECTURE.md) | Modules, transactions, concurrency, idempotency, deployment shape | Current |
| [DECISIONS](DECISIONS.md) | D-001 to D-047, each with its status | Living |
| [TEST_PLAN](TEST_PLAN.md) | Test strategy and every recorded test result, per code version | Living |
| [P0_ACCEPTANCE_MATRIX](P0_ACCEPTANCE_MATRIX.md) | AT-01 to AT-24 mapped to tests | Historical (`c226022`; application unchanged in those paths) |
| [IMPLEMENTATION_PLAN](IMPLEMENTATION_PLAN.md) | Critical path of the build slices | Historical |
| [PROGRESS](PROGRESS.md) | State and next steps | Living |
| [RICH_DEMO_DATA_HANDOFF](RICH_DEMO_DATA_HANDOFF.md) | DATA-01: `pnpm demo:populate`, the rich synthetic warehouse FC01, walkthrough and validation | Current (`claude/rich-demo-data`) |
| [WORKER_SKILLS_HANDOFF](WORKER_SKILLS_HANDOFF.md) | WF-03: worker skills, permitted zones, equipment authorizations; `pnpm demo:workforce`; migration and integration | Current (`claude/worker-skills`) |

## Hosting

| Document | What it is | Status |
|---|---|---|
| [DEPLOYMENT](DEPLOYMENT.md) | How to deploy on Railway (app) and Supabase (PostgreSQL) | Current procedure; the owner has since deployed with it |
| [DEPLOYMENT_READINESS](DEPLOYMENT_READINESS.md) | Pre-deployment audit | Historical (before the owner's deployment) |
| [DEMO_DATA_RECOVERY](DEMO_DATA_RECOVERY.md) | Prepared procedure for resetting hosted demo data | Plan; never executed |

## Release, review and acceptance (historical unless noted)

| Document | What it is | Status |
|---|---|---|
| [RELEASE_GATE](RELEASE_GATE.md) | Open blockers and owner decisions on 15 December | Current for open findings; superseded for commits by SUBMISSION |
| [RELEASE_SAFETY_01_ASSESSMENT](RELEASE_SAFETY_01_ASSESSMENT.md) | Design assessment of uncertain operations (the class of RV-02) | Proposed; not implemented |
| [FINAL_DELIVERY](FINAL_DELIVERY.md) | Author's delivery report for `c226022` | Historical |
| [OPERATIONAL_AUTOMATION_HANDOFF](OPERATIONAL_AUTOMATION_HANDOFF.md), [REPLENISHMENT_HANDOFF](REPLENISHMENT_HANDOFF.md), [AUTO_ASSIGNMENT_HANDOFF](AUTO_ASSIGNMENT_HANDOFF.md) | Experimental extensions after the submission: INT-01 integration, REP-01 to REP-05 (Claude Code), AUTO-01/02 (Codex) | Not part of the submission; decisions proposed |
| [FINAL_HANDOFF](FINAL_HANDOFF.md) | `claude/final-acceptance` handoff | Historical |
| [FINAL_ACCEPTANCE_REMEDIATION](FINAL_ACCEPTANCE_REMEDIATION.md) | Fixes after the author's review of `2e0b7db` | Historical |
| [FINAL_REVIEW_REMEDIATION_HANDOFF](FINAL_REVIEW_REMEDIATION_HANDOFF.md) | FRV-01 to FRV-03 fixes (Codex) | Historical; independently reviewed |
| [RELEASE_INTEGRATION_HANDOFF](RELEASE_INTEGRATION_HANDOFF.md) | Release branch `claude/release-integration` (PR #8) | Historical |
| [RELEASE_CONVERGENCE_CODEX](RELEASE_CONVERGENCE_CODEX.md) | Codex's convergence checkpoint | Historical |
| [CODEX_ACCEPTANCE_CHECKLIST](CODEX_ACCEPTANCE_CHECKLIST.md) | Checklist for Codex's check of `c4f338b` | Historical; that check ended in FAIL (RV-02) |
| [PRODUCT_UX_HANDOFF](PRODUCT_UX_HANDOFF.md) | Redesign `8d80cc0` | Historical |
| [ARCHITECTURE_REVIEW_DISPOSITION](ARCHITECTURE_REVIEW_DISPOSITION.md), [FOUNDATION_001_REVIEW_DISPOSITION](FOUNDATION_001_REVIEW_DISPOSITION.md) | Responses to architecture and foundation reviews | Historical |
| [MILESTONE_02_HANDOFF](MILESTONE_02_HANDOFF.md), [MILESTONE_03_HANDOFF](MILESTONE_03_HANDOFF.md), [MILESTONE_04_HANDOFF](MILESTONE_04_HANDOFF.md) | Requirements, architecture and implementation-start handoffs | Historical |
| [MILESTONE_B_INTEGRATION](MILESTONE_B_INTEGRATION.md), [OUTBOUND_RECOVERY_HANDOFF](OUTBOUND_RECOVERY_HANDOFF.md), [PLAN_INTEL_HANDOFF](PLAN_INTEL_HANDOFF.md) | Codex implementation handoffs | Historical |
| [INV_CORE_CONTRACTS](INV_CORE_CONTRACTS.md), [INBOUND_CONTRACTS](INBOUND_CONTRACTS.md), [RESERVE_ADJUST_CONTRACTS](RESERVE_ADJUST_CONTRACTS.md) | Module contracts at hand-over | Historical; code is authoritative |

## Visual interface

| Document | What it is | Status |
|---|---|---|
| [VISUAL_DESIGN_SPEC](VISUAL_DESIGN_SPEC.md) | Visual specification and mockups | Historical; implemented, later extended by UX-01 to UX-03 |
| [VISUAL_IMPLEMENTATION_PLAN](VISUAL_IMPLEMENTATION_PLAN.md) | Build plan for the specification | Historical |
| [VISUAL_QA_REPORT](VISUAL_QA_REPORT.md) | Author's visual check of `83e495c`, corrections in `c226022` | Historical |
| [VISUAL_HANDOFF](VISUAL_HANDOFF.md), [VISUAL_INTEGRATION_CHECKLIST](VISUAL_INTEGRATION_CHECKLIST.md) | Handoff and integration steps for `c226022` | Historical |
| [VISUAL_DEMO](VISUAL_DEMO.md) | 12-minute visual walkthrough | Historical for `c226022`; still valid for the screens it shows |

## Engineering quality (future work)

| Document | What it is | Status |
|---|---|---|
| [BACKEND_QUALITY_PLAN](BACKEND_QUALITY_PLAN.md) | Small refactoring PRs after acceptance | Plan; not started |
| [ENGINEERING_STANDARDS](ENGINEERING_STANDARDS.md), [ENGINEERING_STANDARDS_HANDOFF](ENGINEERING_STANDARDS_HANDOFF.md) | Codex's proposed conventions | Proposed |
| [BACKEND_REFACTOR_REVIEW_CHECKLIST](BACKEND_REFACTOR_REVIEW_CHECKLIST.md), [BACKEND_REGRESSION_GAPS](BACKEND_REGRESSION_GAPS.md) | Review checklist and coverage gaps for refactoring | Plan |

## Independent and author reviews (`docs/reviews/`, never edited after writing)

| Document | Reviewer, subject | Verdict |
|---|---|---|
| [M04_ARCHITECTURE_REVIEW_CLAUDE](reviews/M04_ARCHITECTURE_REVIEW_CLAUDE.md), [M04_ARCHITECTURE_REVIEW_CODEX](reviews/M04_ARCHITECTURE_REVIEW_CODEX.md) | Both, architecture | READY WITH REQUIRED FIXES |
| [FOUNDATION_001_REVIEW_CODEX](reviews/FOUNDATION_001_REVIEW_CODEX.md) (+ [evidence](reviews/FOUNDATION_001_REVIEW_CODEX_EVIDENCE.md)) | Codex, foundation | FAIL; corrected in FIX-001 ([disposition](FOUNDATION_001_REVIEW_DISPOSITION.md)) |
| [FOUNDATION_002_REVIEW_CODEX](reviews/FOUNDATION_002_REVIEW_CODEX.md) | Codex, command kernel | PASS |
| [FINAL_ACCEPTANCE_REVIEW_CLAUDE](reviews/FINAL_ACCEPTANCE_REVIEW_CLAUDE.md) | Claude Code, `2e0b7db` | Fixes required |
| [FINAL_ACCEPTANCE_REVALIDATION_CODEX](reviews/FINAL_ACCEPTANCE_REVALIDATION_CODEX.md) (+ [execution evidence](reviews/evidence/FINAL_REVIEW_EXECUTION.md)) | Codex, `45daa6e` | FAIL (FRV-01 to FRV-03) |
| [RELEASE_INTEGRATION_REVIEW_CLAUDE](reviews/RELEASE_INTEGRATION_REVIEW_CLAUDE.md) | Claude Code, Codex's FRV fixes | PASS, one Low defect fixed |
| [PRODUCT_UX_REVIEW_CODEX](reviews/PRODUCT_UX_REVIEW_CODEX.md) (+ [handoff](reviews/PRODUCT_UX_REVIEW_CODEX_HANDOFF.md)) | Codex, redesign `8d80cc0` | FAIL (findings UX-01 to UX-04, not the later work packages of the same names) |
| [FINAL_RELEASE_REVALIDATION_CLAUDE](reviews/FINAL_RELEASE_REVALIDATION_CLAUDE.md) | Claude Code (fresh context), `3f55ebe` | FAIL (RV-01 to RV-04) |
| [FINAL_ENGINEERING_QUALITY_CODEX](reviews/FINAL_ENGINEERING_QUALITY_CODEX.md) (+ [standards handoff](reviews/evidence/engineering-standards/HANDOFF_AT_7dc4a2a.md)) | Codex, backend maintainability | Advisory (EQ-01 to EQ-05) |
| [FINAL_VISUAL_ACCEPTANCE_CODEX](reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md) (+ [evidence](reviews/evidence/final-visual-codex/README.md)) | Codex, visual interface `c226022` | PASS WITH LIMITATIONS |

The owner reports that Codex's functional check of the release candidate ended in FAIL with **RV-02**. Codex's detailed RV-02 evidence is kept privately and is not published.

## Agent instructions and task prompts

| Document | What it is |
|---|---|
| [AGENTS](../AGENTS.md), [CLAUDE](../CLAUDE.md) | Shared rules for every agent; Claude Code's role |
| [handoffs/](handoffs/) | The task prompts given to the agents for DOC-004, FOUNDATION-001/002, FIX-001, INV-CORE and its publication. Historical |

## A note on identifiers

- **Review findings UX-01 to UX-04** (Codex, PRODUCT-UX review) are unrelated to the later **work packages** UX-01 (camera scanning), UX-02 (Operational Precision styling) and UX-03 (3D floor plan and control tower). The packages were named later without checking for the clash.
- **D-039** is Codex's engineering standards proposal, recorded only on `codex/engineering-standards`. The visual direction was first proposed under the same number and recorded as D-040; see [DECISIONS](DECISIONS.md). There is no D-039 on this branch.
