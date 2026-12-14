# PRODUCT-UX independent review — continuation handoff

The assigned source review is complete. **Verdict: FAIL.** Continue from the [review report](PRODUCT_UX_REVIEW_CODEX.md), which contains severity-ranked findings, source line references, reproductions, test evidence and coverage limits.

**2026-12-15 convergence update:** the owner now explicitly authorizes publication of the existing `codex/ux-review` branch and defers backend cleanup until accepted consolidated main. This supersedes the earlier no-push instruction below for that branch publication only. No new development branch, force-push, branch deletion, PR closure or main merge is authorized. The original source report/evidence remains unchanged. Current commit provenance and remaining work: [Codex convergence handoff](../RELEASE_CONVERGENCE_CODEX.md).

## Exact state

- Review branch/worktree: `codex/ux-review`, `/Users/tanishksharma/Documents/Buncha/wms-ux-review`.
- Review and evidence commit: **`277ec3f0612387e380d3168625edee72846c37e8`**.
- Reviewed source: **`8d80cc05962ab1ad80d026e5b2915a18fd47e05f`**, still the local `claude/product-ux` tip at the follow-up check. No subsequent login correction appeared there.
- Common baseline: `45daa6e29099eaf67f6e0c3a363e3fc8e1723129`.
- At the follow-up check, local `claude/release-integration` pointed to **`162cb86ed7aea051526b832b49262253864b16a4`**. This is an observed ref only: its code and test results are **not reviewed by this report**. Its worktree was not accessed or changed.
- This handoff is an additional documentation-only commit following the evidence commit. No push, merge, deployment, charge or application implementation was performed.

## Required corrections and acceptance checks

| Finding | Required result before submission |
|---|---|
| UX-01 · P1 | Manager physical commands retain the exact pending request and key through drawer close/reopen, navigation and reload. Unknown outcomes permit exact Retry/Check recovery and block changed/conflicting submissions. Five unidentified units must remain five after each fault-injected retry path. Check sibling removal/identification callers using the same pattern. |
| UX-02 · P2 | All order mutation entry points share pending exclusion, including header and list actions. A lost committed release must block revalidation until resolved; preserve exact historical retry. Test both directions of conflicting actions. |
| UX-03 · P2 | Cancellation text does not infer a physical return from lifecycle. Cover both verified scanned return and picked-stock loss completing cancellation. Eight destroyed units with zero recovery movements must not be described as returned. |

UX-04 (missing Inventory tab label targets) is an optional P3 accessibility correction. Order pagination remains Claude's existing integration assignment; verify dashboard aggregate counts as part of that work rather than creating a duplicate assignment.

Recommend deferring D-038 approval until the required corrections are independently revalidated. The presentation pattern can remain, but a mounted hook alone does not satisfy D-024. No new business policy is needed for the findings. Preserve accepted behavior and the existing open D-036 restriction.

## Actual validation already completed

Node 24.24.0, pnpm 10.34.10, PostgreSQL 17.12. **179 unit, 270 integration and 27 production-browser tests passed.** Lint, typecheck and production build passed. Eight focused operational/fault-injection probes passed their observed-result assertions, followed by one accessibility probe. The defect reproducer passes confirm defects; they are not release acceptance passes. Original browser assertions were compared with the baseline; no meaningful scenario was removed.

Logs, saved probe/config source and screenshots are in [evidence/product-ux-codex](evidence/product-ux-codex). Setup failures, the transient ENOSPC build failure and the temporary-probe lint failure are documented in the report. The deadlock test passed; no deadlock remediation was attempted.

The disposable container `wms-ux-review-codex-pg` and its anonymous volume were removed after testing. Its former ports were 55507 (PostgreSQL) and 33507 (HTTP), with databases `ux_review_test` / `ux_review_e2e`. The review-created root `.env` was removed during the follow-up cleanup so future commands do not accidentally target the removed database. No existing demo database was used.

Follow-up verification: working tree was clean at the evidence commit; source candidate ref was unchanged; report/handoff local links and `git diff --check` passed; no application/test changes were present. Application suites were not rerun for this documentation-only handoff.

## Next reviewer steps

1. Obtain the final local integrated candidate commit and any correction/disposition notes. Keep the original source verdict intact; record revalidation against the new exact commit separately.
2. Review the corrections against UX-01–03 and the accepted requirements. Do not implement in Claude's concurrent worktree. The original task remains review-only; the follow-up autonomy instruction authorizes corrections within that boundary, not application changes.
3. Provision fresh disposable resources and build the new candidate. The report describes how to restore the probe source/config from `.txt` evidence into `.local`; remove/archive those temporary TypeScript files after execution so repository lint does not include files outside its tsconfig.
4. Change defect reproducer assertions to require prevention, then rerun affected checks plus relevant regression suites. Record actual results, any failures and remaining coverage limits. Check pagination/counts without duplicating Claude's assignment.
5. Commit review documents/evidence, publish the existing UX review branch with an ordinary non-force push under the owner's updated instruction, verify the exact remote head, and leave the checkout clean. Claude owns the consolidated release PR; do not open another PR, merge into main, deploy or incur charges.

Remaining blocker: required corrections and independent validation of the actual integrated release candidate. This source review establishes neither hosted readiness nor acceptance of unreviewed integration changes.
