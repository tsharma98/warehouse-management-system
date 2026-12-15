# RELEASE-SAFETY-01: handling uncertain inventory operations

> **Status at submission (2026-12-16):** still an assessment; nothing here is implemented. RV-02 remains unresolved ([SUBMISSION](SUBMISSION.md)).

Claude Code, 2026-12-15. **A design assessment, not an implementation and not a validation.** No application code, migration, database or deployment was changed. **RV-02 remains an open release blocker.** Nothing here resolves it, and nothing here may be read as resolving it.

**Basis:** application candidate `c226022` on `claude/visual-wms`, read in the source only. [D-041](DECISIONS.md) (manual reconciliation as the owner's design direction), D-024, D-036, D-038, ARCHITECTURE §4 and the published RV findings in the [final revalidation](reviews/FINAL_RELEASE_REVALIDATION_CLAUDE.md).

**Not used:** Codex's unpublished RV-02 evidence in the `wms-ux-review` worktree. It was not opened, and the RV-02 investigation was not resumed. This assessment therefore addresses the class of fault and not Codex's specific failing scenario. Independent validation remains required.

## 1. Owner decisions (2026-12-15)

| Item | Decision | Recorded |
|---|---|---|
| C1: a key is applied at most once per warehouse | **Accepted in principle. Implementation deferred** | [D-042](DECISIONS.md) |
| C2: an audited server-side "void" of an uncertain request | **Deferred.** Needs business requirements and design validation | Here and in [NFR-009](REQUIREMENTS.md) |
| C3: no browser-only Discard of an uncertain command | **Approved as a product direction.** Not implemented | [D-043](DECISIONS.md) |
| The requirement | Recorded as **proposed**: [NFR-009](REQUIREMENTS.md) | REQUIREMENTS §2 |

## 2. What holds today (`c226022`)

- **Server:** each command is one transaction under the warehouse row lock. A key is looked up for its own user before any business check. The same request replays its stored result, and a different request with the same key is refused (`IDEMPOTENCY_CONFLICT`). `GET operations/:key` returns the caller's own stored outcome. Ledger, audit and operations are append-only.
- **Browser:** commands that may change goods save their key and exact request before sending. After a lost answer, the browser offers only *Retry same request* and *Check status*, and blocks conflicting actions across reloads and tabs. It sends or looks up a saved command only while its author is signed in (the RV-01 to RV-04 corrections, author-validated only).

## 3. Gaps against D-041

| Gap | Where | Effect |
|---|---|---|
| **G1.** Keys are unique per user, not per warehouse | `run-command.ts`, the key lookup; constraint `operations_key_uq (warehouse_id, actor_user_id, idempotency_key)` | A saved command sent under another user's session is executed as a new command. Only the browser's "same user?" check stops this. This is the structural root of RV-02 |
| **G2.** *Discard* is a browser-only guess that the command failed | `pending-banner.tsx`, shown when the status check finds no record | The server states that "no record" is not proof. The original request may still be applied later, for example after waiting up to 5 s for the warehouse lock. If the work was entered again in the meantime, it is recorded twice. The decision to discard is not audited |
| **G3.** The uncertainty exists only in the browser | `localStorage` | Clearing storage, another device or another browser loses it without a trace. The server never saw the request, so it holds nothing to show a manager |

## 4. Proposed containment

### C1: one application per key per warehouse (server). Accepted in principle, deferred
When the user's own lookup finds nothing but the key exists in the same warehouse under another user, refuse with the existing `IDEMPOTENCY_CONFLICT` and execute nothing.
- Every command already holds the warehouse lock at that point, so the check is serialized and race-free.
- **The existing code must be reused.** The browser's `provesNotRecorded` treats every other 409 after a lost answer as proof that nothing was recorded, and would then clear the saved command. A new error code would reopen the RV-01 class of fault.
- Correct without a migration. An additive index on `(warehouse_id, idempotency_key)` would keep the lookup cheap as operations grow. It is not proposed now.
- It prevents double application. It does not prevent a command, never received the first time, being recorded once under the wrong user.

### C2: audited "void" of an uncertain request. Deferred
A command sent with the uncertain request's own key and a mandatory reason. If the original was already recorded, the void is refused and the status check shows it. Otherwise the void is recorded with actor, time and reason, and any later arrival of the original is refused with no effect. The original and the void cannot both commit. The physical truth is then reconciled by a manager with the existing commands (count, `adjustment.gain`/`adjustment.loss`, `adjustment.reconcile`, `exception.resolve`, `outbound.reconcile-task`).

**Open before design:** who may void (the author only, or a manager on the author's behalf, which needs keys readable across users); whether a worker's void needs a manager; how a voided key is shown; whether the warehouse needs a manager view of unsettled requests (G3).

### C3: three outcomes, no browser-only Discard (browser). Approved direction, not implemented
- **Confirmed:** the server stored the operation, including a replay of it.
- **Rejected:** a first attempt was refused, or a retry was refused after the key lookup. Nothing was recorded.
- **Uncertain:** everything else. It persists, blocks conflicting actions and offers *Retry* (author only) and *Check status*. A "no record" status answer stays **Uncertain**.

**Dependency:** without C2, removing Discard leaves no way to close an uncertain command whose request never reached the server. It would stay pending in that browser until storage is cleared. The two must be designed together, or a manager-authorized interim path must be defined. **This is an owner decision before C3 can be implemented.**

## 5. Affected workflows

| Changed by C1–C3 | Unchanged |
|---|---|
| Commands on the saved-command path (`usePendingCommand`): worker tasks (start, confirm, report exception); inbound custody (unexpected goods, removal, identification); fulfilment, recovery and actual departure; stock adjustments; planning settings | Version-protected or uniquely coded changes on the in-memory path: zones, locations, SKUs, order and inbound-order editing |

The normal successful flow is unchanged: one request, one stored operation, one answer. C1 would add one database lookup per new command.

## 6. Expected operator experience (C1 + C3, and C2 once designed)

1. A worker confirms 40 units and the connection drops. An amber notice says "Not confirmed: Confirm receipt of 40 units. It may or may not have been recorded."
2. *Check status* shows Confirmed with its time, or "No record yet. This does not prove it failed."
3. If the work was done, *Retry* records it at most once. If it was not done, or nobody is sure, the command stays Uncertain and goes to manual reconciliation (C2, once designed). A manager verifies the location and corrects stock through an existing, audited command.
4. If someone else is signed in, nothing is sent, as today.

## 7. Feasibility

Narrow and feasible. C1 is a small kernel change with integration tests (sequential and parallel). C3 changes the banner and its states. C2 adds one command, route and contract, plus browser handling of a voided key. Validation belongs on a local Docker PostgreSQL with synthetic data, never on the hosted assessment database. The existing suites (253 unit, 336 integration, 65 browser) must stay green, and Codex must review the result independently.

## 8. Functional acceptance criteria, for the implementation when approved

1. A normal command is Confirmed. Stock, ledger and audit are as before, and the existing suites pass.
2. A refused first attempt is Rejected. Nothing is recorded, and the form stays usable.
3. After a lost answer, the command stays Uncertain across reloads and tabs. Conflicting actions stay blocked, and nothing is retried automatically.
4. An author's retry records at most one operation.
5. (C1) The same key from another user in the same warehouse is refused, with no change to operations, ledger, audit or stock. Sent in parallel by two users, it applies exactly once.
6. (C3) A "no record" status answer never clears the command and never offers a browser-only discard.
7. (C2, once specified) A void of an unrecorded command is audited, and a later original is refused with no effect. A void of a recorded command is refused. When the original and a void race, exactly one commits. A void needs sign-in, membership, a same-origin request and a reason.
8. Version-protected master-data commands are unchanged.

## 9. Limitations of this assessment

- **RV-02 is not resolved.** C1 removes the structural cause of double application across users, but it is neither implemented nor validated, and Codex's failing scenario was not examined.
- Wrong attribution remains possible under C1 if the browser's user check fails and the first attempt never reached the server.
- Uncertainty held only in one browser can still be lost (G3). A server-visible queue needs a new requirement.
- A void would settle the request, not the physical truth. That still needs a person's verification, as D-041 intends.
- D-036 (incomplete or unidentified departure) and RV-05 are outside this assessment.
- The author of this assessment also wrote the code it assesses. It needs independent review.
