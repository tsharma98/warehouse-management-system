# Warehouse Management System

An end-to-end Warehouse Management System (WMS), built as an engineering assessment.

> **Status: FOUNDATION-001 implemented; independent review FAILED, remediation (FIX-001) awaiting re-validation.** The application skeleton covers sign-in, roles, health checks, database roles and migrations, and append-only history tables. It contains **no inventory features yet**. Codex's review of candidate `522dbca` found four defects. They are fixed on the branch, but the fixes are not yet independently re-validated (see the [disposition](docs/FOUNDATION_001_REVIEW_DISPOSITION.md)). Hosted validation is pending, and nothing has been deployed. See [docs/PROGRESS.md](docs/PROGRESS.md).

## What this repository is
Both the product and the evidence of how AI was used to learn an unfamiliar domain and build a solution. Several AI tools contribute and do not share chat history, so **the docs in this repo are the shared source of truth.**

## Start here
| Doc | Purpose |
|---|---|
| [AGENTS.md](AGENTS.md) / [CLAUDE.md](CLAUDE.md) | Instructions for AI agents |
| [docs/PROJECT_BRIEF.md](docs/PROJECT_BRIEF.md) | Objectives, deadline, deliverables |
| [docs/PROGRESS.md](docs/PROGRESS.md) | Current state and next actions |
| [docs/DOMAIN.md](docs/DOMAIN.md) | Warehouse domain knowledge |
| [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) | Requirements |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Architecture |
| [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) | Implementation tasks and parallel-work rules |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Decision log |
| [docs/TEST_PLAN.md](docs/TEST_PLAN.md) | Test plan and results |
| [docs/AI_JOURNAL.md](docs/AI_JOURNAL.md) | AI-assisted learning journal |

## Local development

### Prerequisites
- **Node.js 24.24.0** (see `.nvmrc`; `engine-strict` rejects other majors). With nvm: `nvm install && nvm use`.
- **pnpm 10.34.10** through Corepack: `corepack enable` (the version is pinned in `package.json`).
- **Docker** with Compose, for the local PostgreSQL 17 database.

### First run
```sh
cp .env.example .env            # then replace every change-me-* value (see below)
docker compose up -d db         # creates roles wms_migrator / wms_runtime and DBs wms, wms_test, wms_e2e
pnpm install --frozen-lockfile
pnpm db:migrate                 # as wms_migrator; rerunning is a no-op
pnpm db:seed                    # synthetic DEMO warehouse + manager/worker from SEED_* (no inventory)
pnpm dev                        # API http://localhost:3000, web http://localhost:5173
```
Sign in at http://localhost:5173 with `SEED_MANAGER_USERNAME` / `SEED_MANAGER_PASSWORD`, which opens the manager workspace, or with the worker account, which opens the worker workspace.

**Passwords.** `.env` is git-ignored. The values must agree in two places:
- `WMS_MIGRATOR_PASSWORD` and `WMS_RUNTIME_PASSWORD` must match the passwords inside every `*DATABASE_URL`.
- Seed passwords must be at least 12 characters.

`openssl rand -hex 24` makes URL-safe values. Database roles are created only when the Docker volume is first initialised. If you change passwords later, run `docker compose down -v`, which deletes local data.

The Compose project and volume are named `wms`, so all checkouts of this repo share one local database.

### Scripts
| Command | What it does |
|---|---|
| `pnpm dev` | API (tsx watch) and Vite dev server; `/api` is proxied to the API |
| `pnpm build` | Builds contracts, API (`apps/api/dist`) and SPA (`apps/web/dist`) |
| `pnpm start` | Runs the built API, which also serves the built SPA on the same origin |
| `pnpm lint` / `pnpm typecheck` | ESLint (type-aware) / `tsc` across all packages |
| `pnpm test` | Unit tests (no database) |
| `pnpm test:integration` | API + real PostgreSQL tests against `TEST_*` URLs (`wms_test`) |
| `pnpm test:e2e` | Playwright against the production build and `E2E_*` URLs (`wms_e2e`). Run `pnpm build` first; first time: `pnpm exec playwright install chromium` |
| `pnpm db:migrate` / `pnpm db:seed` | Apply migrations (owner role) / upsert the synthetic demo data (runtime role) |
| `pnpm test:provisioning` | Simulated managed-host provisioning check in disposable Docker containers (`infra/db/managed-sim.sh`; needs Docker, not `.env` databases) |

The test helpers refuse to run unless the database name ends in `_test` / `_e2e` and the host is local. Each integration run drops and re-migrates the `wms` schema of its database, and tests truncate it between cases.

### Layout
```
apps/api           Express 5 API, TypeORM data source, migrations/, CLIs (src/db/cli), tests/
apps/web           React SPA (Vite, Tailwind, TanStack Query): login, manager and worker shells
packages/contracts Zod request/response schemas shared by API and web
infra/db           Role/database provisioning: provision.sql (superuser: Docker, CI), provision-managed.sql
                   (managed host), verify-provisioning.sql (read-only check), managed-sim.sh (simulation)
tests/e2e          Playwright end-to-end tests
```

### Security behaviour to know
- Sessions use an opaque `HttpOnly`, `SameSite=Lax` cookie (`Secure` when `NODE_ENV=production`). The database stores only a SHA-256 hash of each session token.
- Every request under `/api` other than GET, HEAD and OPTIONS must send an `Origin` header that exactly matches one of `APP_ORIGINS`. Non-browser clients such as curl must set it themselves.
- Failed sign-ins are rate-limited per client IP. `X-Forwarded-For` is ignored unless `TRUST_PROXY` is set.
- Business commands require a UUID `Idempotency-Key` header. Repeating a request with the same key and payload returns the stored result without executing it again; a different request under a used key gets 409. `GET /api/v1/warehouses/:warehouseId/operations/:key` returns the caller's own stored result. A 503 means retry the same request with the same key.
- At runtime, the API connects as `wms_runtime`. That role cannot update or delete `operations` or `audit_events`, and database triggers block those changes for every role.

### Hosted deployment (not yet verified)
Railway (app) and Supabase (PostgreSQL) are the accepted targets (D-016). **Nothing has been deployed or tested there.** The steps below are the intended setup, to be confirmed by the hosted smoke test:
- Build `pnpm install --frozen-lockfile && pnpm build`, then start `pnpm start`. Before each release, run migrations with `pnpm --filter @wms/api db:migrate:dist` using `MIGRATION_DATABASE_URL`.
- Set `NODE_ENV=production`, `DATABASE_SSL=verify-full` (plus `DATABASE_SSL_CA` if the provider's CA is not publicly trusted), `APP_ORIGINS=https://<app-host>` and `TRUST_PROXY=1`. Provide every secret through the host's secret settings, never the repository.
- On Supabase, connect to the project database as its administrator and run `psql "$ADMIN_URL" -X -f infra/db/provision-managed.sql` with `WMS_MIGRATOR_PASSWORD` and `WMS_RUNTIME_PASSWORD` set in the environment. Do not use `provision.sql` there: it needs a superuser. The managed recipe creates both roles with restrictive attributes, grants `CONNECT` and `CREATE` on that database to `wms_migrator` and `CONNECT` to `wms_runtime`, and ends with `infra/db/verify-provisioning.sql`, which fails on any excess attribute, membership or privilege. It has been validated only against a **simulated** non-superuser administrator (`pnpm test:provisioning`), not against Supabase.
- `db:migrate` creates the private `wms` schema, and the migration revokes access to it from Supabase's `anon`, `authenticated` and `service_role` roles. Run `verify-provisioning.sql` again after migrating, and review its advisories (PUBLIC privileges on the shared database, other tables `wms_runtime` can reach).


Operational outbound/recovery: managers open **Orders**, select an allocated order, choose packing/assignee and release it. Assigned workers explicitly start and scan pick, pack, stage and dispatch tasks; managers create the next tasks from the selected order. Use **Refresh order** after another actor's work. Cancellation requires verified stop acknowledgement and physical recovery before stock is returned. Lost responses offer **Retry same request** or status lookup; repeat the confirmation only. API, evidence and unresolved abnormal-departure policy: [OUTBOUND + RECOVERY handoff](docs/OUTBOUND_RECOVERY_HANDOFF.md).
