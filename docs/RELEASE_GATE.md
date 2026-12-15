# Release gate

> **At submission (2026-12-16):** the application is `c0e8b48` on `assessment/final` ([SUBMISSION](SUBMISSION.md)); §1 below describes `c226022`. The hosted application now runs `c0e8b48`, and the owner validated the workflow there. **The open findings below still stand: RV-02 is unresolved and independent functional acceptance is incomplete.** UX-01 to UX-03 (camera, styling, 3D) were added after this gate and are not independently reviewed.

For the owner. Claude Code, 2026-12-15, the day before submission. Documentation and read-only checks only. **This is the author's report, not an acceptance.** The candidate is **not accepted and not production-ready.**

**Updated the same day with the owner's decisions (§3) and Codex's independent visual verdict on `c226022`: PASS WITH LIMITATIONS ([report](reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md)).** VQ-01 to VQ-05 passed, and FVA-01 to FVA-03 are open. This accepts the visual interface only. It is not overall release acceptance and not full accessibility compliance. The application is unchanged: no file in `apps`, `packages`, `infra`, the Dockerfile, the lockfile or `package.json` differs from `c226022`.

**Updated again later the same day (RELEASE-SAFETY-01, documentation only).**
- **Assessment staging is deployed (owner-reported).** Railway runs the frontend and the backend. Supabase PostgreSQL holds the data, and its provisioning succeeded. The deployment uses branch `claude/visual-wms` with application baseline `c226022`, and holds **synthetic assessment data only**. Claude Code did not deploy, provision or access it. Which individual hosted checks were run (§2, §7) is not recorded here.
- **This is an assessment staging environment, not a release.** It deviates from the plan in §5 and §7, which expected a deployment from `main` after RV-02 closed and the merge. It is not production-ready, and must not hold real warehouse data.
- **Handling of uncertain operations assessed** ([RELEASE-SAFETY-01](RELEASE_SAFETY_01_ASSESSMENT.md)). D-042 is accepted in principle with implementation deferred. D-043 is approved as a direction and is not implemented. The server-side void is deferred. NFR-009 is recorded as proposed. **No application change. RV-02 stays open.**

## 1. Git status (verified 2026-12-15)

| | |
|---|---|
| Application candidate | `c2260222741a182ebdd13d91cd148ee7cc3e707e`, on `claude/visual-wms`. Local and remote agree |
| Branch head before this document | `ce20062` (docs only), with local equal to remote |
| Application changes since `c226022` | None. The diff in `apps`, `packages`, `infra`, the Dockerfile, the lockfile and `package.json` is empty |
| CI | Passed on [`c226022`](https://github.com/tsharma98/warehouse-management-system/actions/runs/49406048305) and on [`ce20062`](https://github.com/tsharma98/warehouse-management-system/actions/runs/49407798357) |
| PRs #4–#8 | Open, with heads `4cd8c85`, `b19e525`, `2e0b7db`, `45daa6e` and `09b7aed`. All are ancestors of `c226022`, as is `main` (`669eac3`) |
| Not in the candidate | `codex/engineering-standards` (`7dc4a2a`), one tooling and standards commit. Deferred |
| Local-only commits | None of value. Local `claude/foundation-002` (`525bf67`) is one commit ahead of its remote, but that commit is the merge of PR #2 and is already in `main`. The local branches without a remote have no commits outside the remotes |
| Stashes | None |
| Worktrees (15) | All clean, except `wms-ux-review`. That worktree holds two untracked entries under `docs/reviews/`: Codex's unpublished review evidence. They were left unread and untouched. Codex's separate local backup was not touched either |

Nothing valuable is unpublished by Claude Code.

## 2. Release gates

| Gate | State |
|---|---|
| **Already satisfied** | Lint, type check and build pass. Tests pass: 253 unit, 336 integration and 65 browser. On-screen figures match SQL with 0 differences. The demo rehearsal passes. Provisioning simulation passes 100 of 100. The image rehearsal with TLS passes. CI is green. The candidate contains PRs #4–#8. API, migrations, contracts and Dockerfile are unchanged from PR #8 |
| **Independent visual review** | Done: Codex, PASS WITH LIMITATIONS ([report](reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md)). Open limitations: FVA-01 (floor-plan tile-border contrast), FVA-02 (ambiguous zone capacity numerator labels), FVA-03 (usability of a large floor plan) |
| **Owner decisions recorded** | FR-030 and D-040 approved. D-037 approved, subject to hosted validation. FR-001 and D-036 accepted as submission limitations |
| **Needs owner approval** | D-038 (pending), D-032 (provisional until its hosted checks are recorded), the merge of PR #8, and any deployment beyond assessment staging. The implementation of D-042 and D-043, and the design of the deferred void (C2) |
| **Needs independent review** | (1) **RV-02**, by Codex. (2) Functional acceptance of the UX-01–04 and RV-01–04 corrections ([checklist](CODEX_ACCEPTANCE_CHECKLIST.md)) |
| **Unresolved release blocker** | **RV-02:** a retried command could be applied again after another manager signs in. The code contains the author's correction, and the author's tests pass. **Those tests do not close RV-02.** The owner reports that Codex's check ended in FAIL. Claude Code has not investigated further |
| **Assessment staging (owner-reported, 2026-12-15)** | Deployed on Railway from `claude/visual-wms` (`c226022`), with Supabase PostgreSQL. Supabase provisioning succeeded. Synthetic data only. Results of the individual checks below are not recorded in the repository yet; record them in [TEST_PLAN](TEST_PLAN.md) §8 |
| **Hosted checks to record** | On Supabase: the managed role recipe, the verifier after migration, the pooler in session mode, TLS `verify-full` with the CA, and `DATABASE_POOL_MAX=5` (D-032). On Railway: the root Dockerfile build, the health check and `TRUST_PROXY=1` behind its proxy (D-037). Then the smoke test ([DEPLOYMENT §4](DEPLOYMENT.md)) and the first backup |

## 3. Owner decisions

**Outcome, 2026-12-15** (recorded in [DECISIONS](DECISIONS.md) and [REQUIREMENTS](REQUIREMENTS.md)):
- **FR-030:** approved.
- **D-039 → D-040:** the visual direction is approved with the documented limitations. It is recorded as **D-040** because Codex had already used D-039 for an unadopted engineering-standards proposal, which is kept as [evidence](reviews/evidence/engineering-standards/D039_AT_7dc4a2a.txt).
- **D-037:** approved, subject to actual hosted validation.
- **FR-001** and **D-036:** accepted as submission limitations. The departure reconciliation policy of D-036 is unresolved.
- **D-038:** pending.
- **D-032:** provisional until hosted validation.
- **D-041 (added later the same day):** manual reconciliation of uncertain inventory operations is approved as a design direction. It is not implemented or validated, and RV-02 stays open.
- **RELEASE-SAFETY-01 (later the same day):**
  - **D-042:** a command key is applied at most once per warehouse. Accepted in principle, implementation deferred.
  - **D-043:** no browser-only discard of an uncertain command. Approved as a product direction, not implemented.
  - **C2:** the server-side void is deferred.
  - **NFR-009:** recorded as proposed.
  - None of these resolves RV-02 ([assessment](RELEASE_SAFETY_01_ASSESSMENT.md)).

The table below is the briefing as prepared before the decisions, kept as written.

| Item | Exact text (status) | Implementation | Recommendation | Consequence |
|---|---|---|---|---|
| **FR-001** | "Configure warehouse, zones, receiving/QC/storage/packing/staging locations, SKUs, unique identifiers, active/blocked status, storage requirements/capabilities and homogeneous SKU storage unit capacity. Reject incompatible destinations and invalid quantities." (P0, Approved) | Partial. Everything except warehouse name, code and time zone, which the installation command (`pnpm db:seed`) sets. There is no settings screen. Re-seeding has side effects (RV-06) | Accept as a stated limitation for the submission | Accepting it means no code change. Refusing it means building a settings screen, which is a new feature after the freeze |
| **FR-030** | "Interactive 2D schematic of configured zones and locations with load, limits, conditions, work and drill-down. Presents existing data. Does not fulfil FR-025" (Proposed, [VISUAL_DESIGN_SPEC §8](VISUAL_DESIGN_SPEC.md) #1; not yet in REQUIREMENTS) | Built on `claude/visual-wms` (read-only) | Approve | Approval adds it to REQUIREMENTS as P0/P1 at the owner's choice. Without approval, the floor plan is outside approved scope and must be described that way |
| **D-032** | "Provisionally accepted (owner, 2026-12-14), pending actual hosted validation." Managed recipe → `db:migrate` → verifier | Simulated, 100 of 100 | Keep it provisional until the hosted check passes, then accept | If the recipe fails on Supabase, deployment stops at the roles step. No data is at risk |
| **D-036** | "Open — owner decision required; no new policy approved." Current behaviour: "Record a physical exception and block normal execution." | Implemented as the current behaviour: the order stays held and stock stays correct | Accept the current behaviour as a limitation and decide terminal treatment after submission | Such an order cannot be finished in the app. No partial-shipment policy exists |
| **D-037** | "One multi-stage `Dockerfile` (Node 24.24.0, frozen lockfile, production dependencies only, non-root user) that serves the API and web app." (Proposed, owner approval required) | Built and rehearsed locally, with TLS. Unverified on Railway | Approve | Required for the Railway deployment as documented. Without it, there is no tested build path on Railway |
| **D-038** | "Each order has its own page. Short commands open in a drawer, and destructive ones in a confirmation dialog… If the answer is lost, the page offers only an exact retry or a status check…" (Proposed. Codex "advises approval only after it has checked the corrections") | Implemented | **Wait for Codex on RV-02**, then decide | RV-02 lies inside this decision. Approving it now would accept the unresolved behaviour |
| **D-039** | "The rules of sections 3 to 6 as visual direction: tighter limit decides the colour, no health score, three kinds of figures, no step line for cancellations" (Proposed, [VISUAL_DESIGN_SPEC §8](VISUAL_DESIGN_SPEC.md) #2; not yet in DECISIONS) | Implemented | Approve | Approval adds it to DECISIONS. It changes no business rule. Without approval, the visual rules remain the author's proposal |

## 4. Deployment prerequisites

**Checked on this Mac, read-only.** Node is 24.24.0, pnpm is 10.34.10, and Docker 29.2.0 is running with the `postgres:17.12-alpine` image present. `openssl` (LibreSSL 3.3.6) is available to generate secrets. `psql` and `pg_dump` are **not installed**: use the rehearsed `wpsql` Docker alternative ([DEPLOYMENT §1](DEPLOYMENT.md)) or install psql 17. Neither the Railway CLI nor `gh` is needed, because the Railway dashboard and a browser are enough.

**No new rehearsal was needed.** Nothing material has changed since the provisioning simulation and the image rehearsal: the infra, Dockerfile, migrations and lockfile are unchanged.

**The owner can do these safely now, before acceptance:**
1. Create the Railway and Supabase accounts and check the plans and their cost. Pick nearby regions.
2. Generate five secrets with `openssl rand -hex 24` (migrator, runtime, manager, worker, Supabase DB) into a password manager. Never put them in a file in the repository.
3. Optionally install psql 17. Otherwise use `wpsql`.
4. Draft the six Railway variables ([DEPLOYMENT §3](DEPLOYMENT.md)) without values. The app domain comes later.

**Wait for acceptance before:** creating the Supabase project and Railway service, running the role recipe, migrations or seed, downloading the CA, and deploying.

## 5. Submission

**A. RV-02 is closed and hosting is validated in time**
1. Codex reports PASS on RV-02 and the independent review in `docs/reviews`. If the fix lands on another branch, merge it into `claude/visual-wms` and rerun the [regression list](VISUAL_INTEGRATION_CHECKLIST.md#5-regression-on-the-merged-commit).
2. The owner decides D-038. The other decisions in §3 are recorded.
3. Integrate following [FINAL_DELIVERY §5](FINAL_DELIVERY.md): a normal push to PR #8, CI, a merge commit into `main`, then CI on `main`.
4. Deploy following the [checklist](DEPLOYMENT.md#checklist) with demo data. Record the results in TEST_PLAN §8.
5. Submit `main`, the hosted URL and the review reports. The release is still for demo data only, not for real warehouse data.

**B. RV-02 is still open at the deadline**
1. Merge nothing, deploy nothing and close no PRs.
2. Submit the published candidate: `claude/visual-wms` with application `c226022`, PR #8 and this document.
3. Show the local demo ([DEMO.md](DEMO.md), rehearsed on `c226022`).
4. State plainly: "Release candidate. Functionally author-validated and **not independently accepted**. The visual interface passed an independent review with limitations (FVA-01–03). RV-02 is an open release blocker. Deployed only as an assessment staging environment with synthetic data." Link [FINAL_DELIVERY §3](FINAL_DELIVERY.md) for the full list of limitations.

## 6. Next actions, in order

1. Codex: rule on RV-02, then complete the functional review. (The visual review is done.)
2. Owner: decide D-038 after item 1. D-032 waits for hosting. The other decisions are recorded.
3. Owner: complete the safe preparations in §4.
4. If item 1 passes, follow procedure A. If it has not passed by the submission cut-off on 16 December, follow procedure B.

## 7. Railway and Supabase configuration checklist

Prepared before the deployment, and kept as written. **Update (owner-reported, 2026-12-15):** the owner deployed assessment staging from `claude/visual-wms` (`c226022`), not from `main`, while RV-02 is open. Supabase provisioning succeeded. Which boxes below were completed is not recorded here. The boxes are left unticked rather than guessed. Commands and details: [DEPLOYMENT](DEPLOYMENT.md#checklist).

**Supabase (database)**
- [ ] Project on PostgreSQL 17, in a region near the Railway service. Note the project ref and the pooler host in **session** mode (port 5432).
- [ ] Database password: one of the five secrets, kept in a password manager.
- [ ] Check statement logging first. The role recipe sends passwords as SQL literals (D-032).
- [ ] As `postgres`, run `provision-managed.sql`. It must end with "verification passed".
- [ ] `pnpm db:migrate` as `wms_migrator`: eight migrations, then "no pending migrations" on a second run. Then run `verify-provisioning.sql` again.
- [ ] Seed one warehouse, a manager and a worker, with **new** `SEED_*` passwords, not the local demo ones.
- [ ] Download the CA certificate, for `DATABASE_SSL_CA`.
- [ ] Take the first backup with `pg_dump` (or `wpsql`/Docker; this Mac has no `psql`).

**Railway (application)**
- [ ] Service from GitHub, branch `main`, **after** the release is merged. Automatic deployments **off**.
- [ ] Builder: the root `Dockerfile` (D-037, approved subject to this validation).
- [ ] Health check `/api/v1/health` with a 120 s timeout, restart on failure, one replica, and a public domain.
- [ ] Variables: `DATABASE_URL` (runtime role, pooler), `DATABASE_SSL=verify-full`, `DATABASE_SSL_CA`, `APP_ORIGINS=https://<domain>`, `TRUST_PROXY=1` (check it as described in DEPLOYMENT §3), and `DATABASE_POOL_MAX=5`. **Never** `MIGRATION_DATABASE_URL` or `SEED_*`.
- [ ] Deploy, open `/api/v1/health`, run the smoke test (DEPLOYMENT §4), and record the results in TEST_PLAN §8. Demo data only.

