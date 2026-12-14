# Warehouse Management System

An end-to-end Warehouse Management System (WMS), built as an engineering assessment.

> **Status (2026-12-15):** one integrated release candidate, validated locally ([handoff](docs/RELEASE_INTEGRATION_HANDOFF.md), [acceptance matrix](docs/P0_ACCEPTANCE_MATRIX.md)). Independent revalidation of the last corrections is pending. Nothing is deployed.

## What it does
**Managers** (desktop) set up zones, locations and products, plan deliveries and orders, assign work, resolve exceptions and see forecasts, staffing, cost estimates and advice. **Workers** (phone) follow a task queue and confirm each step by scanning or typing.

- **Inbound:** expected deliveries, partial receipts, inspection (accept, hold, reject) and directed storage by temperature, hazard, capacity and weight rules.
- **Outbound:** complete-order reservation by earliest expiry, then pick, pack, stage and dispatch. Goods picked for a cancelled order must be scanned back before they are available again.
- **Stock you can explain:** quantities change only through recorded movements, each with a person, time and reason.
- **Safe under pressure:** simultaneous requests cannot oversell stock or space, and a repeated request is applied once.
- **Planning:** demand forecast, shortages, workforce gap, stock and loss values, and advice linked to the screen that fixes the problem.

See it in ten minutes: [docs/DEMO.md](docs/DEMO.md).

## What this repository is
Both the product and the evidence of how AI was used to learn an unfamiliar domain and build a solution. Several AI tools contribute and do not share chat history, so **the docs in this repo are the shared source of truth.**

## Start here
| Doc | Purpose |
|---|---|
| [AGENTS.md](AGENTS.md) / [CLAUDE.md](CLAUDE.md) | Instructions for AI agents |
| [docs/PROJECT_BRIEF.md](docs/PROJECT_BRIEF.md) | Objectives, deadline, deliverables |
| [docs/RELEASE_INTEGRATION_HANDOFF.md](docs/RELEASE_INTEGRATION_HANDOFF.md) | Current state, review findings, limits and owner actions |
| [docs/FINAL_HANDOFF.md](docs/FINAL_HANDOFF.md) | Open policy questions and the earlier handoff |
| [docs/DEMO.md](docs/DEMO.md) | Demo walkthrough |
| [docs/P0_ACCEPTANCE_MATRIX.md](docs/P0_ACCEPTANCE_MATRIX.md) | P0 acceptance status, with evidence |
| [docs/reviews/FINAL_ACCEPTANCE_REVIEW_CLAUDE.md](docs/reviews/FINAL_ACCEPTANCE_REVIEW_CLAUDE.md) / [remediation](docs/FINAL_ACCEPTANCE_REMEDIATION.md) | Final review and fixes |
| [docs/AI_CASE_STUDY.md](docs/AI_CASE_STUDY.md) | How AI was used |
| [docs/PROGRESS.md](docs/PROGRESS.md) | Detailed history by slice |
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
docker compose up -d db         # creates roles and app/test/demo databases, including two demo-isolation test DBs
pnpm install --frozen-lockfile
pnpm db:migrate                 # as wms_migrator; rerunning is a no-op
pnpm db:seed                    # synthetic DEMO warehouse + manager/worker from SEED_* (no inventory)
pnpm dev                        # API http://localhost:3000, web http://localhost:5173
```
Sign in at http://localhost:5173 with `SEED_MANAGER_USERNAME` / `SEED_MANAGER_PASSWORD`, which opens the manager workspace, or with the worker account, which opens the worker workspace. This warehouse is empty; for a filled one, use `pnpm demo`.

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
| `pnpm demo` / `pnpm demo:walkthrough` | Reset, fill and serve the disposable `wms_demo` database (run `pnpm build` first) / run and check the demo scenario ([guide](docs/DEMO.md)) |
| `pnpm smoke` | Read-only check of a running deployment: `SMOKE_URL=https://… pnpm smoke` |
| `pnpm test:image` | Builds the production image and tests it against a disposable TLS database. Needs Docker and port 3300 (`REHEARSAL_PORT`) |
| `pnpm test:provisioning` | Simulated managed-host provisioning check in disposable Docker containers (`infra/db/managed-sim.sh`; needs Docker, not `.env` databases) |

The test helpers require local `_test` / `_e2e` targets. Demo-isolation regressions additionally require the dedicated `*_test_demo` URLs in `.env.example`, never the interactive demo database. Fresh Compose/CI instances provision them; existing test instances need `wms_isolation_test_demo` and `wms_sentinel_test_demo` provisioned on their own test server. Integration tests rebuild/truncate only their configured disposable schemas.

### Layout
```
apps/api           Express 5 API, TypeORM data source, migrations/, CLIs (src/db/cli), tests/
apps/web           React SPA (Vite, Tailwind, TanStack Query): login, manager and worker shells
packages/contracts Zod request/response schemas shared by API and web
apps/api/scripts   Demo and smoke-test commands
infra/db           Role/database provisioning: provision.sql (superuser: Docker, CI), provision-managed.sql
                   (managed host), verify-provisioning.sql (read-only check), managed-sim.sh (simulation)
Dockerfile         Production image; infra/image-rehearsal.sh tests it locally
tests/e2e          Playwright end-to-end tests
```

### Security behaviour to know
- Sessions use an opaque `HttpOnly`, `SameSite=Lax` cookie (`Secure` when `NODE_ENV=production`). The database stores only a SHA-256 hash of each session token.
- Every request under `/api` other than GET, HEAD and OPTIONS must send an `Origin` header that exactly matches one of `APP_ORIGINS`. Non-browser clients such as curl must set it themselves.
- Failed sign-ins are rate-limited per client IP. `X-Forwarded-For` is ignored unless `TRUST_PROXY` is set.
- Business commands require a UUID `Idempotency-Key` header. Repeating a request with the same key and payload returns the stored result without executing it again; a different request under a used key gets 409. `GET /api/v1/warehouses/:warehouseId/operations/:key` returns the caller's own stored result. A 503 means retry the same request with the same key.
- At runtime, the API connects as `wms_runtime`. That role cannot update or delete `operations` or `audit_events`, and database triggers block those changes for every role.

### Hosted deployment
Railway and Supabase are the approved targets. Nothing has been deployed. Follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Known limitations
- An order whose goods left incompletely, or could not be identified, stays blocked. The final treatment needs an owner decision ([D-036](docs/DECISIONS.md)).
- Damaged stock can leave only as a recorded loss, and restricted stock cannot be inspected back to available.
- Only the assigned worker can acknowledge a cancellation stop.
- Users and roles come from the seed. There is no user-management screen.
- Selection lists show at most 200 entries (the order list itself is paged), and the order list makes several queries per order. Reservation slows as order history grows. There are no performance targets in P0.
- Not tested: hosted environments, scanner hardware, browsers other than Chromium, and load.
