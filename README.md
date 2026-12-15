# Warehouse Management System

A working warehouse management system, from expected delivery to dispatched order. It was built with AI tools as an engineering assessment, by a backend engineer who had never worked in warehousing.

## Start here (assessment, 16 December 2026)

This README is the single entry point for the assessment.

| | |
|---|---|
| **Application candidate** | **`c2260222741a182ebdd13d91cd148ee7cc3e707e`** on branch `claude/visual-wms`. Later commits on that branch change only documents. It is **not merged** into `main` (PR #8 is open) |
| Release status | **Not accepted for release.** RV-02 is an open release blocker; the functional corrections have no independent acceptance yet. **Not production-ready** |
| Visual interface | Independently reviewed by Codex: **PASS WITH LIMITATIONS** ([report](docs/reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md)). This is not full accessibility compliance |
| Scope | All P0 requirements are built. The warehouse's name and time zone are set at installation only (FR-001, accepted limitation) |
| Tests (author) | 253 unit, 336 integration and 65 browser tests pass. All 24 approved acceptance tests pass |
| Hosting | **Assessment staging only** (owner-reported, 2026-12-15): frontend and backend on Railway, database on Supabase PostgreSQL, from `claude/visual-wms` at `c226022`, with **synthetic data only**. Not a production release. See [Deployment](#deployment) |

1. **Set up and run:** [Run the demo](#run-the-demo). Check out the candidate's branch (`git checkout claude/visual-wms`). One command resets a separate `*_demo` database, loads synthetic data and serves the app at http://localhost:3200.
2. **Sign in:** the manager app is at `/manager`, the worker app at `/worker`. The users are `manager` and `worker`. Their passwords are whatever you set as `SEED_MANAGER_PASSWORD` and `SEED_WORKER_PASSWORD` in your local `.env` before `pnpm demo` (copied from `.env.example`; choose your own). No credentials are published here. Use two browser profiles, or a private window, so both stay signed in.
3. **What to try:** the [workflows](#workflows) below, guided step by step in the [15-minute demo](docs/DEMO.md) or the [12-minute visual tour](docs/VISUAL_DEMO.md).
4. **What does not work yet:** [known limitations](#known-limitations). Blockers, decisions and next steps: [final delivery](docs/FINAL_DELIVERY.md) and [release gate](docs/RELEASE_GATE.md).
5. **How AI was used:** [AI case study](docs/AI_CASE_STUDY.md).

[Product](#product) · [Run the demo](#run-the-demo) · [Architecture](#architecture) · [Testing](#testing) · [Limitations](#known-limitations) · [Deployment](#deployment) · [Development](#development) · [Documents](#documents)

## Product

The system answers one question at any moment: **what stock is where, in what condition, and promised to whom?** It covers one warehouse with ambient, chilled and chemical storage, batches, expiry dates, and unit and weight limits.

### Managers work on a desktop
They set up storage and products, plan deliveries and orders, assign work, resolve exceptions and plan ahead. The control tower shows each zone and what needs attention first. The floor plan, a schematic and not a measured drawing, opens every location as a 2D plan, a table or a 3D view of the racks ([D-046](docs/DECISIONS.md)).

![Control tower: warehouse by zone, the list of what needs attention, and the stock position](docs/design/evidence/final-control-tower.jpg)

![Floor plan: zones and locations, coloured by how full they are](docs/design/evidence/demo-02-floor-plan.jpg)

![3D floor plan: zones, aisles, racks and levels of the demo warehouse, coloured by how full each location is](docs/screenshots/ux03/after/3d-demo-overview.jpg)

### Workers work on a phone
They follow their own task list and confirm each step by scanning or typing. A wrong location or item is refused. If the connection drops, the same confirmation can be sent again without counting twice.

<img src="docs/screenshots/release/worker-task.png" alt="Worker receiving task on a phone: location, units remaining and scan fields" width="280">

### Workflows

| Workflow | What happens |
|---|---|
| **Inbound** | Receive in parts → inspect (accept, hold or reject) → put away. The app offers only locations with the right storage type, space and weight limit |
| **Outbound** | Reserve the whole order or nothing, earliest expiry first → pick → pack → stage → dispatch. Stock falls only at dispatch |
| **Cancellation** | Picked goods must be scanned back or recorded as lost before the order counts as cancelled |
| **Exceptions** | A short pick freezes the stock until someone checks. The system never assumes a loss |
| **Planning** | Demand forecast, shortages, staffing gap, cost estimates and advice. Each piece of advice links to the screen where a person can act |

![Planning: recommendations with the calculation behind each one](docs/screenshots/release/manager-planning.png)

## Run the demo

You need **Node.js 24.24.0**, **Docker** with Compose, and ports 5432 and 3200 free.

```sh
corepack enable                   # provides the pinned pnpm 10.34.10
cp .env.example .env              # the example passwords work for a local demo
docker compose up -d --wait db    # PostgreSQL 17, reachable from this machine only
pnpm install --frozen-lockfile
pnpm build
pnpm demo                         # resets the demo database, fills it and starts the app
```

Open http://localhost:3200 and sign in as `manager` or `worker`. The passwords are `SEED_MANAGER_PASSWORD` and `SEED_WORKER_PASSWORD` in `.env`. All data is synthetic.

- **Guided demo:** [12 minutes on the visual screens](docs/VISUAL_DEMO.md), or [15 and 30 minutes on the workflows](docs/DEMO.md), with the expected result of each step.
- **Automatic check:** `pnpm demo:walkthrough` in a second terminal runs a full scenario and checks every figure. It uses up the demo data, so restart `pnpm demo` afterwards.
- **Port in use?** Change `WMS_DB_PORT` and the port in every database URL, or `DEMO_PORT`, in `.env`.

## Architecture

```mermaid
flowchart LR
  M[Manager, desktop] --> W[React web app]
  K[Worker, phone] --> W
  W -->|REST, same origin| A[Express API]
  A -->|one transaction per action| D[(PostgreSQL)]
```

One application serves the API and the web app. The code is split into modules such as inventory, inbound, orders, recovery and planning.

| Choice | Why |
|---|---|
| TypeScript everywhere, with shared Zod schemas | Server and browser check the same request and response shapes |
| PostgreSQL 17, mostly explicit SQL through TypeORM | Constraints, locks and permissions in the database protect the stock figures |
| Express, React, Vite, TanStack Query, Tailwind | Well known and quick to build with |
| One application, not microservices | Stock, task and audit changes must succeed or fail together |

### Decisions that matter most

| Decision | Benefit | Cost |
|---|---|---|
| Stock changes only through recorded movements. The database refuses direct edits ([D-019](docs/DECISIONS.md)) | Every unit can be explained | Mistakes are corrected with a new entry, never by editing |
| Business actions in one warehouse run one at a time ([D-016](docs/DECISIONS.md)) | No overselling of stock or space | Limits throughput |
| Every action carries a key, and a repeat returns the first result ([D-024](docs/DECISIONS.md)) | Safe to retry on poor Wi-Fi | Screens must keep unfinished actions |
| Uncertain work is blocked and shown, never guessed ([D-022](docs/DECISIONS.md)) | No false stock figures | A person must resolve it |
| Planning only advises ([D-027](docs/DECISIONS.md)) | It cannot damage stock | Nothing is reordered automatically |

More: [architecture](docs/ARCHITECTURE.md) · [all decisions](docs/DECISIONS.md) · [domain knowledge](docs/DOMAIN.md)

## Testing

| Check | Result on the final candidate (`c226022`) |
|---|---|
| Unit | 253 passed |
| Integration, against a real PostgreSQL | 336 passed. Includes simultaneous requests, repeated requests, failures midway and permissions |
| Browser, Chromium | 65 passed. Includes lost answers, reloads, several tabs, phone layout and more than 200 locations |
| Figures on the screens against separate SQL | Over 9,700 compared in two warehouses, 0 different |
| Database permissions, simulated managed host | 100 checks passed |
| Production image with a TLS database | Passed |
| GitHub Actions, from a clean checkout | Passed (the image test is not part of it) |

The tests were written and run by the agents that built the system. Reviews by the other agent found serious defects that passing tests had missed. The [requirements audit](docs/REQUIREMENTS_AUDIT.md) shows, for each requirement, what is proven and what is not. Full record: [test plan](docs/TEST_PLAN.md).

## Known limitations

**Open**
- **RV-02 blocks the release:** a command retried after another manager signed in could be applied twice. The author's correction and its tests are in the code, but the independent check has not accepted it.
- The corrections UX-01 to UX-04 and RV-01 to RV-04 wait for that check ([checklist](docs/CODEX_ACCEPTANCE_CHECKLIST.md), [details](docs/RELEASE_INTEGRATION_HANDOFF.md#review-findings)).
- The visual interface passed Codex's independent visual review **with limitations** ([report](docs/reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md)). Still open: floor-plan tile borders have too little contrast (FVA-01), the zone capacity labels are ambiguous (FVA-02), and a large floor plan is hard to use (FVA-03). This is not a claim of full accessibility compliance.
- The owner approved the floor plan (FR-030) and the visual direction (D-040, first proposed as "D-039") on 2026-12-15.
- If goods leave incompletely or cannot be identified, the order stays blocked. The owner accepted this as a submission limitation. How such an order should end is still undecided ([D-036](docs/DECISIONS.md)).
- The owner chose manual reconciliation of uncertain inventory operations as the design direction ([D-041](docs/DECISIONS.md)). It is **not implemented**, and it does not resolve RV-02.
- The follow-up [assessment](docs/RELEASE_SAFETY_01_ASSESSMENT.md) is a proposal only. Nothing in it is implemented:
  - **D-042:** a command key is applied at most once per warehouse. Accepted in principle, implementation deferred.
  - **D-043:** no browser-only *Discard* of an uncertain command. Approved as a direction. The *Discard* button is still in the app.
  - The requirement for this behaviour (NFR-009) is recorded as **proposed**.

**By design in this release**
- Workers pick directly from storage. There is no replenishment, partial shipment, cycle count or minimum shelf life.
- There is no automation or chat assistant. The 3D floor plan is a logical schematic built from zones, aisles, racks and levels; stored 3D coordinates of locations are not used. It needs WebGL, and without a graphics processor it is slow for large warehouses.
- Users and the warehouse's own settings come from the installation command, not from a screen.
- Damaged stock can leave only as a recorded loss. Stock marked *restricted* cannot be released again.
- Only the assigned worker can confirm that a cancelled pick has stopped.

**Scale**
- Product lists offer at most 200 products. Location and stock lists are complete up to 2,000 entries and say when there are more. The order list has pages.
- Planning, adjustments and the floor plan table become very long with hundreds of locations ([quality report](docs/VISUAL_QA_REPORT.md)).
- Adjustment times are entered in the time zone of the device, not of the warehouse.
- Reservation slows as the order history grows, and the order list makes several queries per order.

**Never tested:** production hosting with real data (only the assessment staging exists, and its hosted checks are not yet recorded in the repository), scanner hardware, screen readers, browsers other than Chromium, load, and use by warehouse staff. A written comparison with commercial products was planned but not done.

## Deployment

**Assessment staging only (owner-reported, 2026-12-15).**
- **Where it runs:** the frontend and backend run on Railway. The database is Supabase PostgreSQL, and its provisioning succeeded.
- **What it runs:** branch `claude/visual-wms` with application baseline `c226022`, and **synthetic assessment data only**. No hosted URL or credentials are published here.
- **Not a release.** RV-02 is open, nothing is merged into `main`, and real warehouse data must not be used.
- **Not yet recorded:** the results of the individual hosted checks (smoke test, TLS, proxy, backup).
- **Locally:** the image, the database setup, and a dump and restore were rehearsed. See the [release gate](docs/RELEASE_GATE.md) §2 and §7.

- [Deployment guide](docs/DEPLOYMENT.md): a checklist, the steps, and the checks to run afterwards.
- [Readiness audit](docs/DEPLOYMENT_READINESS.md): ready for a first demo deployment by a careful operator, **not for real warehouse data**.

## Development

```sh
pnpm db:migrate    # after the demo steps above; safe to repeat
pnpm db:seed       # an empty warehouse with a manager and a worker
pnpm dev           # API on http://localhost:3000, web app on http://localhost:5173
```

| Command | What it does |
|---|---|
| `pnpm lint` / `pnpm typecheck` | ESLint / TypeScript across all packages |
| `pnpm test` | Unit tests, no database |
| `pnpm test:integration` | API tests against the local `wms_test` database |
| `pnpm test:e2e` | Browser tests. Run `pnpm build` first, and once `pnpm exec playwright install chromium` |
| `pnpm test:provisioning` | Simulated managed-host database setup, in Docker |
| `pnpm test:image` | Builds and tests the production image, in Docker. Uses port 3300 (`REHEARSAL_PORT`) |
| `pnpm start` | Runs the built app |
| `pnpm smoke` | Read-only check of a running site: `SMOKE_URL=https://… pnpm smoke` |

```
apps/api            Express API, migrations, demo and smoke scripts, tests
apps/web            React app: manager and worker screens
packages/contracts  Zod schemas shared by both
infra               Database roles and permissions, image rehearsal
tests/e2e           Playwright browser tests
```

**Settings**
- `.env` is ignored by git. Each database password appears twice: as `WMS_*_PASSWORD` and inside the URLs. Both must match.
- Database roles are created only with a new Docker volume. To change their passwords later, run `docker compose down -v`, **which deletes all local data**.
- The Compose project is named `wms`, so all checkouts of this repository on one machine share one database.
- Tests rebuild their own local databases, whose names must end in `_test`, `_e2e` or `_test_demo`. Volumes from before this release lack the two `_test_demo` databases.

**Security behaviour**
- Passwords are hashed with Argon2id. Sessions use an `HttpOnly` cookie, and the database stores only a hash of the token.
- Requests that change data must come from an address in `APP_ORIGINS`. Clients such as curl must send the `Origin` header themselves.
- Business actions need a UUID in the `Idempotency-Key` header. After a 503, send the same request with the same key.
- Roles are checked on the server. The app's database role cannot change or delete the audit history.
- Failed sign-ins are limited per address. Set `TRUST_PROXY` behind a proxy.

## Documents

| For | Read |
|---|---|
| How AI was used | [Case study](docs/AI_CASE_STUDY.md) · [journal](docs/AI_JOURNAL.md) · [agent rules](AGENTS.md) |
| What was asked and what was built | [Brief](docs/PROJECT_BRIEF.md) · [requirements](docs/REQUIREMENTS.md) · [requirements audit](docs/REQUIREMENTS_AUDIT.md) · [acceptance matrix](docs/P0_ACCEPTANCE_MATRIX.md) |
| Where it stands | [Final delivery](docs/FINAL_DELIVERY.md) · [visual quality report](docs/VISUAL_QA_REPORT.md) |
| Reviews | [Review reports](docs/reviews/) · [release handoff](docs/RELEASE_INTEGRATION_HANDOFF.md) |
| What comes next | [Backend quality plan](docs/BACKEND_QUALITY_PLAN.md) · [progress](docs/PROGRESS.md) · [open policy questions](docs/FINAL_HANDOFF.md) |

Several AI tools worked on this project without a shared chat history. The documents in this repository were their shared memory.
