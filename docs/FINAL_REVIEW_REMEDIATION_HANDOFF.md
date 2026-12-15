# FRV-01/02/03 remediation checkpoint

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

> **Later:** independently reviewed (PASS, one Low defect fixed) in [RELEASE_INTEGRATION_REVIEW_CLAUDE](reviews/RELEASE_INTEGRATION_REVIEW_CLAUDE.md). The manager paging controls described below exist on `claude/release-integration` ([handoff](RELEASE_INTEGRATION_HANDOFF.md)). The text below is unchanged.

2026-12-14 · `codex/final-review` · parent review commit **`d31d281` preserved**. This is the implementation author's checkpoint, **not independent acceptance**. Original verdict and failure evidence remain unchanged in that commit and in `docs/reviews/`; historical probe paths resolve in `d31d281` before their durable-test renames.

Only the three acknowledged findings are addressed. No migration, dependency, inventory primitive, business policy or D-036 behavior changed. No FA-09 optimization. No push/merge/deployment. The owner demo and Claude's `claude/product-ux` worktree were not used or modified.

## FRV-01: local demo database isolation

`apps/api/scripts/demo-database.ts` validates both URLs before the launcher/reset can initialize anything:

- Explicit `postgres://` or `postgresql://` TCP URL, including nonempty role credentials.
- Host must be `localhost`, `127.0.0.1` or `[::1]`; both URLs must use the **same normalized hostname**, port and decoded database name. Different loopback aliases are deliberately not assumed to reach the same listener. An omitted port equals 5432. Role credentials may differ.
- Database name: ASCII letters/digits/underscores, ending `_demo`, at most 63 characters. No extra path components. Malformed escapes, implicit credentials, non-demo targets, query options and fragments are rejected. All query options are refused, including connection destination/TLS/startup overrides.
- Both pools must connect successfully. Before reset or seed, `current_database()`, `inet_server_addr()` and `inet_server_port()` must agree between the actual connections and the validated database name. Docker's internal server port can differ from the configured loopback forwarding port; actual endpoints are compared to each other.
- The verified pools perform reset/migrations and seed. Seed input is fully validated before dropping a schema. Existing seed environment parsing was extracted unchanged into `src/db/seed-input.ts` for reuse; the general seed CLI's behavior is unchanged.
- `--keep` requires and verifies **both** URLs/connections but performs no reset, seed or synthetic setup. It preserves existing users and sessions. The normal launcher verifies before starting its configured app, then fills that app through the existing public API path.

The standalone reset script uses the same guard. The separate explicitly targeted **`DEMO_URL=... pnpm demo:setup`** and walkthrough remain available for hosted demo use; they do not inherit local-only URL restrictions. The general `db:migrate`/`db:seed` CLIs remain general operator tools.

This guard treats an intentionally configured local `*_demo` database as disposable; it cannot infer whether someone placed valuable data in a database with that name. Failed URL/identity/authentication/seed-input validation occurs before mutation. A valid reset remains destructive by design; later operational failures do not make reset+seed one cross-role transaction.

Regression fixtures use **dedicated `*_test_demo` databases**, never the interactive `wms_demo`. `.env.example`, fresh Compose provisioning and CI provide `TEST_DEMO_*` / `TEST_SENTINEL_*` URLs. Existing test instances need these two extra disposable databases provisioned before the integration suite, using their own configured server/credentials. No existing volume is reset by this change.

## FRV-03: exact order-list API contract

**GET `/api/v1/warehouses/:warehouseId/orders`**, authenticated manager with membership of that warehouse. Same detail endpoint and deep link behavior as before. New exports from `@wms/contracts`: `orderLifecycleSchema`, `orderListQuerySchema`, `OrderListQuery`, `OrderList`.

| Query parameter | Contract |
|---|---|
| `limit` | Scalar decimal integer, **1–200**, default **50** |
| `offset` | Scalar decimal integer, **0–1,000,000**, default **0** |
| `lifecycle` | Optional exact `OPEN`, `RESERVED`, `RELEASED`, `CANCELLING`, `CANCELLED`, `DISPATCHED`; omitted includes all |
| `held` | Optional literal string **`true`** or **`false`**. Matches presence/absence of the existing recorded `holdReason`. It does not infer expiry, write revalidation, introduce a HELD lifecycle or exclude cancelling orders |
| `q` | Optional code substring, trimmed, at most 64 characters, case-insensitive. `%`, `_` and backslash are literal characters, not wildcards. Empty/whitespace-only search means no code filter |

All supplied filters are ANDed. Unknown parameters, repeated/array pagination values, blanks, fractions, negatives, exponent notation and out-of-range values return the existing **400 validation envelope**. No new command or idempotency behavior is introduced.

Response:

```ts
{
  items: Order[],
  page: { limit: number, offset: number, total: number }
}
```

`Order` is unchanged. `page` is required by `orderListSchema`; `total` counts **all matching warehouse-scoped orders**, not just the returned page. An empty or beyond-end page has `items: []` and still reports the filtered total. Ordering stays **`created_at DESC, id ASC`**, including a deterministic UUID tie-break for equal timestamps. Count, selected IDs and existing eligibility-aware DTO reads share one READ ONLY REPEATABLE READ transaction/business date. No lifecycle/version/hold mutation on GET.

Example: `?lifecycle=CANCELLING&held=true&q=SO&limit=50&offset=50` returns the second page of recorded-held cancelling orders whose code contains SO. Older orders remain directly accessible through `GET /orders/:orderId` and `/manager/orders?order=<id>` regardless of the current page/filter.

This is offset pagination under the established shared limits, not a browsing-session cursor snapshot. Concurrent inserts/updates between separate page requests can shift offsets; refresh uses current data. Per-order DTO queries and FA-09's commitment trigger remain unchanged.

## Frontend integration instructions for Claude / final integration agent

**OrdersPage was not redesigned or changed.** It remains functional with the new response parser and displays the default first page; older-order browsing controls are still an integration obligation on `claude/product-ux`. Do not mark end-to-end FRV-03 acceptance complete until those controls are implemented and validated.

1. Maintain `{limit, offset, lifecycle?, held?, q?}` in screen state or URL search parameters. Reset offset to 0 whenever filters/page size change. Omit empty lifecycle/held filters; send `held=false` explicitly when selected. Never send `lifecycle=HELD` or a client-derived eligible/held status.
2. Include every list parameter in the query key, e.g. `[...warehouseKey(warehouseId), 'orders', filters]`; use `queryString({...filters})` and `orderListSchema` for the API call. Invalidate under the existing warehouse prefix after commands. Do not share the list key with a filtered count query.
3. Show `page.total`, the current range (0–0 when empty), Previous and Next. Previous offset is `max(0, offset-limit)`; Next is `offset+limit`. Disable Previous at 0; disable Next when `offset + items.length >= total`. Prevent conflicting clicks while a page fetch is pending. If deletion/filter/state changes leave a beyond-end page, offer/reload a valid previous page or the first page.
4. Keep the selected `order=<UUID>` detail query independent from list membership. A selected older/cancelling order must stay viewable when its row is on another page or excluded by a filter. Preserve expected-version command payloads and the existing explicit stale-version reload path.
5. Optional held/cancelling shortcuts should populate the filters above and reset offset. Display recorded hold and computed invalid backing distinctly, as the existing DTO does.
6. Validate 205+ orders through the UI: reach the oldest order, find an older held/cancelling order with filters, clear filters, preserve deep links, show correct total/range, and remain denied as worker/foreign warehouse. Retain business assertions after actual response completion in browser tests.

The **only frontend compatibility change here** is `features/overview/OverviewPage.tsx`: Orders on hold uses `?held=true&limit=1&offset=0` and `page.total` under its own `orders-held-count` cache key. It no longer counts a truncated page or displays a misleading open-order denominator. Port that small data change into the redesigned overview as needed; it is not a redesign.

Files likely to conflict at final integration: shared `packages/contracts/src/orders.ts`, overview, E2E outbound refresh helper, README/progress/architecture/test docs and Compose/CI fixture provisioning. Resolve toward the API contract above and Claude's UI, preserving the strengthened browser assertions.

## FRV-02 and durable regressions

`tests/e2e/outbound-recovery.spec.ts` registers response waiters before Refresh order, awaits both order and outbound response bodies, checks the expected picked/storage quantities for that scenario, and waits for the refreshed rendered allocation/task state before cancellation. No sleeps, test retries or stale-version bypass. Existing server/command behavior is unchanged.

- Review cancellation/transaction probes became `apps/api/tests/integration/cancellation-safety.int.test.ts` (11 cases).
- Lost HELD response/reload/status-or-retry probes became `tests/e2e/held-recovery.spec.ts` (2 cases).
- The old R11 defect assertion was **removed**; `order-pagination.int.test.ts` asserts working pagination, metadata/filtering/authorization and snapshot behavior instead.
- `demo-safety.int.test.ts` checks invalid initialization/reset/keep leave schemas/users/sessions unchanged, actual connected mismatch, failed connection, a real existing non-demo target, valid keep and successful isolated reset/seed. Fingerprints prevent test assertions from printing password/session hashes.
- Original reports and the first browser failure remain preserved; passing remediation runs do not rewrite that history.

## Focused independent revalidation required

Have a reviewer who did not implement these fixes inspect the diff from `d31d281` and:

1. Try both runtime/migration URL positions with malformed targets and host/port/database/startup overrides. Confirm reset, launcher and keep validate both before any writes; actual connected mismatch and failure of the second connection must preserve both targets' users/sessions/schema.
2. Check positive local initialization/keep with different roles, and the separate API-driven hosted setup path. Inspect that the same verified pools perform reset/seed, guard errors do not log URL credentials and privileged work stays in the launcher.
3. Page through 0/1/200/205+ orders with tied/mixed creation times; combine held/lifecycle/literal code search. Verify counts, scope, wrong inputs, independent detail access and no read-side mutations. Keep D-036 and lifecycle commands unchanged.
4. Repeat the previously flaky refresh/cancellation case with delayed responses; verify expected quantities are rendered before the command. Keep the old failure evidence and all meaningful assertions.
5. Validate Claude's eventual manager pagination controls after integration. This backend checkpoint cannot independently accept that future UI.

Actual validation and limitations are recorded in [TEST_PLAN](TEST_PLAN.md) under FRV remediation. Local results are author evidence only; no new hosted/CI/independent acceptance claim.
