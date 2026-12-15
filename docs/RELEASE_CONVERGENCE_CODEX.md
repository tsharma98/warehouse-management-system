# Codex release convergence checkpoint

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

Owner instruction: 2026-12-15. Complete the independent PRODUCT-UX review, publish the **existing** `codex/ux-review` branch, and keep any spare-capacity engineering work in documentation on that branch. No additional development branches, force-pushes or branch deletion. Claude owns the consolidated release candidate and one consolidated PR against main; no merge into main without owner approval. Do not close existing PRs until incorporation is verified.

## Exact preserved history

| Work | Exact commit | Meaning |
|---|---|---|
| Reviewed UX source | `8d80cc05962ab1ad80d026e5b2915a18fd47e05f` | Source verdict **FAIL**; no later integrated-source acceptance is inferred. |
| Independent report and evidence | `277ec3f0612387e380d3168625edee72846c37e8` | [Unchanged review report](reviews/PRODUCT_UX_REVIEW_CODEX.md) and original logs/probes/screenshots. |
| Review continuation | `991df7192327e85241076b3e4a8c79bbb4daf969` | Original clean review checkpoint before the convergence documentation update. |
| Earlier standards/tooling checkpoint | `7dc4a2af761d399ea959f6586f2b016ae1b1ad8f` | Created under the previous assignment before the strategy changed; local branch retained, not published/deleted/reactivated. Documentation/evidence are adapted/copied here; tooling is deferred. |
| Earlier backend assessment/remediation baseline | `b3b011900184375a757f6065f53fda858cd608cd` | Provenance for the engineering coverage inventory and historical 178/334/23 validation, not the reviewed UX application tree. |
| Observed local consolidated integration | `33ef0d0e98581b3cf666cede348a86c9ab84723a` | Git ancestry includes `991df71` and `b3b0119`. This verifies those commits' historical incorporation only, not the behavior of the merged tree or all open PRs. |

The integration ref may continue moving while Claude works. Its worktree was not accessed or modified. The final published UX head is reported at completion and can be checked using `git ls-remote --heads origin refs/heads/codex/ux-review`; this document does not attempt to embed its own commit hash.

## Primary review status and remaining release work

The source review is complete. Actual source-candidate validation passed **179 unit, 270 integration and 27 browser tests**, plus eight focused operational/fault-injection probes and one accessibility probe. Defect-reproducer passes confirm the observed defects; they do not establish acceptance. Original test failures, setup limitations and screenshots remain in the report/evidence.

Required pre-submission corrections from that source review:

1. **UX-01 / P1:** manager physical commands must preserve the exact pending request/key across changed form state, drawer close/reopen, navigation and reload; block changed/conflicting submissions until resolved. Five unidentified units must not become ten after a lost response.
2. **UX-02 / P2:** the order header and other mutation entry points must honor the same unresolved-command exclusion as release/recovery/cancellation. Preserve exact historical retry.
3. **UX-03 / P2:** cancellation wording must not infer a return when picked stock was recorded as lost. Verify both return and loss-completes-cancellation paths.

These are findings against the exact source above, not a claim that Claude's latest candidate still contains them. **Independent revalidation of the actual final integrated commit remains outstanding.** D-038 remains proposed; the report recommends deferring approval until its safety conditions are satisfied. UX-04's tab-label issue is optional. Order pagination/counts remain Claude's existing integration assignment.

Claude's remaining convergence responsibilities are completion/validation of the consolidated candidate, verification that intended changes from every existing open PR are incorporated, publication of the existing integration branch and preparation of one consolidated release PR. This Codex task creates no new PR and does not close/merge any PR or modify main. Owner approval is still required for the main merge.

## Documentation consolidation and publication boundary

The current update brings [backend recommendations](ENGINEERING_STANDARDS.md), [review criteria](BACKEND_REFACTOR_REVIEW_CHECKLIST.md), [prioritized regression gates](BACKEND_REGRESSION_GAPS.md) and [historical validation](ENGINEERING_STANDARDS_HANDOFF.md) onto the existing UX review branch. No formatter dependency/config/script, application refactor, migration, accepted-policy change or source-test change is included.

The original source review report and PRODUCT-UX evidence stay unchanged. Earlier standards logs, failure details and original handoff are preserved under `docs/reviews/evidence/engineering-standards/`, with their original checkpoint attribution. Backend cleanup is deferred until accepted consolidated main; the earlier local standards branch is historical preservation, not an active continuation base.

Latest-owner publication authorization supersedes the prior handoff's no-push restriction **only for publishing this existing UX review branch**. Use an ordinary non-force push and verify the exact remote head. Preserve a clean local checkpoint. A source SHA/remote-head match is publication evidence, not a test or acceptance verdict.
