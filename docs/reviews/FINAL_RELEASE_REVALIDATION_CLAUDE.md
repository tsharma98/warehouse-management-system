# Final release revalidation

2026-12-15 · Reviewer: Claude Code (Claude Opus 5.5), new session without the earlier sessions' context

**Verdict: FAIL.** The server, the ledger and the original UX corrections hold. But a lost answer followed by a retry can still record the same goods twice (RV-01, RV-02). That is the harm of UX-01, reached another way. The fix is small and only in the web app.

**Not independent acceptance.** Claude Code also wrote the integration, the redesign, the UX corrections and parts of the backend. This is a fresh-context review of Claude's own earlier work. Codex still has to accept it.

| | |
|---|---|
| Reviewed application | `3f55ebe03da4580f241bf8f3851996b5bbc64a57`, branch `claude/release-integration`. It matched the remote branch and the head of PR #8, and the working tree was clean |
| Application code | Identical to `33ef0d0`; later commits change only `docs/` and `README.md` |
| CI | [Run 49369600867](https://github.com/tsharma98/warehouse-management-system/actions/runs/49369600867): success on exactly this commit, every step |
| Code changed by this review | None. This file, its [evidence](evidence/final-revalidation-claude/) and status entries only |

## Findings

| ID | Severity | Finding | Blocks release |
|---|---|---|---|
| RV-01 | P1 | A retry refused because the session ended deletes the saved command. The goods can then be recorded twice | **Yes** |
| RV-02 | P1 | After a lost answer, Retry can apply the saved command again as a different manager | **Yes** |
| RV-03 | P2 | With two tabs, settling an old command deletes a newer unresolved one | **Yes** |
| RV-04 | P2 | A lost stock adjustment is remembered in one tab only. A second tab accepts it again, and the extra stock can be reserved | **Yes** |
| RV-05 | P3 | While a departure is unresolved (D-036), a manager can still record a loss on those goods | No; part of the D-036 decision |
| RV-06 | P3 | Changing the warehouse name or time zone with `db:seed` has undocumented side effects (FR-001) | No; owner decision |
| RV-07 | P3 | Some documents claim more than the code does | No |
| RI-02 | Low | Known: a NUL character in a list search returns 500 | No |

### RV-01: a refused retry deletes the saved command
`apps/web/src/lib/pending-command.ts`, the `catch` in `send`; `isOutcomeUnknown`.

- **Cause:** every 4xx answer counts as "definitely rejected" and clears the saved request and key. That is true for a first attempt. It is not true for a retry: the server checks session, membership and origin *before* it looks up the key, so a 401 or 403 says nothing about the first attempt.
- **Reproduced:** report 5 known units on a delivery, lose the answer, end the session from another tab, press **Retry same request** (401), sign in, return. The warning is gone and the button is enabled. Entering the goods again gives **10 recorded units for 5 real ones**, in two exceptions.
- **Same cause in worker tasks:** a partial receipt of 4 was recorded as **8**. These goods can go on to become available stock.
- **Triggers:** an expired session (12 hours by default), sign-out in another tab, a password reset, or re-running `db:seed`.
- **Age:** the rule came with receiving (`b19e525`). The UX-01 correction extended it to manager commands. No test combined a lost answer with an ended session. The adjustment screen keeps its record on a 401 and passes the same probe.
- **Correction:** once an outcome is unknown, only a success, a status lookup or a refusal made *after* the key lookup may settle it.

### RV-02: Retry can act as another manager
`usePendingCommand` reads the saved command once and keeps it in the component. Keys are unique per user (D-024), so the server sees the same key from another user as a new command.

- **Reproduced:** manager A loses an answer. In another tab A signs out and manager B signs in. The first tab still offers Retry, which returns 201 twice: **10 units for 5**, the second five recorded under B.
- **Likelihood:** low. It needs a shared browser and two managers. The effect is wrong stock and a wrong name in the audit trail.
- **Correction:** send a saved command only while its author is signed in, and drop it from the screen when the user changes.

### RV-03: one tab deletes another tab's command
`PendingCommandStore.clear` empties the slot without checking what is in it.

- **Reproduced:** both tabs show command 1. Tab A settles it, sends command 2 and loses the answer. Tab B then checks command 1, and the slot becomes empty. After a reload, tab A shows nothing for command 2 and allows it again.
- **Correction:** clear the slot only if it still holds the settled key.

### RV-04: adjustments do not protect a second tab
`useAdjustmentCommand.ts` uses `sessionStorage`, which belongs to one tab.

- **Reproduced through the form:** record a gain of 8 and lose the answer. A second tab allows a new adjustment, and the same gain gives **16 available units for 8 real ones**. Closing the tab loses the record too, by the same storage rule; that case was not run.
- **Disclosure:** the handoff says the record lasts "for the browser session". In fact it lasts for the tab.
- **Correction:** use the shared saved-command mechanism (after RV-01 to RV-03), as D-038 already requires.

### RV-05: a loss is accepted during an unresolved departure
With `ACTUAL_DEPARTURE_UNRESOLVED` open, recovery, a second departure report, dispatch, cancellation and resolving the exception are all refused (409). An ordinary loss on the same goods is accepted: 5 of 8 units left custody as `ADJUSTMENT_LOSS`, while the order stayed *Cancelling*. The action is authorized, deliberate and audited, so this is not silent loss. But goods that may have reached a customer then count as losses. The owner should settle this together with D-036. No policy is assumed here.

### RV-07: statements to correct
- The handoff says a lost command can only be retried or checked until it is settled. RV-01 to RV-04 are exceptions.
- The requirements audit lists NFR-003 as limited only by a missing review, and FR-010 as validated. Both have the defects above.

## Original UX findings

| Finding | Original scenarios | Disposition |
|---|---|---|
| UX-01 | Corrected. A lost answer, closed drawer, changed form, navigation and reload keep the exact request and key. Also held: a double submit, leaving the page while sending, an HTML 502, an HTML 404 and a cut-off 201 | **Stays open** through RV-01, RV-02 and RV-03 |
| UX-02 | Corrected. Header, list and fulfilment wait in both directions. A lost cancellation settles once. The edit page can still be opened by its address, but the server refuses the change (409) with the old and the current version | **Resolved** |
| UX-03 | Corrected. Eight picked units, five scanned back and three lost: order cancelled, 5 units in stock, one recovery of 5, one loss of 3, and no claim about a return | **Resolved** |
| UX-04 | Corrected. Read in the code and covered by a passing browser test | **Resolved** |

## Pull request incorporation

Verified by content, not only by ancestry. All seven source commits are ancestors of the candidate.

| Check | Result |
|---|---|
| Files of PR #4, #5, #6, #7, `b3b0119`, `8d80cc0` and `27e99c7` | All present except `OutboundPanel.tsx`. The redesign replaced it, and every command it sent is still available |
| Test names of those commits | All present except one. The old deadlock test became two stricter tests |
| Server code, contracts and migrations | Identical to `b3b0119`. The only API changes since are the demo port fix and test helpers |
| Backend lines added by PR #4 to #7 and changed later | Read individually: released-order reallocation, open exceptions keeping an order on hold, order links on exceptions, order paging. All deliberate; nothing was lost |
| Conflicts in `318ccb6` and `162cb86` | Compared with an automatic merge. Both sides are kept. The overview counts now come from server totals |

**Conclusion:** PR #4 to #7 can be closed as superseded after PR #8 is merged.

## Requirements audit

The classes in [REQUIREMENTS_AUDIT](../REQUIREMENTS_AUDIT.md) fit the code, with the corrections in RV-07. No P1 or P2 item is claimed as done.

### FR-001
- **Approved text:** "Configure warehouse, zones, receiving/QC/storage/packing/staging locations, SKUs, unique identifiers, active/blocked status, storage requirements/capabilities and homogeneous SKU storage unit capacity. Reject incompatible destinations and invalid quantities." P0. FR-012 adds "manager setup".
- **Implemented:** everything except the warehouse itself. `GET /warehouses/:id` only reads. Currency is a planning setting.
- **Missing:** no command or screen changes the warehouse name, code or time zone.
- **Consequences:** the only way is to run `db:seed` again. Tested on a disposable database:
  - it resets a currency the manager chose back to INR;
  - it ends every session of the seeded users, which is also a trigger for RV-01, and resets their passwords;
  - it writes no audit event, and does not raise the settings version;
  - a new code creates a *second* warehouse instead of renaming the first.

  The time zone also decides the business date, and with it expiry, demand dates and forecasts. Changing it on a running warehouse needs rules that nobody has approved.

| Option | Effort | Effect |
|---|---|---|
| A. Accept installation-only settings | Documents only | Narrows a P0 requirement, so it needs a recorded owner decision |
| B. Let a manager rename the warehouse; keep code and time zone fixed after installation | Small: one versioned, audited command and a form | Meets the likely daily need without date rules |
| C. Also allow a time zone change | Larger | Needs approved rules for expiry, open reservations and past demand |

**An explicit owner decision is required.** "Configure warehouse" is approved P0 text and cannot be narrowed by an agent. Recommendation: A for this submission, then B. In either case, do not use `db:seed` to change a warehouse in use.

## Release quality

| Area | Result |
|---|---|
| Inventory conservation | Holds. After all probes, 91 balances matched their ledger and eight other database-wide checks found no violation ([query](evidence/final-revalidation-claude/conservation.txt)). The server cannot see RV-01 to RV-04: each duplicate is a valid, audited command |
| Transactions | Hold. One transaction per command, operation record written last. Injected failures roll back (existing tests, read and run) |
| Concurrency, idempotency | Hold. 12 orders, each sent twice at once, raced a loss of 10 for 50 units: 40 reserved, 8 as an explicit deficit, none available, no partial order |
| Authorization | Holds. A worker got 403 on 6 manager commands and 5 manager reads, and stock did not change |
| Failure recovery | Server holds. **Browser fails:** RV-01 to RV-04 |
| Demo isolation | Holds. 10 unsafe targets were refused, also with `PGHOST` and `PGPORT` set to other values |
| D-036 | Fails closed on every order path. See RV-05 |

**D-037 (Dockerfile): recommend approval** as a locally proven build. The image was built, migrated over verified TLS, seeded, used and stopped cleanly. It runs as a non-root user and needs no secret to build. Railway behaviour stays unverified.

**D-038 (record pages and command drawers): defer.** The pattern is sound, but its promise to save the request and block others does not hold until RV-01 to RV-04 are fixed. Its text should also name the two rules they break: a refused retry does not settle a command, and a saved command belongs to one user.

## Validation

Run on a detached clone of the candidate with its own container, databases and ports (55571, 33571–33574). The owner's running demo, its database and all other containers were not touched.

| Check | Result |
|---|---|
| Frozen install, lint, typecheck, build | Pass. The build warns about a 671 kB bundle |
| Unit | 210 passed |
| Integration, PostgreSQL 17.12 | 335 passed, 22 files, 145 s |
| Browser, full suite | 43 passed |
| Provisioning simulation | 100 checks passed |
| Production image rehearsal | Passed |
| Own browser probes ([source](evidence/final-revalidation-claude/probes.spec.ts.txt), [output](evidence/final-revalidation-claude/probes.txt)) | 17 run: 11 passed, **6 failed** (RV-01 twice, RV-02 twice, RV-03, RV-04) |

**Reruns:** the regression suites passed on the first run. The first two probe runs also failed in four probes because of errors in the probes: a wrong address for order edits, a missing field, a background tab, and waiting for the wrong text. They were corrected; the table shows the final runs. The "after the page noticed" case of RV-02 did not confirm that the page had reloaded its user, so only the immediate case counts as proof.

**Not covered:** hosted environments, scanners, screen readers, other browsers, load.

## Release blockers
1. RV-01, RV-02, RV-03 and RV-04: correct them and add regression tests.
2. Independent acceptance by Codex.
3. Owner decisions before acceptance: FR-001, and D-038 after the corrections. D-036 can stay open, because it fails closed.

## Remaining checks for Codex
1. After a lost answer, end the session, press Retry, sign in: the same command must still be pending. Repeat on a delivery, a worker receipt and an adjustment.
2. Repeat with a second manager signing in from another tab. Nothing may be sent as the second manager.
3. Use two tabs: settle an old command in one while the other has a newer unresolved one.
4. Lose the answer to a stock gain, then try again in a second tab and after closing the first.
5. Confirm that an ordinary refusal of a first attempt still leaves nothing pending.
