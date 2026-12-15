# Final visual acceptance — Codex

2026-12-15 · Independent review of Claude's implementation.

**Visual verdict: PASS WITH LIMITATIONS.** All five latest visual corrections work in the running application. Focused checks found accurate operational quantities and usable manager/worker workflows. Tile-border contrast misses the proposed design target; the limitations below prevent unconditional visual/accessibility acceptance.

**Overall release acceptance remains blocked.** The previously reported functional release blocker remains unresolved. This assignment did not reopen, test or adjudicate that investigation. This visual verdict authorizes no merge, deployment or production use.

## Identity, authority and isolation

| Item | Exact value |
|---|---|
| Application reviewed and executed | **`c2260222741a182ebdd13d91cd148ee7cc3e707e`** |
| Supplied published branch | `claude/visual-wms` |
| Published documentation HEAD reviewed | `ce20062171af36a48ddc8ae9567638df15305e4b` |
| Existing review workspace HEAD, preserved | `27e99c70904aa2ef72a807f0d398272d91a2130d` |
| Execution copy | Exact `git archive` in `/private/tmp/wms-final-visual-codex`; no branch/checkout change |
| Disposable resources | New PostgreSQL 17.12 container `codex-final-visual-pg`, loopback port 55506, database `visual_review_demo`, separate migration/runtime roles; local app on port 3256 |

Read all four requested handoffs at the published HEAD, plus relevant progress, requirements, architecture, decisions and visual-design/walkthrough material. FR-030 and D-039 remain proposals in `VISUAL_DESIGN_SPEC.md`. The explicit review assignment permits assessing them; no application implementation was performed.

All **487** archived tracked files matched the application candidate after validation. All **26** pre-existing uncommitted functional-review/evidence files matched their initial SHA-256 hashes. Later published changes are documentation/screenshots only. Compared with `09b7aed`, API source, migrations, packages, infrastructure, lockfile, the five named command/retry modules and the three named recovery browser suites have no diff. `TaskWork.tsx` changes result rendering/focus/scan feedback without changing command-call conditions. [Integrity](evidence/final-visual-codex/source-integrity.json), [scope check](evidence/final-visual-codex/scope-verification.txt).

## Executed validation

| Check | Actual result |
|---|---|
| `pnpm build` | PASS; existing large JavaScript chunk advisory |
| Root `pnpm typecheck` | PASS, including E2E TypeScript |
| Focused existing web unit tests | **36 passed, 6 files**: floor plan, attention, receipts, order accounting, scan feedback, list pagination |
| `pnpm demo`, then `pnpm demo:walkthrough` | PASS on the new database: receiving through dispatch, weight refusal, cancellation/return and synthetic planning |
| Independent browser/SQL validation | **23 distinct passing scenario groups**; original failed harness attempts retained |
| Responsive layouts | No document overflow in **36 page/width combinations**, widths 390/768/1024/1440 px: 16 demo and 20 busy-data combinations; wide tables scroll internally |
| Worker mobile | Refusal/offline/reload/retry/recorded at 360 × 640; partial pick and held feedback at 390 × 844; held custody stays 6, remaining quantity stays 4 |
| Text contrast sample | **2,223 rendered text samples** across six page/width combinations; minimum **5.17:1**, no sampled failure |
| Non-text contrast | Tile borders below the proposed 3:1 target, FVA-01 below. Focus-ring token 3.96:1 against its white offset; keyboard navigation/focus return exercised |
| Second browser engine | WebKit launch attempted; executable absent, so NOT RUN |
| Actual screen reader | NOT RUN; semantic roles/labels and keyboard behavior checked only |

Full author-reported **253 unit / 336 integration / 65 browser** suites and CI were **not independently repeated or re-certified**. Full lint, hosting, load and scanner-hardware checks were not run. The offline frozen install lacked a cached package archive; execution used a copy of the existing installed dependency tree after confirming identical manifests/lockfile. Build, typecheck and focused tests ran in the disposable copy.

Evidence: [validated scenarios](evidence/final-visual-codex/validated-scenarios.json), [build](evidence/final-visual-codex/build.log), [typecheck](evidence/final-visual-codex/typecheck.log), [unit tests](evidence/final-visual-codex/focused-unit.log), [walkthrough](evidence/final-visual-codex/walkthrough.log), [evidence guide](evidence/final-visual-codex/README.md).

## Five latest corrections

| Correction | Verdict | Independent running-application evidence |
|---|---|---|
| **VQ-01 — control-tower scale** | PASS | **231 locations, 15 zones**: 12 cards initially, three more behind a working button, all 15 available. No individual location tiles on the overview. Height **2,089 px** desktop, **4,430 px** phone. Zone links open the filtered floor plan. [Desktop](evidence/final-visual-codex/busy-control-tower.png), [phone](evidence/final-visual-codex/busy-control-phone.png) |
| **VQ-02 — priority/grouping** | PASS | Three expired products precede the near-capacity group. Its **206** location links expand completely, include all 205 deliberately full test places and contain no duplicate codes. All three expired-product links expand. Failed exception reads disclose incompleteness instead of an all-clear. |
| **VQ-03 — beyond 200** | PASS | Packing/staging/recovery places absent from the first 200 unfiltered locations can be selected; release succeeds and names the late packing place. Among **220 balances**, a late balance can be selected for loss: SQL confirms **17 → 14**. Staging-list failure shows an error; retry restores the late choice. Staging/recovery selection was checked; this is not another full dispatch/recovery acceptance. [Selections](evidence/final-visual-codex/late-location-selections.png) |
| **VQ-04 — picked delivery stock** | PASS | Partial pick yields **38 stored, 6 picked**, matching SQL. Picked row has no action. Failed balance reads yield **6 outside storage, state not known**, with no putaway action. Positive control: 3 accepted dock units still offer putaway. [Picked](evidence/final-visual-codex/delivery-picked.png), [unknown](evidence/final-visual-codex/delivery-unknown.png) |
| **VQ-05 — warehouse date** | PASS | Actual server business date **2026-12-15** is proposed with device time fixed to **2026-12-14T19:15Z**: 00:45 in India, still Dec 14 in UTC/Los Angeles. All three device zones propose Dec 15. An unread date leaves the field empty with an explanation. Client-clock simulation; backend clock unchanged. |

## Accuracy and usability

The independent harness queried PostgreSQL directly, without the author's figure-comparison script or application calculation helpers. More than ten distinct displayed quantities were checked. Values below belong to their documented workflow checkpoints, before later fixture changes.

| View | Screen values confirmed independently |
|---|---|
| Tighter capacity | DRY-B2 **20 / 100 units**, **100 / 100 kg**, **100% of weight** |
| Initial inventory | Detergent **28**, milk **60**, rice **65** physical; each initially **0** order custody |
| Initial zone distribution | Ambient **64**, chemical **28**, chilled **50**, packing/dispatch **0**, receiving **11** identified physical units |
| Milk distribution | **60** in three places: COLD-A1 **10**, COLD-A2 **40**, RCV-01 **10** |
| Partial order | **6 picked, 4 reserved**; SQL commitment buckets match |
| Receipt layer | DRY-B1 **38**, PACK-01 **6**, total **44**; chart agrees |
| Incoming/unidentified capacity | **2 incoming + 3 unidentified = 5 / 100 units**; weight **Unknown**, not zero, at a location without a weight limit |
| Late adjustment | **17 − 3 = 14**, confirmed from the affected balance row |

The API correctly refused the first unknown-weight fixture with a configured weight limit. The corrected fixture had no weight limit; no browser validation of an impossible ordinary placement state is claimed.

Desktop urgent work and zone context are visible together; phone attention precedes zones. Charts retain labels/counts, and inventory distinguishes reserved/picked/restricted goods. Keyboard entry, arrows, Enter, Escape and return to the originating tile worked; the table alternative shows the same locations. A worker cannot open the manager floor plan and gets 403 from its location API. A cancelled demo order omits forward progress and accounts for **5 picked = 5 returned + 0 lost + 0 remaining**.

The standard demo passed. Its visual extension was exercised on screen through receipt refusal/offline/retry, a six-unit rice pick, order progress and the delivery view. Synthetic planning remains explicitly labelled; milk forecast **84**, available **50**, shortage **34** remain explainable.

## Material findings and remaining limitations

| Finding | Severity, evidence and disposition |
|---|---|
| **FVA-01 — tile-border contrast** | **Medium, new independent finding.** Borders against surrounding zone background measure **1.40:1** ordinarily and **1.95:1** for DRY-B2 amber; against tile fill **1.14–1.92:1**. This misses `VISUAL_DESIGN_SPEC.md` §9's **3:1** target despite readable labels/text. Candidate references: `apps/web/src/index.css:20`, `features/floor-plan/FloorPlan.tsx:354`, `features/floor-plan/steps.ts:9`. Record as an accessibility/design limitation; full accessibility acceptance withheld. [Measurements](evidence/final-visual-codex/nontext-contrast.json), [focus screenshot](evidence/final-visual-codex/floor-plan-focus.png) |
| **FVA-02 — ambiguous zone numerator** | **Medium, confirms VQ-07/08.** Initial Receiving header says **24 / 400 units**, although identified physical is **11**: numerator also includes **3 unidentified + 10 incoming**. Capacity arithmetic is correct; the header says only “units.” Drawer and overview cards separate the components. Candidate references: `features/floor-plan/load.ts:63`, `FloorPlan.tsx:319`. [Initial screenshot](evidence/final-visual-codex/demo-weight-drawer.png), [initial data](evidence/final-visual-codex/baseline-api.json) |
| **FVA-03 — large-plan usability** | **Medium, confirms VQ-06/09.** With 231 locations the full plan reaches **9,790 px** at 1440 px and **11,236 px** at 390 px. Rack levels wrap as tiles rather than depicting a measured rack structure. Zone filtering helps; the corrected overview remains compact. [Measurements](evidence/final-visual-codex/results-final-probes.json) |

Other carried limitations, not all re-created: 2,000-record read caps; single-page zone/product reads; 200-product and some task-person lookup limits; manual/focus/own-command refresh rather than live multi-user streaming; packing/dispatch work without a recorded place. The new-delivery receiving selector also reads a filtered first page of 200 docks: VQ-03's result must not be generalized to every selector at arbitrary scale. Device-local adjustment/planning timestamps, duplicate display names, early-enabled workflow buttons and technical server-error wording remain documented limitations.

Actual screen-reader announcements, a second engine, touch/scanner hardware, representative user studies, load, hosting and cross-read consistency during concurrent warehouse changes remain unverified. Text sampling is not a WCAG conformance audit. Worker screenshots are full-page captures; viewport visibility was separately asserted.

## Recommendations and disposition

- **FR-030:** recommend owner approval of the implemented read-only **2D schematic** with the stated scale/label limitations. It does not satisfy 3D requirement FR-025. Record approval in REQUIREMENTS before treating it as binding scope.
- **D-039:** recommend owner approval of the visual direction: tighter-limit utilization, explicit quantities, no invented health score and separate cancellation accounting. Record the decision in DECISIONS; do not mark the 3:1 border criterion passed. The historical engineering proposal with the same ID is not an accepted decision.
- **Visual integration:** recommend accepting these visual changes for integration **with the recorded limitations**, after owner approval of FR-030/D-039 and clearance of the separate functional release gate. Do not merge the current candidate while that blocker remains unresolved. Recheck the resulting application SHA after any functional correction, particularly result rendering and location selection. No integration was performed here.

No application, architecture or business-policy decision changed. Only review documentation/evidence, PROGRESS and TEST_PLAN changed in this workspace. The disposable app was stopped and its database container removed after evidence capture; no existing database was reset. No branch, commit, PR, merge or deployment was created.
