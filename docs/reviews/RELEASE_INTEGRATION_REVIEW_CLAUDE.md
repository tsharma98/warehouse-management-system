# Independent review of the FRV remediation (`d31d281..b3b0119`)

2026-12-14 · Reviewer: Claude Code · Author of the reviewed code: Codex

**Verdict: PASS, with one Low defect found and fixed.** The three findings FRV-01, FRV-02 and FRV-03 are resolved. No regression in inventory, custody or D-036 behaviour was found.

## Independence

| Part | Independent? |
|---|---|
| Codex's remediation `d31d281..b3b0119` | **Yes.** Claude Code did not write it |
| Merge, order paging screen, deadlock test, fix RI-01 | **No.** Claude Code wrote them. They need another reviewer |

The checklist is the one in [the remediation handoff](../FINAL_REVIEW_REMEDIATION_HANDOFF.md). Besides Codex's tests, the reviewer wrote its own temporary probes. They were not committed.

## Findings

### RI-01 — Low, fixed in `355305c`: `PGPORT` could redirect the demo
- **Defect:** the guard read a URL without a port as 5432. The driver takes a missing port from `PGPORT`.
- **Evidence:** both URLs without a port and `PGPORT=55497`: the guard accepted `localhost:5432`, then the connection went to 55497.
- **Effect:** `pnpm demo` could reset a different local server than the one it validated. The host still had to be local, the database name still had to end in `_demo`, and both connections still had to agree.
- **Fix:** the guard now returns URLs with the validated port, and the launcher gives the application that same URL. A unit test covers it.

### RI-02 — Low, not fixed: a NUL character in a list search returns 500
- `GET /orders?q=%00` returns 500 instead of 400. So do `/skus`, `/locations` and `/inbound-orders`, so the pattern is older than this remediation.
- It needs a signed-in manager, changes nothing and reveals nothing. Rejecting it belongs in one shared place, after release.

### RI-03 — Note: the two demo roles are not compared
- The guard accepts the migration owner as the runtime role too. The demo application would then run with more rights than it needs.
- This matches the approved contract ("credentials may differ") and affects only a misconfigured disposable demo. `.env.example`, Compose and CI configure separate roles.

## Checklist

| # | Check | Result |
|---|---|---|
| 1 | Both URLs refused before any write, for malformed, remote, non-demo, mismatched and overridden targets | Pass: code read; 30 committed cases; 14 own probes (encoded names, control characters, `@` in credentials, `PGHOST`, `PGDATABASE`, `PGUSER`, `PGOPTIONS`, IPv6). RI-01 found here |
| 1 | Actual connected database checked; failed second connection leaves both targets unchanged | Pass |
| 2 | Same verified pools reset and seed; seed input checked first; `--keep` writes nothing; errors do not show credentials | Pass |
| 2 | Hosted `demo:setup` stays separate | Pass: it uses only the public API |
| 3 | Paging, filters, totals and order | Pass: 237 orders with mixed and equal creation times; all 84 combinations of status, hold and search matched a reference computed in memory, page by page |
| 3 | Reads change nothing | Pass: the order rows and the audit count were identical afterwards |
| 3 | Access | Pass: 401 without or with a revoked session; 403 for a worker and for another warehouse's manager, also with invalid queries |
| 3 | Search text is data | Pass for SQL and wildcard characters; RI-02 for NUL |
| 3 | One consistent snapshot | Pass: count, ids and details run in one read-only repeatable-read transaction |
| 4 | Browser refresh waits for answers and for the rendered state | Pass, kept and adapted to the redesigned page |
| 5 | Manager paging screen | Implemented by this reviewer, so **not** independently accepted |
| — | Inventory, catalogue, migrations, policies | Unchanged in the reviewed diff (compared by path) |

## Limits
- One machine, local PostgreSQL 17.12, Chromium. No hosted, CI or load evidence.
- One probe reached the PostgreSQL on local port 5432. It was refused at login and changed nothing.
