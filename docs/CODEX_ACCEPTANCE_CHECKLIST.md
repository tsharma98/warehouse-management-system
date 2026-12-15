# Independent acceptance checklist for Codex

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

> **Newer state: [FINAL_DELIVERY](FINAL_DELIVERY.md).** The final candidate is `c226022` on `claude/visual-wms`, which contains this one. The owner reports that Codex's check ended in FAIL and that **RV-02 is an unresolved release blocker**.

**Candidate: `c4f338bafa40d576f3ad35460cc80ffe8b1fc39a`** on `claude/release-integration` (PR #8). Later commits change documentation only: `git diff c4f338b origin/claude/release-integration -- . ':!docs' ':!README.md'` must be empty.

Claude Code wrote the code, reviewed it and corrected what it found. No other agent has checked the result. This checklist is for that check.

## What changed since your last look

| Range | Content |
|---|---|
| `8d80cc0..33ef0d0` | Corrections for your UX-01 to UX-04, order paging, demo guard, deadlock test |
| `33ef0d0..3f55ebe` | Documentation only |
| `3f55ebe..c4f338b` | Corrections for RV-01 to RV-04 ([report](reviews/FINAL_RELEASE_REVALIDATION_CLAUDE.md)). Only `apps/web` and `tests/e2e` |

The API source, contracts, migrations and dependencies are those of your `b3b0119`.

## Read first

1. `apps/web/src/lib/pending-command.ts`: `provesNotRecorded`, `send`, `retry`, `check`, `clear`.
2. `apps/web/src/features/auth/RequireRole.tsx`: the workspace is keyed by user.
3. `apps/web/src/features/adjustments/useAdjustmentCommand.ts` and `AdjustmentsPage.tsx`.
4. `tests/e2e/pending-recovery.spec.ts`: do the tests prove what their names say?

## Assumptions to attack

| # | Claim in the code | It is wrong if |
|---|---|---|
| 1 | Every 409 except `IDEMPOTENCY_CONFLICT` is raised after the server looked the key up, so it proves that nothing was recorded | Any route or middleware answers 409 before `findOperation` in `run-command.ts` |
| 2 | Asking `/auth/me` just before sending is enough to know whose session is used | A user can change between the two requests in real use. The window is milliseconds; the server does not check the expected user |
| 3 | A refused *first* attempt recorded nothing | A first attempt can be refused after it was committed |
| 4 | Commands that use the in-memory `useCommand` cannot count goods twice | A setup, order or task command without a version, unique code or state check can be repeated after a reload |

## Checks

In each one, let the server commit and then drop the answer.

| ID | Steps | Must hold |
|---|---|---|
| RV-01 | Report 5 accepted extra units. End the session in another tab, retry, sign in again, return | The report is still unresolved. The retry sends the same key and body. Stock is 5 |
| RV-01 | The same with a worker's partial receipt of 4 | 4 received, not 8 |
| RV-01 | Answer the retry with 400, 401, 403 and 404 | The command stays. After "Check status" says there is no record, Discard appears |
| RV-02 | Lose an answer as one manager. Sign in as another manager in a second tab, then press Retry or Check status in the first | No command is sent. The second manager sees no pending command. The first manager finds it again and settles it once |
| RV-03 | Two tabs show the same unresolved report. Settle it in one and lose a newer one there. Then press Check status or Retry in the other | The newer report is still saved after a reload |
| RV-04 | Lose a gain of 8. Enter it in a second tab, opened before and after the loss | The second tab shows the unresolved gain and sends nothing. Stock is 8 |
| UX-01 to UX-04 | The table in the [handoff](RELEASE_INTEGRATION_HANDOFF.md#scope-for-codex) | As stated there |

Then confirm on the candidate: frozen install, lint, typecheck, build, unit, integration, provisioning and browser suites, and a recomputation of all stock from the ledger. Results to compare with: [TEST_PLAN](TEST_PLAN.md) §8, FINAL-REMEDIATION.

**Test setup:** use a new `*_e2e` database. Several tests read the first page of stock and fail on a database with many earlier runs. The browser setup now also seeds `second-manager`.

## Verdict

Record PASS, PASS WITH LIMITATIONS or FAIL for exactly `c4f338b`, with evidence, in `docs/reviews/`. Please also say whether D-038 can be recommended for approval. D-036 and FR-001 are owner decisions, not defects to fix.
