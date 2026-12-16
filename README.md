# Warehouse Management System

A working warehouse management system, from expected delivery to dispatched order, with a manager control tower, an interactive 3D floor plan and camera scanning on the worker's phone. It was built with AI tools as an engineering assessment, by a backend engineer who had never worked in warehousing.

> **Integration branch `feature/operational-automation` — not the assessment submission.** It combines dedicated picking and replenishment (REP-01 to REP-05, Claude Code) with automatic task assignment (AUTO-01/02, Codex) on top of the frozen submission `v1.0.0-assessment` (`f4fbd7d`). The submission, its tag and the hosted application are unchanged and remain the reference; nothing here is merged or deployed. With the defaults (**direct picking, manual assignment**) the application behaves as submitted. What it adds, how to demonstrate it locally (`pnpm demo` then `pnpm demo:automation`), its tests, limitations and the decisions awaiting the owner: [Operational automation handoff](docs/OPERATIONAL_AUTOMATION_HANDOFF.md). The rest of this README describes the submission.

## Start here (assessment, 16 December 2026)

| | |
|---|---|
| **Repository** | https://github.com/tsharma98/warehouse-management-system |
| **Submission branch** | `assessment/final`. Its application code is commit **`c0e8b48`** (`c0e8b48ed0281821625ba707d6332dc9ca0d2025`); later commits on the branch change only documents. Proposed tag: `v1.0.0-assessment` (not yet created). Details: [submission record](docs/SUBMISSION.md) |
| **Hosted application** | **https://mywarehouse.up.railway.app**. Managers and workers use the same address; the account decides which screens open |
| **Credentials** | Not published. The owner sends the evaluator the manager and worker sign-ins privately. See [Hosted application](#hosted-application) |
| **Status** | A complete assessment build on synthetic data. **Not production-ready.** One release blocker (RV-02) is open, and the latest functional corrections have no independent acceptance. See [Known limitations](#known-limitations) |

**Five-minute path:** open the hosted application, sign in as the manager, look at the control tower, open **Floor plan → 3D**, then sign in as the worker on a phone and scan a label with the camera. The [15-minute demo](docs/DEMO.md) guides every step.

[Product](#product) · [Hosted](#hosted-application) · [Screens](#screens) · [Architecture](#architecture) · [Run locally](#run-locally) · [Validation](#validation) · [Limitations](#known-limitations) · [How AI was used](#how-ai-was-used) · [Documents](#documents)

## Product

The system answers one question at any moment: **what stock is where, in what condition, and promised to whom?** It covers one warehouse with ambient, chilled and chemical storage, batches, expiry dates, and unit and weight limits.

**Assessment context.** The brief asked for an end-to-end WMS and for evidence of how AI was used to learn an unfamiliar domain, discover requirements, design, build and validate it ([project brief](docs/PROJECT_BRIEF.md)). The owner learned warehousing with ChatGPT through worked exercises, approved every business rule before coding, and directed two coding agents, Claude Code and Codex, that reviewed each other's work.

### What it does

| Area | What happens |
|---|---|
| **Setup** | Zones; locations with storage type, unit and weight limits, aisle, rack and level; products with batch and expiry rules |
| **Inbound** | Receive in parts → inspect (accept, hold or reject) → put away. Only locations with the right storage type, space and weight limit are offered. Unexpected goods are recorded, never silently added |
| **Outbound** | Reserve the whole order or nothing, earliest expiry first → pick → pack → stage → dispatch. Stock falls only at dispatch |
| **Cancellation** | Picked goods must be scanned back or recorded as lost before the order counts as cancelled |
| **Exceptions** | A short pick freezes the stock until someone checks. The system never assumes a loss |
| **Inventory** | Every change is a recorded movement; adjustments need a reason; the audit trail is append-only |
| **Planning** | Demand forecast, shortages, staffing gap, cost estimates and advice. Each piece of advice links to the screen where a person acts. Nothing is changed automatically |
| **Control tower** | Key figures; each zone with its units and the utilization of each of its locations; a ranked list of what needs attention |
| **Floor plan** | The same live data as a 2D plan, an interactive 3D view and a table, sharing one selection |
| **Worker phone** | The worker's own task list. Each step is confirmed by scanning with the camera or a scanner, or by typing. A wrong location or item is refused, and a lost answer can be resent without counting twice |

### Control tower and 3D floor plan

The control tower shows units per zone and, separately, how full each location is against its own limits. It never invents a zone percentage. The floor plan opens every location as a 2D plan, a table or a **3D view** (three.js with React Three Fiber, loaded only when opened). The 3D view is an **illustrative logical schematic**: it is laid out from the configured zones, aisles, racks and levels, not from a measured drawing. It colours locations by utilization, held stock, active work or one product. It supports zoom, pan, limited rotation and full keyboard use, and offers the 2D plan and the table when the browser cannot draw 3D ([D-046](docs/DECISIONS.md)).

### Camera scanning

Every scan field on the worker's phone has a camera button. ZXing decodes QR, Code 128, Code 39, EAN-13/8, UPC-A/E and Data Matrix on the device. A decoded code only fills that field, and nothing is sent until the worker confirms. A refused permission, a missing camera or an insecure page each explain themselves and leave typing available ([D-045](docs/DECISIONS.md)). Printable demo labels: `pnpm demo:labels` writes [docs/demo/demo-labels.html](docs/demo/demo-labels.html).

## Hosted application

| | |
|---|---|
| **Address** | https://mywarehouse.up.railway.app, for manager and worker alike |
| **Application** | One **Railway** service runs the application container ([Dockerfile](Dockerfile)), which serves the web app and the API from the same HTTPS address. The deployed web build is that of `c0e8b48` |
| **Database** | **Supabase** PostgreSQL, with separate owner, migration and runtime roles from [infra/db](infra/db). Migrations run from the operator's machine, so the owner password never reaches the app host ([deployment guide](docs/DEPLOYMENT.md)) |
| **Data** | **Synthetic assessment data only.** Not for real warehouse data |
| **Credentials** | Never committed. The owner gives the evaluator a manager and a worker account privately. Sign in as the manager in one browser and as the worker in another (a private window or a phone) so both stay signed in |
| **Who deployed it** | The owner, on 15 December 2026: first `c226022`; it now runs `c0e8b48`. The AI agents had no access to Railway or Supabase |

Checks recorded for the hosted site ([test plan](docs/TEST_PLAN.md#final-delivery-01--assessment-submission-2026-12-15)):
- **Owner-operated:** the full inbound-to-outbound lifecycle ran on the hosted site. Physical identified inventory reconciled to exactly **98 units**, and milk to exactly **26 units**. Camera scanning worked on the owner's smartphone. The redesigned control tower and the 3D view were approved there.
- **Read-only, by Claude Code:** the hosted page loads the exact content-hashed bundle that `c0e8b48` builds, and `/api/v1/health` answers `ok` on the same address.
- **Not recorded:** TLS, proxy and backup checks, load, and the scripted smoke test (it needs the hosted credentials).

## Screens

All screenshots are of the running application with synthetic data.

![Control tower: key figures, each zone with its units and per-location utilization, and the ranked attention list](docs/screenshots/ux03/r1/control-tower-1440.jpg)

![3D floor plan of the demo warehouse: the receiving zone with a selected location and its details beside the scene](docs/screenshots/ux03/after/demo-in-selected.jpg)

<details>
<summary>More: a 1,393-location warehouse in 3D, the 2D plan, planning, and the worker's phone</summary>

![3D floor plan of a generated warehouse with 1,393 locations, coloured by utilization](docs/screenshots/ux03/after/3d-large-1393-utilization.jpg)

![2D floor plan, kept beside the 3D view](docs/screenshots/ux03/after/2d-plan-retained.jpg)

![Planning: recommendations with the calculation behind each one](docs/screenshots/ux02/after/m-planning-1440.jpg)

<img src="docs/screenshots/ux02/after/w-receiving-390.jpg" alt="Worker receiving task on a phone: scan fields, each with a camera button" width="280"> <img src="docs/screenshots/ux02/after/w-camera-390.jpg" alt="The camera scanner open on the phone layout, fed by the browser test's synthetic camera" width="280">

The second phone image comes from an automated browser test, so the camera shows Chromium's synthetic test feed.
</details>

## Architecture

```mermaid
flowchart LR
  M[Manager, desktop] --> W[React web app]
  K[Worker, phone] --> W
  W -->|REST, same origin| A[Express API]
  A -->|one transaction per action| D[(PostgreSQL)]
```

One application serves the API and the web app. The code is split into modules: auth, warehouse, catalog, inventory, inbound, tasks, outbound, exceptions, planning, intelligence and audit ([architecture](docs/ARCHITECTURE.md)).

| Decision | Benefit | Cost |
|---|---|---|
| Stock changes only through recorded movements; the database refuses direct edits ([D-019](docs/DECISIONS.md)) | Every unit can be explained | Mistakes are corrected with a new entry, never by editing |
| Business actions in one warehouse run one at a time ([D-016](docs/DECISIONS.md)) | No overselling of stock or space | Limits throughput |
| Every action carries a key, and a repeat returns the first result ([D-024](docs/DECISIONS.md)) | Safe to retry on poor Wi-Fi | Screens must keep unfinished actions |
| Uncertain work is blocked and shown, never guessed ([D-022](docs/DECISIONS.md)) | No false stock figures | A person must resolve it |
| Planning only advises ([D-027](docs/DECISIONS.md)) | It cannot damage stock | Nothing is reordered automatically |
| The 3D view reads the same data as the 2D plan, through a pure layout function ([D-046](docs/DECISIONS.md)) | 2D, 3D and table cannot disagree | A schematic, not a measured floor plan |

### Technology

| Choice | Why |
|---|---|
| TypeScript everywhere, with shared Zod schemas | Server and browser check the same request and response shapes |
| PostgreSQL 17, mostly explicit SQL through TypeORM | Constraints, locks and database roles protect the stock figures |
| Express API; React 19 with Vite, TanStack Query and Tailwind | Well known and quick to build with. The browser never writes stock optimistically |
| One application, not microservices | Stock, task and audit changes must succeed or fail together |
| three.js 0.187 with React Three Fiber 9.8, without Drei | 3D is loaded only on demand; Drei would have added about 20 packages for little gain |
| ZXing for scanning | Works in iPhone Safari, which has no native barcode detector |
| Vitest, Playwright, GitHub Actions | Unit, PostgreSQL integration and browser tests on every push |
| Railway and Supabase | One container and managed PostgreSQL, enough for an assessment deployment ([D-018](docs/DECISIONS.md), [D-037](docs/DECISIONS.md)) |

## Run locally

You need **Node.js 24.24.0**, **Docker** with Compose, and ports 5432 and 3200 free (3000 and 5173 for development).

### 1. Set up once

```sh
corepack enable                   # provides the pinned pnpm 10.34.10
cp .env.example .env              # local settings; the example passwords are for local use only
docker compose up -d --wait db    # PostgreSQL 17 in Docker, reachable from this machine only
pnpm install --frozen-lockfile
pnpm build
```

### 2a. The demo: one command

```sh
pnpm demo        # resets a separate demo database, loads synthetic data and serves the app
```

Open http://localhost:3200 and sign in as `manager` or `worker` with the passwords `SEED_MANAGER_PASSWORD` and `SEED_WORKER_PASSWORD` from your `.env`. `pnpm demo:walkthrough` in a second terminal runs a full scenario against it and checks every figure; restart `pnpm demo` afterwards.

**Rich demo data (optional):** with `pnpm demo` running, `pnpm demo:populate` adds a second, larger synthetic warehouse, FC01. It has 74 products in 10 categories, 116 locations, 22 users, 35 deliveries, 260 orders in every state, exceptions and 91 days of seasonal demand history. It works through the API only, never deletes or changes existing data, and can be run again safely. Sign in as `fc.manager1` or `fc.worker01`–`fc.worker20` with the `SEED_*` passwords. Guide: [RICH_DEMO_DATA_HANDOFF](docs/RICH_DEMO_DATA_HANDOFF.md).

### 2b. Development: database, migrations, API and frontend

```sh
pnpm db:migrate  # creates or updates the tables in the development database; safe to repeat
pnpm db:seed     # an empty warehouse with the manager and worker from .env
pnpm dev         # API on http://localhost:3000 and the web app on http://localhost:5173
```

Open http://localhost:5173; Vite forwards `/api` to the API. To run the built app as in production instead: `pnpm build`, then `pnpm start` (one server on `PORT`, 3000 by default, serving the API and the web app).

| Command | What it does |
|---|---|
| `pnpm lint` / `pnpm typecheck` | ESLint / TypeScript across all packages |
| `pnpm test` | Unit tests, no database |
| `pnpm test:integration` | API tests against a local `*_test` database |
| `pnpm test:e2e` | Browser tests. Run `pnpm build` first, and once `pnpm exec playwright install chromium` |
| `pnpm test:provisioning` | Simulated managed-host database setup, in Docker |
| `pnpm test:image` | Builds and tests the production image, in Docker |
| `pnpm smoke` | Checks a running site: `SMOKE_URL=https://… pnpm smoke` (signs in with the seed credentials) |
| `pnpm demo:labels` | Writes printable barcode and QR labels for the demo data |
| `pnpm demo:populate` / `pnpm demo:populate:labels` | Adds the rich synthetic warehouse FC01 to the running local demo / writes its 293 labels |

<details>
<summary>Settings, ports and security behaviour</summary>

- `.env` is ignored by git. Each database password appears twice: as `WMS_*_PASSWORD` and inside the URLs. Both must match.
- Database roles are created only with a new Docker volume. To change their passwords later, run `docker compose down -v`, **which deletes all local data**.
- Port in use? Change `WMS_DB_PORT` and the port in every database URL, or `DEMO_PORT`, in `.env`.
- Tests rebuild their own local databases, whose names must end in `_test`, `_e2e` or `_test_demo`.
- Passwords are hashed with Argon2id. Sessions use an `HttpOnly` cookie, and the database stores only a hash of the token.
- Requests that change data must come from an address in `APP_ORIGINS`, and business actions need a UUID in the `Idempotency-Key` header.
- Roles are checked on the server. The app's database role cannot change or delete the audit history. Failed sign-ins are limited per address; set `TRUST_PROXY` behind a proxy.

```
apps/api            Express API, migrations, demo and smoke scripts, tests
apps/web            React app: manager and worker screens, 3D floor plan
packages/contracts  Zod schemas shared by both
infra               Database roles and permissions, image rehearsal
tests/e2e           Playwright browser tests
```
</details>

## Validation

Each line says who checked what, on which code. Counts from different code versions are never added together. Full record: [test plan](docs/TEST_PLAN.md#final-delivery-01--assessment-submission-2026-12-15).

| Kind | Result |
|---|---|
| **Author tests, local, on `c0e8b48`** | Lint, typecheck and build pass. 330 unit and 336 PostgreSQL integration tests pass. Browser tests: 76 of 76 on the second full run; the first had one intermittent camera-test failure ([details](docs/TEST_PLAN.md#final-delivery-01--assessment-submission-2026-12-15)) |
| **CI (GitHub Actions) on `c0e8b48`** | Passed: lint, typecheck, build, unit, integration, provisioning and browser tests from a clean checkout ([run 49597549071](https://github.com/tsharma98/warehouse-management-system/actions/runs/49597549071)) |
| **Independent visual review** | Codex, on the earlier visual build `c226022`: **PASS WITH LIMITATIONS** ([report](docs/reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md)). The later camera, styling and 3D work has not been independently reviewed |
| **Independent functional review** | Codex's reviews found real defects (FAIL), which the author corrected. **Those corrections are not independently accepted, and RV-02 is unresolved** |
| **Owner-operated, hosted** | Full inbound-to-outbound lifecycle; inventory reconciled to 98 identified units and 26 units of milk |
| **Physical device** | Camera scanning on the owner's smartphone, on the hosted site: works. An earlier try on the phone found no camera option, because camera scanning did not exist yet; it was then built |
| **Owner visual approval** | The redesigned control tower and the 3D floor plan, on the hosted site |

The tests were written and run by the agents that built the system. Reviews by the other agent found serious defects that passing tests had missed. What is proven for each requirement: [requirements audit](docs/REQUIREMENTS_AUDIT.md).

## Known limitations

**Open**
- **RV-02 blocks a release:** a command retried after another manager signed in could be applied twice. The code contains the author's correction and its tests pass, but the owner reports that Codex's independent check ended in FAIL ([release gate](docs/RELEASE_GATE.md)).
- The functional corrections UX-01 to UX-04 and RV-01 to RV-04 wait for independent acceptance. (These are review findings, not the later work packages that reuse the names UX-01 to UX-03.)
- Open visual findings from Codex's review: FVA-01 to FVA-03 (tile contrast, capacity labels, very large floor plans).
- If goods leave incompletely or cannot be identified, the order stays blocked; how it should end is undecided ([D-036](docs/DECISIONS.md)).
- Uncertain inventory operations: manual reconciliation is the chosen direction ([D-041](docs/DECISIONS.md)). D-042 and D-043 are accepted in principle and **not implemented**.

**By design in this build**
- No replenishment, partial shipment, cycle count, automation or chat assistant. Workers pick directly from storage.
- The 3D view is a logical schematic; stored location coordinates are not used. It needs WebGL, and without a graphics processor it is slow for very large warehouses.
- Users and the warehouse's own settings come from the installation command, not from a screen.

**Scale and testing**
- Lists are complete up to 2,000 locations or balances and say when there are more; product lists offer at most 200.
- Never tested: real warehouse data or staff, production load, scanner hardware, screen readers, and Safari or Firefox beyond the owner's phone. Only Chromium runs in the automated tests.

## How AI was used

Three tools without shared memory worked from this repository: ChatGPT for domain learning, requirements, architecture and coordination; Claude Code as the main builder; Codex as builder and independent reviewer. The owner decided scope and policy, and corrected the agents where they were wrong.

- [AI case study](docs/AI_CASE_STUDY.md): the short, evaluator-facing account.
- [AI journal](docs/AI_JOURNAL.md): the dated record of every AI-assisted step.
- [Agent rules](AGENTS.md): how the agents were told to work.

## Documents

| For | Read |
|---|---|
| Submission state, branches, PRs, tag, checklist | [Submission record](docs/SUBMISSION.md) |
| Every document and its status | [Document index](docs/INDEX.md) |
| What was asked and what was built | [Brief](docs/PROJECT_BRIEF.md) · [domain](docs/DOMAIN.md) · [requirements](docs/REQUIREMENTS.md) · [requirements audit](docs/REQUIREMENTS_AUDIT.md) |
| How it is built | [Architecture](docs/ARCHITECTURE.md) · [decisions](docs/DECISIONS.md) |
| Proof | [Test plan](docs/TEST_PLAN.md) · [review reports](docs/reviews/) |
| Demonstration | [15- and 30-minute demo](docs/DEMO.md) · [visual tour](docs/VISUAL_DEMO.md) |
| Hosting | [Deployment guide](docs/DEPLOYMENT.md) · [readiness audit](docs/DEPLOYMENT_READINESS.md) |
| What comes next | [Release gate](docs/RELEASE_GATE.md) · [backend quality plan](docs/BACKEND_QUALITY_PLAN.md) · [progress](docs/PROGRESS.md) |
| Experimental replenishment (this branch only) | [Replenishment handoff](docs/REPLENISHMENT_HANDOFF.md) · [requirements §9](docs/REQUIREMENTS.md#9-experimental-extension--dedicated-replenishment-rep-01-to-rep-05) · D-050–D-054 in [decisions](docs/DECISIONS.md) |
