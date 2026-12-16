# Extended candidate — owner commands (2026-12-16)

Combined inputs: automation `17b0d2e65181f914f5736278e15aba1074e1aa1d` + rich data `930bb2dad2ed52241fc42c49a377ffbf784339e2`. Source branches and assessment preserved. No hosted command was executed by Codex. Use the exact pushed SHA in the delivery message. The optional automation seed extension is excluded.

## 1. Checkout and migrations

Use Node 24.24.0 / pnpm 10.34.10. Open **bash** for the prompt syntax below. Read secrets yourself; do not send them to an agent. Take a database backup first. The target must already have the eight assessment migrations and the existing WMS roles.

```bash
git fetch origin feature/assessment-extended-demo
git worktree add --detach ../wms-owner-extended origin/feature/assessment-extended-demo
cd ../wms-owner-extended
git rev-parse HEAD # must match the delivered SHA
corepack pnpm install --frozen-lockfile
corepack pnpm build
read -r -s -p 'wms_migrator database URL: ' MIGRATION_DATABASE_URL
printf '\n'
export MIGRATION_DATABASE_URL
export DATABASE_SSL=verify-full
read -r -p 'Provider PostgreSQL CA PEM path: ' WMS_CA_FILE
export DATABASE_SSL_CA="$(cat "$WMS_CA_FILE")"
corepack pnpm db:migrate
corepack pnpm db:migrate # no pending migrations
unset MIGRATION_DATABASE_URL
```

URLs use the provider's direct/session connection with custom role `wms_migrator`; omit URL TLS query options because this app configures TLS separately. Expected additions, in order: **AutoAssignment1797811200001**, **Replenishment1797897600000**. Ten total. No backfill/seed/reset is part of migration. Defaults remain MANUAL/DIRECT and workers unavailable. The CLI applies pending migrations atomically.

## 2. Railway deployment

Choose the intended extended-demo service/environment; preserve the frozen assessment service if it must remain available. Configure repository-root Dockerfile, its existing CMD, healthcheck `/api/v1/health`, and runtime variables: `NODE_ENV=production`, `DATABASE_URL` = **wms_runtime** URL, `DATABASE_SSL=verify-full`, provider `DATABASE_SSL_CA`, exact HTTPS `APP_ORIGINS`, and correct trusted proxy setting (`1` only for a single trusted proxy). Use Railway's PORT. Do not store migrator or populate passwords in the long-running service.

From the exact detached checkout above (no implementation edits):

```bash
railway login
railway link # explicitly choose project, environment, extended-demo service
railway status # verify the selected target
railway up --message "assessment-extended-demo $(git rev-parse HEAD)"
read -r -p 'Deployed HTTPS origin, no trailing slash: ' POPULATE_URL
export POPULATE_URL
curl --fail "$POPULATE_URL/api/v1/health"
```

`railway up` uploads this checkout and builds the Dockerfile; it does not change the source branch. [CLI reference](https://docs.railway.com/cli/up), [Dockerfile reference](https://docs.railway.com/builds/dockerfiles). Inspect the deployment build logs and HTTPS page before seeding. Railway account/service access remains the owner's responsibility.

## 3. Populate FC01 without resetting existing data

Run from this source checkout on your computer, **not `pnpm demo`** and not the minimal production container. The new `--existing-database` operator mode requires explicit origin confirmation, verified remote DB TLS and `wms_runtime`. It provisions only missing FC01 users, then matches the API's warehouse ID to that database before operational commands. Existing accounts retain passwords. Re-runs replay/skip fixture commands; another warehouse is not populated or reset.

```bash
read -r -s -p 'wms_runtime URL for the SAME deployed database: ' POPULATE_DATABASE_URL
printf '\n'
read -r -s -p 'New FC01 manager password (12+ chars): ' POPULATE_MANAGER_PASSWORD
printf '\n'
read -r -s -p 'New FC01 worker password (12+ chars): ' POPULATE_WORKER_PASSWORD
printf '\n'
export POPULATE_DATABASE_URL POPULATE_MANAGER_PASSWORD POPULATE_WORKER_PASSWORD
export POPULATE_CONFIRM="FC01@$POPULATE_URL"
corepack pnpm demo:populate --existing-database
# A repeat should apply 0 operational commands. Use the SAME account passwords.
unset POPULATE_DATABASE_URL
```

Keep `DATABASE_SSL=verify-full` and `DATABASE_SSL_CA` from step 1. Neither DEMO_DATABASE_URL nor a migrator credential is used in this explicit mode. Default `demo:populate` stays local-only. Seed **before** changing FC01's picking/assignment configuration; do not re-run the fixture to repair subsequent physical/operator activity.

## 4. Accounts and automation demonstration

At `$POPULATE_URL`: managers **fc.manager1 / fc.manager2** use your chosen `POPULATE_MANAGER_PASSWORD`; workers **fc.worker01 … fc.worker20** use `POPULATE_WORKER_PASSWORD`. There is no shared published password. FC01 is their sole warehouse. `fc.worker01` = Arjun Patil; `fc.worker07` = Deepak Yadav; `fc.worker19` = Manoj Tiwari has ready dispatch work. Baseline accounts/data remain separate.

As fc.manager1:

1. Locations → create an empty STORAGE `AUTO-PF-01` in zone FWD, unit capacity 30, no special capabilities/weight limit. Replenishment → make it a pick face. Choose `GRO-RICE-BAS-5K` only if Inventory/live plan shows enough available unclaimed reserve stock; otherwise use an ambient SKU with reserve stock.
2. Add its policy: min 5, max 20, enabled, demand enabled. Switch to DEDICATED explicitly. For the waiting-order example, leave threshold disabled initially.
3. Tasks → mark Arjun Patil (`fc.worker01`) and/or Deepak Yadav (`fc.worker07`) available, enter a manager reason, switch to AUTOMATIC. Existing assignments remain assigned. Other seed workers remain unavailable until explicitly enabled.
4. Create an order for 10 units of that SKU and Reserve. With the new face empty it waits, creates executable demand replenishment and automatically assigns it. Queue reasons explain stock/capacity/eligibility refusals. Refresh after commands to see final assignment.
5. Sign in as the named assignee; start the refill and scan its displayed source, SKU/batch and `AUTO-PF-01`; confirm the planned quantity. The order becomes RESERVED automatically. Manager explicitly releases picking to PCK-01 without an assignee; the executable picks are assigned automatically. Continue existing pack/stage/dispatch controls.
6. Threshold example: enable threshold on the same policy and Create planned work. Reserved physical units still occupy the face, so the live plan may legitimately bound the refill by remaining room. Complete/pick stock to free capacity. No stock moves merely from planning.
7. For no-eligible-worker behavior, mark all opted-in members unavailable and create new executable work; it remains queued with a reason. Manager manual assignment still works. Switch MANUAL/DIRECT for the baseline workflow; this does not cancel active work or reservations.

These are manager operations, not another seed profile. No qualification/shift scheduling is implied. Rollback after REPLENISHMENT records: prefer this application in MANUAL/DIRECT and reconcile active work. Baseline app-only rollback is unsafe; schema down refuses typed records. Full rollback requires a tested pre-migration restore and reconciliation of post-backup physical movements. Existing RV-02/oversized-order limitations remain documented.
