# Extended automation candidate — owner release checklist

Instructions only; no hosted action was performed. This is an experimental candidate, separate from the frozen assessment. The final delivery report and its resolved checklist identify the exact final publication SHA. Application code freeze: **f2d5ff8042d9adcaf881f7ec0a319962ea955168**; later commits publish validation/documentation only. Use a detached checkout of the delivered SHA, not a moving branch head. [Acceptance and evidence](reviews/INT02_ACCEPTANCE_CODEX.md).

## Before release

- Owner decides whether to publish the experimental extension and reviews the still-Proposed design details D-048, D-050–D-054 and D-056 (handoff decision table). D-055/D-057 authorize directions only. Existing assessment correctness limitations, including RV-02, remain documented; this work does not establish production readiness.
- Use a **new Railway service and dedicated experimental database/project**. Do not retarget the existing assessment service or its deployment branch. If rehearsing an upgrade, use a restored copy of assessment data first.
- Pin and record the source SHA/image digest and current deployed SHA, schema migration history, UTC backup time and connection settings. Pause writes for the final backup/migration window. Keep backups and role secrets outside this public repository.
- Take a provider backup/PITR checkpoint or a consistent logical backup including the private `wms` schema, data and required roles/privileges. Test restoration into a separate database, including inventory, tasks, audit history and application login. Record the proven restore procedure and restore time. A backup without a successful restore rehearsal is insufficient.
- Supabase backup availability depends on the plan; custom-role passwords need separate secure recovery after restoration. A database backup does not restore Storage objects. See [Supabase backups](https://supabase.com/docs/guides/platform/backups) and [backup/restore guidance](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).

## Roles and migrations

Node **24.24.0**, pnpm **10.34.10**, PostgreSQL **17** were tested locally. Use the target database's direct connection, or an appropriate session pooler when direct connectivity is unavailable; do not use a transaction pooler for migration/DDL. Obtain the host and custom-role username from the provider. Verify TLS and the actual provider's permissions independently.

On a new target, an administrator with CREATEROLE and database ownership/grant rights provisions the least-privilege roles. Set `ADMIN_URL`, `WMS_MIGRATOR_PASSWORD` and `WMS_RUNTIME_PASSWORD` securely in the operator shell; do not paste real values into history or documentation. The managed script resets passwords of existing WMS roles, so do not run it casually against an existing application database.

```sh
psql "$ADMIN_URL" -X -v ON_ERROR_STOP=1 -f infra/db/provision-managed.sql
psql "$ADMIN_URL" -X -v ON_ERROR_STOP=1 -f infra/db/verify-provisioning.sql
corepack pnpm install --frozen-lockfile
corepack pnpm build
corepack pnpm db:migrate
psql "$ADMIN_URL" -X -v ON_ERROR_STOP=1 -f infra/db/verify-provisioning.sql
psql "$ADMIN_URL" -X -v ON_ERROR_STOP=1 -c 'SELECT name FROM wms.migrations ORDER BY timestamp,id'
corepack pnpm db:migrate
```

For migration set `MIGRATION_DATABASE_URL` to **wms_migrator**, `DATABASE_SSL=verify-full` and the provider CA in `DATABASE_SSL_CA` when required. The connection URL must not include TLS query parameters; this application's loader configures TLS separately. Runtime uses **wms_runtime**, never the administrator/migrator. Check before running that the target is the intended experimental database. The final migration rerun must report no pending migrations.

Expected history: **10** migrations on clean installation; assessment's **8**, then **AutoAssignment1797811200001**, then **Replenishment1797897600000** on upgrade. Registration: `apps/api/migrations/index.ts`. No manual backfill is required. Verify upgraded warehouses are MANUAL/DIRECT, membership availability false, existing locations not pick faces, no policies created. Migration integrity/provisioning tests were local simulations; hosted Supabase has not been exercised by INT-02.

For a one-off production-image migration, use the exact candidate image and run `node apps/api/dist/src/db/cli/migrate.js` with the migrator environment in a controlled operator job. Do not put the migrator/admin secret into the long-running web service. The Docker entry point does **not** migrate automatically.

## Seed prerequisites

- On an existing operational database, do not reset or run demonstration seed commands.
- `pnpm db:seed` creates/configures the warehouse and seeded accounts from `SEED_*`; reruns reset those users' passwords and revoke sessions. Use it only intentionally on the dedicated experimental target, with strong secrets and correct timezone. The image equivalent is `node apps/api/dist/src/db/cli/seed.js` using the runtime role plus seed variables in a one-off job.
- **`pnpm demo`, `demo:walkthrough` and `demo:automation` are local disposable-fixture tools.** The guarded demo helpers require local `*_demo` targets. Do not bypass their guards or describe them as hosted seeders. `demo:automation` requires a fresh assessment demo, creates a local second worker, refuses duplicate RPL fixtures, and changes the warehouse settings/availability.
- Without a separately validated hosted seed package, configure demonstration zones, locations, SKUs, stock, policies and worker availability through the manager/inbound workflows. The automation engine requires actual eligible stock, capacity and active members; enabling AUTOMATIC alone does not make workers available.

## Railway service configuration and deployment

Create a separate service from this repository and pin the delivered experimental source revision. Confirm the revision shown by Railway equals the delivered SHA before directing any users to it. Keep automatic deployments disabled until the migration and smoke-test window is ready. Use repository-root **Dockerfile**; no build secret or custom build command is required. Keep its start command (`node apps/api/dist/src/server.js`), one instance for the first rehearsal, and no volume requirement. Inspect any inherited platform/config-file overrides.

Runtime variables:

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Experimental database, `wms_runtime` login |
| `DATABASE_SSL` | `verify-full` |
| `DATABASE_SSL_CA` | Provider CA if required, literal PEM or supported escaped newlines |
| `DATABASE_POOL_MAX` | Within provider connection budget (default 10 per instance) |
| `APP_ORIGINS` | Exact new HTTPS origin, no trailing slash/path |
| `TRUST_PROXY` | Actual trusted proxy hop count/subnets; `1` only if the deployed topology has one trusted hop; never `true` |
| `PORT` | Listen on Railway's injected value; align any target-port override |

No `DEMO_*`, test, admin, migration or seed credentials belong in the web service. The app binds `0.0.0.0`; it serves the production SPA and API on one origin. Configure `/api/v1/health` as deployment healthcheck. Secure session cookies require HTTPS, and state-changing requests require the configured Origin. Railway's healthcheck gates activation but does not continuously monitor the running service; add operational monitoring separately. [Railway healthchecks](https://docs.railway.com/deployments/healthchecks). Railway supports configuration in code; this checklist uses service settings and does not rely on the historical deployment document's “unsupported” claim. Check current [Railway configuration guidance](https://docs.railway.com/config-as-code/reference) before adding such files.

Owner sequence: finish backup/restore rehearsal → provision/verify → migrate/verify/defaults → intentionally seed only a fresh target → deploy exact candidate → execute smoke checks → enable experimental users. Record image digest, source SHA and actual results. None of this sequence has been executed against hosted infrastructure by Codex.

## Hosted smoke test

- Health 200, SPA reload/deep link, manager/worker login, secure cookie, wrong-origin refusal, worker denied manager APIs.
- Schema has 10 migrations; runtime cannot perform DDL or mutate append-only history; public API roles cannot read `wms`.
- Existing records preserved and ordinary MANUAL/DIRECT reservation, manual assignment, picking, packing/staging/dispatch still work on disposable test orders.
- Configure a dedicated pick face and valid policy; threshold and demand work use available reserve stock net of commitments and incoming capacity. Shortage/no-room reasons remain visible.
- AUTOMATIC with all workers unavailable retains executable work unassigned with a reason; make one eligible active member available and observe automatic assignment/audit. Manual override remains explicit.
- Worker starts/scans/confirms replenishment; source decreases exactly as destination increases; retry moves once. Waiting order becomes RESERVED without a pick; manager explicitly releases picking; auto-assigned picks complete through dispatch.
- Control tower, 2D/3D selection, mobile layout and physical-device camera permission/decoding. Local Chromium fake-camera checks do not substitute for the owner's hosted phone check.
- Review audit actor/trigger and totals after each step; no test order or seed should touch frozen assessment stock.

## Rollback

1. Stop new work/physical execution and capture diagnostics plus a fresh backup. Reconcile any physical actions whose confirmation is uncertain.
2. **Behaviour rollback using this candidate:** manager sets assignment MANUAL and picking DIRECT. This disables future automatic behavior; it does not cancel active replenishments, undo reservations or move inventory. Complete/cancel/reconcile remaining tasks using existing commands before treating the extension as inactive. A later lifecycle pass can assign a manually unassigned task if AUTOMATIC is re-enabled.
3. **Application rollback boundary:** baseline `f4fbd7d` passed its real walkthrough on the upgraded schema *before* replenishment data. After REPLENISHMENT tasks/movements exist, the old task and movement contracts reject API responses, even in MANUAL/DIRECT. Therefore do not roll back only the image after experimental activity. Keeping the corrected app with behavior disabled is the safer containment path.
4. **Full restore:** during downtime, restore the tested pre-upgrade backup into a separate target, recover custom-role passwords/privileges, verify the 8-migration history and operational records, point baseline `f4fbd7dbb1d1a894cc460689d0a01ddf5e29d854` at that restored target, run the baseline smoke checks, then resume operations only after reconciling physical movements since the backup. Restoration omits post-backup transactions; it cannot physically reverse goods or departures. Preserve the extended database read-only for reconciliation/audit.
5. Do not delete replenishment rows/history to force a downgrade. The replenishment `down` was tested to fail atomically with SQLSTATE 23514 while new typed records exist; all rows and migration history remained unchanged. There is no repository operator revert CLI. On an empty disposable schema, migration tests cover down/reapply; that is not a safe downgrade of an operational database.
