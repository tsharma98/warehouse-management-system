# WF-03 — Skill-aware workforce allocation: handoff

2026-12-16 · Claude Code · branch `claude/worker-skills`, worktree `wms-worker-skills`. Baseline **`d04c3c9278c938e1f2b15c54bf0712da0fda5988`** (`feature/assessment-extended-demo`, owner's choice, so that the FC01 seeder could carry the data). Not merged, not deployed; `feature/assessment-extended-demo`, Codex's branches, the assessment and hosted data are untouched. Design: [D-059](DECISIONS.md).

## What changed

| Area | Files |
|---|---|
| Migration (additive, one) | `apps/api/migrations/1797984000000-WorkerSkills.ts`, registered in `migrations/index.ts` |
| Contracts | `packages/contracts/src/auto-assignment.ts` (skills, equipment, task→skill map, commands, overview fields), `errors.ts` (`NOT_QUALIFIED`) |
| Rules and commands | `apps/api/src/modules/auto-assignment/qualifications.ts` (new); engine filter and reasons in `assignment.service.ts`; two routes in `assignment.routes.ts` |
| Enforcement hooks | `task.commands.ts` (assign, start), `task.repository.ts` (`insertTask`), `outbound.service.ts` (`newTask`): one call each |
| Manager UI | `apps/web/src/features/tasks/Qualifications.tsx` (new), `AutoAssignment.tsx`: per member *Qualifications* (skill checkboxes, zone multi-select, equipment), *Zone equipment requirements*, *Not qualified* reasons per queued task |
| Seed data | `apps/api/scripts/rich-demo/workforce.ts` (synthetic FC01 profiles), `workforce-run.ts` (`pnpm demo:workforce`), one step at the end of `populate.ts` |
| Tests | `apps/api/tests/integration/worker-skills.int.test.ts`, `apps/api/tests/unit/worker-skills.test.ts`, `tests/e2e/worker-skills.spec.ts` |

API, manager only, under `/api/v1/warehouses/:warehouseId`, with the usual Idempotency-Key, Origin check and reason:

- `POST /assignment/members/:userId/qualifications` `{skills|null, zoneIds|null, equipment, expectedVersion, reason}`;
- `POST /assignment/zones/:zoneId/equipment` `{requiredEquipment, expectedVersion, reason}`.

`GET /assignment` adds each member's profile, the zones with their requirements, and `ineligible[]` (member + reasons) per queued task.

## Migration requirements

- One new migration, **`WorkerSkills1797984000000`**, after `Replenishment1797897600000`: 11 on a clean install, or 10 + 1 on a database of this baseline. It only adds columns: no backfill, no new grants (table-level grants cover new columns), no data change.
- Every existing member is unrestricted (NULL skills and zones, no equipment), and no zone requires equipment, so behaviour is unchanged until a manager configures something.
- `down()` drops the four columns. Roll back the application before or with it: the WF-03 code reads them.
- On a hosted target, follow the INT-02 checklist (backup and restore rehearsal, migrator role, `db:migrate`, a rerun reporting nothing pending). **Not executed against any hosted database.**

## FC01 seed data (synthetic)

- `pnpm demo:populate` now ends with *Workforce profiles (WF-03)*.
- `pnpm demo:workforce` applies only that step to an FC01 that already exists. It uses the same target guards as populate: by default a loopback app and a local `*_demo` database; `--existing-database` only with the explicit `POPULATE_*` confirmation. It reads FC01's id from the database, signs in as `fc.manager1` and then uses the manager API only.
- **Non-destructive and repeatable:**
  - a member or zone still at the default is configured; one that already matches is skipped; one a manager changed is kept and listed;
  - deterministic idempotency keys;
  - no task, stock, order or user is changed.
  - It reports any unstarted assignment that would lose a qualified assignee, and exits non-zero if there is one.
- **Profiles:**
  - receiving (worker01–04, worker04 cross-trained on putaway);
  - quality control (05–07, 07 cold chain);
  - putaway and replenishment drivers (08–09 with forklift, 09 also reach truck; 10 with heavy-goods zone access but forklift training pending, so heavy putaways are refused only for equipment);
  - order pickers (11–16): every storage zone plus packing, all forklift-authorized, specialisms in their extra skills (bulk replenishment, returns, packing backup, reach truck);
  - packing (17–18);
  - staging and dispatch (18–20, 20 dock loading with forklift).
- **Why pickers are broad:** the fixture rotates mixed-category orders across pickers, and the storage zone of each pick follows the application's allocation, which differed between two clean builds. A first plan with picker zone specialisms left 2 assigned picks without a qualified assignee on the second build; the seeder detected and reported it (see TEST_PLAN).
- **Zone HVY (heavy and bulky) requires a forklift.** Managers stay unrestricted. Every task the fixture assigns stays executable by its assignee.

## Integration instructions

1. Review `claude/worker-skills` against `d04c3c9`: `git diff d04c3c9..claude/worker-skills`.
2. Merge it into the chosen target: a fast-forward of `feature/assessment-extended-demo`, or `--no-ff` into a later integration branch. Possible conflicts are the migration list, the contract index, `assignment.service.ts` and appended docs. Keep every migration in timestamp order.
3. Build, run `db:migrate`, then `pnpm demo:workforce` on an FC01 that already exists (local first). Owner decision only for any hosted run.

## Limitations

- Work already started can still be confirmed after a qualification is withdrawn; start is the gate (D-059).
- Task zones come from locations; work without any location (none today) would be checked on skill and equipment only.
- Assignment ignores travel. Availability (D-048) stays separate from qualifications.
- The seed checks conflicts after applying, not before. If it reports unstarted assigned tasks without a qualified assignee, the profiles stay applied (no task is changed). A manager then reassigns those tasks or widens a profile in Task assignment.
- Browser coverage is one new test of the controls plus the two existing assignment tests. The full browser suite was not run.
- Results: [TEST_PLAN](TEST_PLAN.md) WF-03.
