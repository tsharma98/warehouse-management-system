# Controlled recovery of the Supabase demonstration data

> **Status at submission (2026-12-16):** still a prepared procedure. No execution against the hosted application has been reported to the agents. The application there is now `c0e8b48` ([SUBMISSION](SUBMISSION.md)).

For the owner, who operates the assessment staging. Claude Code, 2026-12-15. **Prepared, not executed.** Nobody has run any step of it against Supabase or Railway. Steps marked ⚠ were rehearsed only between local databases, or not at all.

**Scope:** the assessment staging only (Railway with Supabase PostgreSQL, `claude/visual-wms`, application `c226022`, synthetic data). **Never use it for real warehouse data.**

## 1. Principles

- **The live database is never reset, truncated, re-seeded or edited in place.** Operations, audit and stock history are append-only by design (D-019). Recovery means building a **replacement** database and switching the app to it, so the current one stays intact until the replacement is accepted.
- **Every step that touches Railway is a redeploy** and needs the owner's approval at the time. Changing a variable makes Railway deploy again.
- Stop at the first step that fails. Up to step 4.3 nothing live has changed, so stopping is always safe.

**Never run these against the hosted database:**

| Command | Why not |
|---|---|
| `pnpm demo` | It resets local `*_demo` databases only, and refuses any non-loopback host |
| `pnpm db:seed` | It resets both users' passwords, ends their sessions, and overwrites the warehouse name, time zone and currency |
| `pnpm demo:walkthrough` | It consumes the demo data |
| `DROP` or `TRUNCATE` | Never on the live schema |

## 2. When to use it

Use it when the staging data no longer supports the demonstration, for example after a walkthrough consumed it or after unintended changes, or when the Supabase project is lost or paused beyond recovery. A demonstration that only needs new sign-in passwords does not need recovery.

## 3. Phase 0: baseline backup and counts, while the data is good

Do this **once now**, then before any risky demonstration step. It is read-only. Use the terminal set-up of [DEPLOYMENT](DEPLOYMENT.md) §2.3, and `wpsql` if `psql` is not installed (§1).

1. Dump the `wms` schema, as in [DEPLOYMENT](DEPLOYMENT.md) §5:
   ```sh
   PGPASSWORD="$WMS_MIGRATOR_PASSWORD" pg_dump "postgres://wms_migrator.$REF@$HOST:5432/postgres" \
     --schema=wms --format=custom --file="wms-baseline-$(date +%Y%m%d-%H%M).dump"
   ```
   The file contains password hashes. Keep it in private storage, never in the repository.
2. Record the row count of every table, with the same connection, and keep the output with the dump:
   ```sql
   SELECT table_name,
          (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM wms.%I', table_name), false, true, '')))[1]::text::bigint AS row_count
     FROM information_schema.tables
    WHERE table_schema = 'wms' AND table_type = 'BASE TABLE'
    ORDER BY table_name;
   ```
   The query was checked on a throwaway local PostgreSQL 17.12 only.
3. Record in [TEST_PLAN](TEST_PLAN.md) §8: the date, the dump's file name (not its location), the deployed commit as Railway shows it, and the counts.

**Without a baseline dump, path A (restore) is unavailable. Only path B (rebuild) remains.**

## 4. Recovery

### 4.1 Replacement database
1. Create a **new** Supabase project (PostgreSQL 17, same region). Do not reuse or alter the current project.
2. Note its project ref and session-pooler host, and download its CA certificate if it differs. Generate new migrator and runtime passwords ([DEPLOYMENT](DEPLOYMENT.md) §1).
3. Run `provision-managed.sql`, which must end with "verification passed" ([DEPLOYMENT](DEPLOYMENT.md) §2.4).

### 4.2 Data: path A (restore) or path B (rebuild)
**A. Restore the baseline dump** ⚠ This was rehearsed only between two local databases, where row counts matched in the seven tables compared.
```sh
PGPASSWORD="$WMS_MIGRATOR_PASSWORD" pg_restore --exit-on-error --single-transaction \
  --dbname="postgres://wms_migrator.$NEW_REF@$NEW_HOST:5432/postgres" wms-baseline-<date>.dump
```
Then run `verify-provisioning.sql` and the count query (Phase 0, step 2). **Every count must equal the baseline.** The restored users keep the passwords they had at the time of the dump.

**B. Rebuild** (no dump):
1. Apply the migrations ([DEPLOYMENT](DEPLOYMENT.md) §2.5): eight applied, and a second run reports "no pending migrations".
2. Run `verify-provisioning.sql`.
3. Seed one warehouse, a manager and a worker with **new** `SEED_*` passwords (§2.6).
4. The demo records are added in step 4.4, because `demo:setup` goes through the app.

### 4.3 Switch (needs owner approval: a redeploy)
1. Write down the current Railway values of `DATABASE_URL` and `DATABASE_SSL_CA` in the password manager. They are the rollback.
2. In Railway, set `DATABASE_URL` to the new project's runtime-role URL, and `DATABASE_SSL_CA` if the CA differs. Leave the other variables unchanged. Never set `MIGRATION_DATABASE_URL` or `SEED_*`.
3. Deploy, and confirm `/api/v1/health` and the deployed commit in the Railway dashboard.

### 4.4 Verification
1. `SMOKE_URL=https://<app domain> pnpm smoke` with the seeded credentials ([DEPLOYMENT](DEPLOYMENT.md) §4). It changes no warehouse data.
2. **Path B only:** `DEMO_URL=https://<app domain> pnpm demo:setup`. It refuses a warehouse that already has SKUs. **Do not run `demo:walkthrough`** on the assessment instance.
3. Sign in as manager and as worker, and check that the control tower shows the expected figures.
4. Record the date, the new project ref, the commit, the counts and the results in [TEST_PLAN](TEST_PLAN.md) §8.

### 4.5 Rollback
If any check in 4.4 fails, put back the two Railway values from 4.3.1 and deploy again. The old project was never changed, so the previous state returns. Investigate the replacement only afterwards.

### 4.6 Retire the old project
Only after the owner accepts the replacement: take a final dump of the old project (Phase 0), then pause or delete it. This is the owner's decision.

## 5. Not covered

Restoring individual records, or undoing a single operation, is deliberately not offered. History is append-only, and corrections go through the app's own audited commands. Point-in-time recovery depends on the Supabase plan, and was neither checked nor rehearsed.
