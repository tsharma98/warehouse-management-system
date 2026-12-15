# Deployment: Railway (app) and Supabase (PostgreSQL)

> **Since deployed (owner-reported, 2026-12-15).** The owner deployed with this procedure: a Railway service builds the root Dockerfile and serves the web app and the API on one origin, https://mywarehouse.up.railway.app; Supabase PostgreSQL holds the data, provisioned with `infra/db/provision-managed.sql`. First deployed from `c226022`, now running `c0e8b48`. Synthetic data only. The agents had no access to either host; what was checked and by whom is in [SUBMISSION §2](SUBMISSION.md#2-validation-by-who-checked). The note below is the state before deployment, kept as written.

> **Nothing has been deployed.** The image and the database steps were rehearsed only in local Docker (`pnpm test:image`, `pnpm test:provisioning`). Items marked ⚠ can be confirmed only on the real hosts. Targets: D-018. Provisioning recipe: D-032 (provisional). Dockerfile: D-037 (proposed). Risks and open points: [readiness audit](DEPLOYMENT_READINESS.md).

The app is one container that serves the API and the web app on one HTTPS origin. Migrations run from your machine, so the database-owner password never reaches the app host.

## Checklist

About an hour, for demo data only. The sections below have the commands.

- [ ] **Release:** RV-02 is closed, the release is on `main`, CI on `main` is green, D-037 is approved ([final delivery](FINAL_DELIVERY.md))
- [ ] **Accounts:** Supabase project (PostgreSQL 17) and Railway in nearby regions; plan and cost accepted
- [ ] **Your machine:** `main` checked out, `pnpm install --frozen-lockfile`, `psql` 17 or Docker (§1)
- [ ] **Secrets:** five generated, in a password manager
- [ ] **Database roles:** `provision-managed.sql` ends with "verification passed" (§2.4)
- [ ] **Migrations:** eight applied, the second run says "no pending migrations", `verify-provisioning.sql` passes (§2.5)
- [ ] **Seed:** one warehouse, one manager, one worker. Check the `SEED_*` values first (§2.6)
- [ ] **Railway service:** from `main`, automatic deployments **off**, health check `/api/v1/health`, one replica, public domain (§3)
- [ ] **Variables:** the six in §3, and no `MIGRATION_DATABASE_URL` or `SEED_*`
- [ ] **Deploy**, then open `https://<app domain>/api/v1/health`
- [ ] **Smoke test:** every line of §4
- [ ] **Record** date, commit and results in [TEST_PLAN](TEST_PLAN.md) §8, and first backup (§5)

Stop at the first line that fails. Nothing so far holds real data, so starting again with a new database is safe.

## 1. Before you start
- Accounts on Railway and Supabase, the repository pushed to GitHub, `psql` 17, and this repo installed locally (`pnpm install --frozen-lockfile`).
- **No `psql`?** Use the one in Docker. In section 2, after step 3, define this and use `wpsql` with `/wms-db/…` instead of `psql` with `infra/db/…`:

  ```sh
  wpsql() { docker run --rm -it -e WMS_MIGRATOR_PASSWORD -e WMS_RUNTIME_PASSWORD -e PGSSLMODE -e PGSSLROOTCERT=/ca.crt \
    -v "$CA:/ca.crt:ro" -v "$PWD/infra/db:/wms-db:ro" postgres:17.12-alpine psql "$@"; }
  ```
  Rehearsed on 2026-12-15 against a local database with an ordinary administrator, without TLS: roles, migration, verifier and `pg_dump` worked.
- Create the Supabase project (PostgreSQL 17) and the Railway service in nearby regions. `GET /orders` makes several queries per order, so distance is noticeable.
- Generate five secrets with `openssl rand -hex 24`: migrator, runtime, manager and worker passwords, plus the Supabase database password if you have not set one. Keep them in a password manager.
- Do all database steps in **one terminal**. `pnpm db:migrate`, `db:seed` and `smoke` take any variable you did not set from your local `.env`.
- A free Supabase project pauses after about a week without activity and has no automatic backups. Check your plan.

## 2. Database
1. In Supabase, open **Connect** and copy the **Session pooler** host (port 5432). It works over IPv4. Its usernames have the form `<role>.<project-ref>`. Do not use transaction mode (port 6543): it was never tested with this app.
2. In the database settings, download the CA certificate, for example to `~/supabase-ca.crt`.
3. Set these in a shell on your machine:

   ```sh
   export REF=<project-ref> HOST=<session-pooler-host> CA=~/supabase-ca.crt
   read -rs WMS_MIGRATOR_PASSWORD && export WMS_MIGRATOR_PASSWORD   # paste, then Enter
   read -rs WMS_RUNTIME_PASSWORD && export WMS_RUNTIME_PASSWORD
   export PGSSLMODE=verify-full PGSSLROOTCERT=$CA
   ```
4. Create the two roles. `psql` asks for the Supabase database password:

   ```sh
   psql "postgres://postgres.$REF@$HOST:5432/postgres" -X -f infra/db/provision-managed.sql
   ```
   ⚠ This script has run only against a simulated Supabase administrator. It ends with a verifier that fails on any excess privilege. If it fails, stop and read the message; do not use `provision.sql`, which needs a superuser.
5. Apply the migrations, then check the privileges again. ⚠ Custom roles through the pooler are documented but untested here.

   ```sh
   export NODE_ENV=production DATABASE_SSL=verify-full DATABASE_SSL_CA="$(cat $CA)"
   MIGRATION_DATABASE_URL="postgres://wms_migrator.$REF:$WMS_MIGRATOR_PASSWORD@$HOST:5432/postgres" pnpm db:migrate
   psql "postgres://postgres.$REF@$HOST:5432/postgres" -X -f infra/db/verify-provisioning.sql
   ```
   The first run applies eight migrations. A second run must report `no pending migrations`.
6. Create the warehouse and its two users:

   ```sh
   read -rs SEED_MANAGER_PASSWORD && export SEED_MANAGER_PASSWORD
   read -rs SEED_WORKER_PASSWORD && export SEED_WORKER_PASSWORD
   DATABASE_URL="postgres://wms_runtime.$REF:$WMS_RUNTIME_PASSWORD@$HOST:5432/postgres" pnpm db:seed
   ```
   Set `SEED_MANAGER_USERNAME`, `SEED_WORKER_USERNAME`, `SEED_WAREHOUSE_CODE`, `SEED_WAREHOUSE_NAME` or `SEED_WAREHOUSE_TIMEZONE` here if your `.env` values are not what you want. Running the seed again resets these two passwords, ends both users' sessions and overwrites the warehouse name, time zone and currency.

## 3. Application
1. In Railway, create a service from the GitHub repository and `main`, after the release is merged. **Turn automatic deployments off**, so that new code never starts before its migration. Railway detects the root `Dockerfile`. A `railway.json` is not used, because Railway no longer accepts config-as-code for new services.
2. In the service settings, set the health check path to `/api/v1/health` with a 120 s timeout, restart on failure, and one replica. Generate a public domain.
3. Set the variables. Railway supplies `PORT`.

| Variable | Value |
|---|---|
| `DATABASE_URL` | `postgres://wms_runtime.<ref>:<runtime password>@<host>:5432/postgres` |
| `DATABASE_SSL` | `verify-full` |
| `DATABASE_SSL_CA` | contents of the CA file (real line breaks or `\n`) |
| `APP_ORIGINS` | `https://<app domain>`, exact, no trailing slash |
| `TRUST_PROXY` | `1` ⚠ see the check below |
| `DATABASE_POOL_MAX` | `5`. Two versions run during a deployment, and Supabase's smallest sizes allow about 15 connections per user in session mode |

The image already sets `NODE_ENV=production`. Never set `MIGRATION_DATABASE_URL` or `SEED_*` here.

## 4. Hosted smoke test
Run from your machine. Every line must pass before D-032 can be closed.

- [ ] `SMOKE_URL=https://<app domain> pnpm smoke`, with the `SEED_*` values from step 2.6. It checks health, web app, headers, sign-in, cookie flags, roles and sign-out, and changes no warehouse data.
- [ ] `DEMO_URL=https://<app domain> pnpm demo:setup`, then `pnpm demo:walkthrough` with the same `DEMO_URL`. Run these **only on a new demo database**: they create synthetic records that are never deleted. Both refuse a warehouse that already has data.
- [ ] Sign in as manager on a desktop and as worker on a phone, and open one task.
- [ ] **Data API closed.** In the Supabase API settings, `wms` must not be an exposed schema. `curl "https://$REF.supabase.co/rest/v1/skus" -H "apikey: <publishable key>" -H "Accept-Profile: wms"` must return an error.
- [ ] **Proxy setting.** Enter a wrong password ten times from one network until you get "too many attempts". Signing in from another network, such as mobile data, must still work. If it does not, the hop count is wrong.
- [ ] **Restart.** Redeploy once; the session and data must survive.
- [ ] Record the date, commit and results in [TEST_PLAN.md](TEST_PLAN.md) §8.

## 5. Later releases and rollback
- Order: back up, run `pnpm db:migrate` (step 2.5), then deploy by hand. This release has eight migrations in total and is the first one to be deployed.
- Back up before every migration, in the terminal from section 2. Keep the file private; it contains password hashes:

  ```sh
  PGPASSWORD="$WMS_MIGRATOR_PASSWORD" pg_dump "postgres://wms_migrator.$REF@$HOST:5432/postgres" --schema=wms --format=custom --file="wms-$(date +%Y%m%d-%H%M).dump"
  ```
  Use the owner role as shown: the administrator may not be allowed to read these tables. To restore, run `provision-managed.sql` on the new database, then `pg_restore --exit-on-error --single-transaction` as `wms_migrator`. ⚠ Rehearsed on 2026-12-15 between two local databases only.
- To roll back the app, redeploy the previous Railway deployment. This is safe only if the older version works with the current schema.
- Do not revert migrations on a database with data; stock history is append-only. To undo a release completely, restore the dump into a **new** database and point the app to it. Work done after the dump is lost.
- **Assessment staging data:** to recover the demonstration data, follow the [controlled recovery procedure](DEMO_DATA_RECOVERY.md). It never resets the live database.
- Railway calls the health address only during a deployment. For continuous checks, point an outside monitor at `/api/v1/health`.

## 6. What the local rehearsal proves
`pnpm test:image` builds the image and runs it in production mode against a disposable PostgreSQL that accepts only TLS, with a private certificate authority. It checks that an untrusted certificate is refused, migrates twice, seeds, runs the smoke test, the demo setup and the walkthrough, and stops the app with SIGTERM. It does not prove anything about Supabase's roles, its pooler, Railway's proxy or HTTPS.
