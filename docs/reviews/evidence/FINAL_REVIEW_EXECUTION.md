# Final review execution evidence

2026-12-14 · Codex · source candidate `45daa6e29099eaf67f6e0c3a363e3fc8e1723129`. Review branch `codex/final-review`. [Verdict/findings](../FINAL_ACCEPTANCE_REVALIDATION_CODEX.md), [engineering assessment](../FINAL_ENGINEERING_QUALITY_CODEX.md).

## Isolation and toolchain

- Node **24.24.0**, pnpm **10.34.10**, PostgreSQL **17.12**, Chromium/Playwright from the locked dependencies.
- Separate throwaway container `wms-codex-final-review-pg`, loopback **55493**, tmpfs data. Databases `codex_review_test`, `codex_review_e2e`, `codex_review_demo`; extra mismatch sentinel `codex_review_wrongtarget_test`.
- Browser app **3311**, demo mismatch app **3312**, image rehearsal **3313** with its own disposable database/network. Ignored worktree-local `.env` only; no shared environment file used.
- Owner's app **3200**, PostgreSQL **55492**, containers/worktrees and preserved Git candidates untouched. No push, merge, deployment or policy change.
- Initial sandbox-only install failed DNS and first DB run failed loopback access before executing tests. Authorized network-enabled reruns succeeded. These are environment failures, not product-test failures.
- Cleanup: removed the review PostgreSQL container and its tmpfs databases after all checks. Image rehearsal removed its own resources; browser and demo servers stopped. Removed the review-only `.env`. The owner's 55492 container remained running; no other container was removed.

## Actual runs

| Command/check | Observed result |
|---|---|
| `pnpm install --frozen-lockfile` | Pass; no lockfile/dependency change |
| `pnpm lint`; `pnpm typecheck`; `pnpm build` on candidate | All exit 0. Build warns about **597.97 kB JS / 171.97 kB gzip** bundle |
| `pnpm test` | **158 passed**: contracts 59, API 63, web 36 |
| `pnpm --filter @wms/api exec vitest run -c vitest.integration.config.ts tests/integration/final-acceptance.int.test.ts tests/integration/outbound-recovery.int.test.ts` | **38/38 passed**, 2 files, 70.31 s |
| `pnpm test:integration`, with first 11 reviewer probes present | **270/270 candidate tests passed**; reviewer probes 9 passed/2 failed due to reviewer PACK fixtures omitting required nullable `destinationLocationScan`. Total **279 passed/2 failed**, 20 files, 200.26 s. Not reported as a green full run |
| Corrected review-only integration file, targeted rerun | **11/11 passed**, 12.02 s |
| Added 205-order boundary probe, initial attempt | 11 passed/1 reviewer fixture failure: INSERT omitted required timestamps; no product request reached in that case |
| Final `final-review.probes.int.test.ts` targeted run | **12/12 passed**, 11.17 s. R11 asserts the observed pagination defect; a pass does not mean pagination is correct |
| First `pnpm test:e2e`, unmodified 21 candidate cases | **20 passed/1 failed**, 1.4 min. Recovery-withdrawal test submitted an old order version after unsynchronized refresh; server correctly returned stale-version rejection |
| Same failed browser case, `--grep 'withdraws a misdirected' --repeat-each=3` | **3/3 passed**, 14.1 s; original test unchanged |
| `tests/e2e/final-review.probes.spec.ts` | **2/2 passed**, 10.8 s: lost committed HELD response → reload → Check status or exact Retry; correct feedback, zero custody, exception reporting available |
| Final complete `pnpm test:e2e`, original tests unchanged plus 2 reviewer cases | **23/23 passed**, 40.1 s. Earlier full-run failure retained above; no test fix or product fix between runs |
| Final `pnpm lint`; `pnpm typecheck`, with both review-only test files | Both exit **0** |
| Demo reset script with a non-demo migration name; with nonlocal hostname | Both exit **1 before connecting**, with intended refusal messages |
| Demo launcher with non-demo runtime / valid demo migration pair | **Safety failure reproduced**: reset demo DB, seed and synthetic stock/orders written to non-demo sentinel. Server stopped afterward |
| `REHEARSAL_PORT=3313 pnpm test:image` | Exit **0**: image build, unknown CA refused, eight migrations then no-op, seed, **17 smoke checks**, demo setup, walkthrough and clean SIGTERM; disposable resources removed by script |
| Read-only `infra/db/verify-provisioning.sql` on review E2E DB | Exit **0**, “WMS provisioning verification passed” |
| Frozen production path comparison `2e0b7db..45daa6e` | Empty diff for inventory primitives, catalog, migrations and catalog/inventory contracts |

The integration global setup rebuilt only the review `*_test` schema. The new probes reuse existing fixture setup and conservation oracles; scenarios/assertions are review additions. Runtime privilege revocations in rollback probes are scoped to this new container and restored in `finally`.

## Review probe inventory

Source: [API probes](../../../apps/api/tests/integration/final-review.probes.int.test.ts), [browser probes](../../../tests/e2e/final-review.probes.spec.ts).

| Probe | Executed assertions |
|---|---|
| R01 | Loss/finalization exact replay; conflicting payload and worker refused; one loss and one finalization audit; correct buckets |
| R02 | Package-update failure after loss/order work rolls back physical and logical state, audit and operation; same-key retry applies |
| R03 | Recovery precedes final loss; final physical total 7 from original 10 and actual loss 3 |
| R04 | Partial loss cancels unsupported OPEN recovery but preserves remaining custody; last loss finishes cancellation |
| R05 | Two lock-queued losses use same expected version: 200 then 409 STALE_VERSION, one movement |
| R06 | D-036 generic resolve/recovery/complete-departure attempts blocked; full write-off retains CANCELLING, D=8/R=0 |
| R07 | STAGE withdrawal/replay preserves custody/package and frees an 8-unit/8,000-gram destination for replacement |
| R08 | DISPATCH withdrawal preserves STAGED package; replacement dispatch yields one deduction |
| R09 ×2 | Both actual PostgreSQL lock-queued task start/cancel orderings: first succeeds, second refuses; correct state |
| R10 | Open-exception revalidation returns/replays HELD without duplicate audit; worker denied |
| R11 | 205 order/line fixtures; requested limit=1/offset=200 ignored, 200 rows and no continuation returned |
| Browser ×2 | Lost HELD response recovered after reload via status or exact retry; “Not recorded,” remaining 8, no picked custody, report reaches EXCEPTION |

All review integration scenarios run inventory, inbound, order and outbound invariant checks afterward. The R11 read fixtures use migration-owner INSERTs to make a boundary data set, not a claimed production creation workflow. Physical mutation scenarios use production HTTP handlers.

## Demo mismatch evidence

Only the two databases in the new review container were targets. The sentinel initially had the migrated schema and no application rows. Runtime URL identified `codex_review_wrongtarget_test`; migration URL identified `codex_review_demo`. Credentials differed by role, as normal. App port was 3312.

Observed launcher output, abbreviated without changing its meaning:

```text
demo database reset: database=codex_review_demo, migrations=8
demo data seeded: warehouseCode=REVIEW
wms api listening: port=3312, env=development
Setting up the synthetic demo at http://localhost:3312
Demo ready: PO-MILK-01 waits for the worker.
shutting down: SIGTERM
```

Read-only counts in **codex_review_wrongtarget_test** afterward:

```text
users | skus | movements | orders
    2 |    3 |        10 |      2
```

This proves that validating the migration URL alone does not isolate the launched application. It does not claim a shared database was modified. No remote-override or destructive shared-resource experiment was performed.

## Browser failure evidence

Original candidate scenario `outbound-recovery.spec.ts:208`, assertion at line 221:

```text
Expected substring: CANCELLING
Received: RELEASED ... Order changed. Reload before submitting.
          Reload to see the latest version, then apply your change again.
20 passed, 1 failed
```

The helper at line 66 waits for “fulfilment and recovery,” which was visible before refresh. The log showed old task progress before refreshed progress. No product fix or test fix was made to obtain the subsequent three passes. Preserve this as a possible synchronization flake; do not erase the first result.

## Limits

No new CI, real Railway/Supabase/HTTPS/proxy/Data-API validation, load test, hardware scanner run or browser-engine coverage beyond Chromium. Existing managed-provisioning simulation not repeated because it is unchanged and already reviewed; the fresh verifier and image rehearsal are distinct local checks. Earlier Codex implementation regression results are not independent acceptance. No performance claim for FA-09.
