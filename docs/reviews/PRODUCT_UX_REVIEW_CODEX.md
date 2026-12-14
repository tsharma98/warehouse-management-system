# PRODUCT-UX — independent release review

**Verdict: FAIL — three pre-submission corrections required.** The normal operational suites pass, but a lost manager response can duplicate recorded physical custody. Two other findings concern incomplete pending-command locking and an incorrect cancellation outcome message.

Reviewed by Codex on 2026-12-14, on `codex/ux-review`. Source candidate: **`8d80cc05962ab1ad80d026e5b2915a18fd47e05f`**, exactly matching local `claude/product-ux` both before and after testing. Baseline: `45daa6e29099eaf67f6e0c3a363e3fc8e1723129`. No subsequent login correction was present on that source ref. Login passed the browser suite. This verdict does **not** cover Claude's concurrent integration with `b3b011900184375a757f6065f53fda858cd608cd`.

AGENTS, PROGRESS, PRODUCT_UX_HANDOFF, REQUIREMENTS, ARCHITECTURE, relevant accepted decisions and TEST_PLAN were read. No application implementation, dependency, backend, contract, database migration or policy was changed. Git comparison confirmed `apps/api`, `packages` and `infra` are identical to the baseline. No other worktree or running application/database was modified.

## Severity-ranked findings

### UX-01 · P1 · Lost manager intake responses can record the same goods twice

**Required correction.** `apps/web/src/features/inbound/InboundOrderPage.tsx:40–42,149–168`; `apps/web/src/features/inbound/UnexpectedGoodsForm.tsx:17–18,23–35`; `apps/web/src/lib/command.ts:25–28,51–55`; shared pattern in `apps/web/src/components/command-dialog.tsx:19–25,62–75`.

The page retains its command hook when the drawer closes, but the form's values are destroyed. Reopening starts blank. `CommandKeys` retains only the last fingerprint/key; changing any payload field silently generates a new key. The form remains submittable after an unknown outcome. Page navigation and reload also destroy the key. Keeping the hook outside the drawer therefore protects only a manually reconstructed, exactly identical request while that page remains mounted.

Actual browser reproduction, against committed server responses:

1. Open an inbound expectation → **Report unexpected goods…** → **Taken in: cannot identify the item**.
2. Enter quantity **5**, an observed code and a description. Intercept the POST with Playwright `route.fetch()` to let it commit, then abort delivery of the response with `connectionreset`.
3. Wait for the network error; close and reopen the drawer. Its quantity is blank.
4. Re-enter the same five units with a clarified description. The second POST uses a **different** key. Two open exceptions now account for **10 unidentified units**.
5. Independently repeat using page navigation away/back, or a reload, before resubmitting the **identical** payload. Both also produce different keys, two exceptions and **10 units**.

Control: close/reopen, manually re-enter the exact original payload, and retry without leaving the page: the key is unchanged, one exception and **5 units** remain. This confirms both the narrow working guarantee and its boundary. [Raw evidence](evidence/product-ux-codex/adversarial.txt), [screenshot](evidence/product-ux-codex/duplicate-custody.png).

This violates D-024 / ARCHITECTURE §4 and NFR-003's stable logical operation identity; the backend correctly deduplicates identical keys but cannot identify a retry sent under a new one. The memory-only helper and navigation/reload exposure are inherited. The redesign adds drawer unmount/remount and blank retry forms to that exposure; this is not a newly introduced backend defect.

Persist the exact pending request and key before manager physical commands are sent; present exact Retry/Check recovery and prevent changed or conflicting submissions until the outcome is settled. Cover drawer close/reopen, changed fields, navigation and reload. Check sibling removal/identification callers using this shared pattern; those sibling mutations were inspected but not individually fault-injected here. No broad backend change is needed to address the reproduced defect.

### UX-02 · P2 · The order header bypasses the pending-command lock

**Required correction.** `apps/web/src/features/orders/OrderPage.tsx:32–40,57–76`; `apps/web/src/features/outbound/useOrderCommand.ts:11–24`.

The order's persisted command controls release, fulfilment, recovery and cancellation, but header commands use a separate `useCommand` and disable only on `change.isPending`. They do not consult `command.locked`.

Reproduction: reserve an eight-unit order; release it through the UI; let the release commit and drop its response; reload. The pending release banner survives. **Create packing task** and **Request cancellation** are disabled, but **Revalidate** remains enabled. Clicking it sends and commits a new `order.revalidate` with HTTP **200 / APPLIED**, while release is still unresolved. Exact retry of release subsequently reuses its original key and settles correctly. [Evidence](evidence/product-ux-codex/adversarial.txt).

No duplicate inventory effect was observed in this scenario. Nevertheless revalidation is a mutating command, potentially converting backing/holds, and the promised order-wide exclusion is incomplete. The split between ordinary order mutations and outbound recovery is inherited and retained on the new dedicated route. Apply the same pending scope/lock to the order header and other entry points, including list actions where applicable; test both directions of unresolved/conflicting actions. Preserve historical exact retry.

### UX-03 · P2 · Cancellation claims a physical return when picked stock was lost

**Required correction; new presentation regression.** `apps/web/src/features/orders/OrderPage.tsx:183–190`.

The cancelled state always says: “Nothing was dispatched. Any picked goods were verified back into recorded custody.” The cancelling state likewise says every picked unit must be returned by scan. Accepted behavior also allows an authorized physical loss to reconcile custody and complete cancellation.

Actual reproduction: gain eight units → reserve/release → start and pick all eight → request cancellation → record verified destruction/loss of all eight picked units. The server correctly returns **CANCELLED**, with zero custody. The movement ledger contains **8 ADJUSTMENT_LOSS units and zero RECOVERY movements**, yet the order page displays the return claim. [Evidence](evidence/product-ux-codex/adversarial.txt), [screenshot](evidence/product-ux-codex/cancelled-loss.png).

Use wording that states only the verified terminal fact, or derive the specific physical outcome from recorded evidence. Do not infer a return from lifecycle alone. Add the loss-completes-cancellation browser case alongside the existing scanned-return case. This requires no change to cancellation policy.

### UX-04 · P3 · Inventory tab panels reference nonexistent tab labels

**Optional accessibility correction.** `apps/web/src/features/inventory/InventoryPage.tsx:34–35`; `apps/web/src/components/tabs.tsx:29–31`.

Inventory passes `idPrefix=""`, but Tabs tests its truthiness, so no tab `id` or `aria-controls` is emitted. Panels reference `tab-stock` / `tab-balances`, which do not exist. A browser probe confirmed the missing targets; ArrowRight selection and focus still work. Fix the empty-prefix handling and verify the panel's accessible name. [Evidence](evidence/product-ux-codex/accessibility.txt). This was not tested with a screen reader.

## Operational and usability checks that passed

- **Inventory semantics:** an additional API-driven browser case verified stock 100, reserve 80, loss 30 → physical **70**, reserved **70**, available **0**, deficit **10**. Adding seven restricted known units gave physical **77**, restricted **7**, with reserved/available/deficit unchanged; three unidentified units remained separate. The inventory row and overview figures matched the API. The warehouse-wide unidentified total in the log includes earlier disposable scenarios, not only this case. [Overview screenshot](evidence/product-ux-codex/overview.png).
- **Warehouse execution:** existing browser flows still cover partial receipt/QC/putaway, incorrect scan rejection, partial pick → pack → stage → dispatch, cancellation stop acknowledgement and physical recovery, exception reporting, assignment and worker authorization. The HELD pick is visibly distinguished from APPLIED, and reporting remains available. No backend semantic change was found.
- **Pending recovery:** existing worker receipt/intake/dispatch tests preserve exact retry across reload; adjustment and planning settings recovery also pass. An additional mobile worker test left a lost partial receipt response, navigated through the queue, reopened the task and retried. Key and serialized payload were identical; **4 units were confirmed once**, leaving **6**. Other confirmation actions stayed disabled. Order release recovery across reload also passed, subject to UX-02.
- **Routes/data:** a legacy `/manager/orders?order=<id>` link redirected to the dedicated page for exactly that record. Stale order, setup and planning edits remained rejected without overwriting preserved inputs. Dashboard exception/task counters use API totals and its waiting-task/held-order links select the expected filters. Audit old/new rendering, raw details, explicit synthetic history/confidence, forecast **84**, shortage **104**, packing forecast **2**, financial currency and missing-history labels passed their browser assertions.
- **Interaction/visual review:** inspected the supplied worker before/after composition plus actual manager overview, duplicate custody, cancelled-loss and worker pending screenshots. Chromium checks covered desktop (including 1440 px), worker touch viewport 390 × 844, manager phone menu and 14 manager routes without document-wide horizontal overflow. Worker scan controls measured **52 px** high; Enter advanced to the next scan field. Native drawer focus/Escape/focus-return tests passed. Destructive task/stock/expectation dialogs identify consequences and request the relevant reason; order cancellation is an explicit reason plus action, not a second modal.

These results do not make UX-01 safe: the ordinary suite's drawer retry test deliberately reconstructs the identical zone payload and never navigates or changes it.

## Test changes and actual execution

Compared all changed browser specifications with `45daa6e`. No meaningful operational scenario was removed. Status checks moved from raw text to the dedicated status element. The task remainder check became explicit status plus quantity assertions. The allocation/loss test strengthened its old empty-cell assertion to line deficits **[0,10] → [0,0]**, absence of a hold and preserved replacement lineage. Refresh now waits for `aria-busy=false`; this replaces a non-synchronizing text check. The new tests add six cases, but did not cover the failure combinations above.

Environment: Node **24.24.0**, pnpm **10.34.10**, PostgreSQL **17.12**. New disposable container `wms-ux-review-codex-pg`, loopback **55507**, databases `ux_review_test` / `ux_review_e2e`; test HTTP **33507**. `reuseExistingServer=false`. No owner resources were reused. The review container and its anonymous data volume were removed after testing. Credentials and `.env` remain untracked.

| Executed | Actual result | Evidence |
|---|---|---|
| Frozen offline install using cached dependencies | Pass after running with authorized cache access | Local setup only |
| `pnpm lint`; `pnpm typecheck` | Pass | [Lint](evidence/product-ux-codex/lint.txt), [types](evidence/product-ux-codex/typecheck.txt) |
| `pnpm build` | Pass on retry; initial attempt failed with host ENOSPC | [Build](evidence/product-ux-codex/build.txt) |
| `pnpm test` | **179 passed**: 59 contracts, 63 API, 57 web | [Unit](evidence/product-ux-codex/unit.txt) |
| `pnpm test:integration` | **270 passed**, 19 files, 186.43 s | [Integration](evidence/product-ux-codex/integration.txt) |
| `pnpm test:e2e` | **27 passed**, 1.2 min | [Browser](evidence/product-ux-codex/browser.txt) |
| Temporary focused operational/adversarial suite | **8 passed**, 11.8 s; defect reproducers assert the unsafe observed results | [Probe source](evidence/product-ux-codex/probes.spec.ts.txt), [output](evidence/product-ux-codex/adversarial.txt) |
| Additional tab accessibility probe | **1 passed**, 4.2 s; confirms UX-04 | [Output](evidence/product-ux-codex/accessibility.txt) |

The first sandboxed integration attempt could not connect (EPERM; no tests ran); the authorized isolated run passed. Review-probe development had a config-relative global-setup error and one incorrect fixture endpoint; both were corrected before the results above. A later lint run rejected the temporary `.local` TypeScript probes because they were outside the project's tsconfig; the probes were archived as text, removed from lint's input and lint rerun. The intermittent deadlock test passed in this full run, so no remediation investigation was undertaken. The existing bundle-size warning remains (~667 kB JS before compression).

To rerun probes, copy the evidence `.txt` source and [config](evidence/product-ux-codex/playwright.config.ts.txt) to `.local/ux-review-probes.spec.ts` and `.local/ux-review.config.ts`, configure new disposable local `*_test` / `*_e2e` resources and seeded accounts, build, then run `pnpm exec playwright test -c .local/ux-review.config.ts`. The saved source contains nine probes; the first eight and the final accessibility probe were executed in the separate runs recorded above. Passing a defect reproducer is evidence of the defect, not an acceptance pass. Convert its unsafe assertions into prevention assertions when adding release regressions.

## D-038 recommendation and release disposition

**Defer approval of D-038 as currently worded.** Dedicated record pages and native dialogs are reasonable within the existing architecture. The claim that keeping a command hook outside a drawer is sufficient for D-024 is not supported. Amend that consequence to require preservation of the exact pending request, durable recovery across navigation/reload, and exclusion of conflicting commands. Approve the presentation pattern only after UX-01–03 are corrected and independently revalidated. D-038 remains Proposed; this review changes no decision status or policy.

**Before submission:** correct UX-01–03, add prevention coverage, and revalidate the actual integrated release candidate. UX-04 is an optional small accessibility improvement. Better completed-task assignee/history visibility and a globally discoverable pending-work list are future improvements, not new backend assignments from this review.

**Coverage limits / existing limits:**

- Order list and overview hold/stage counts are limited to the newest 200 source-candidate orders (`orders/data.ts:9–15`, `OverviewPage.tsx:34–46,87`). The hold headline does not itself disclose that cap. Claude already owns order pagination during integration; this review records the dependency and does not reopen an implementation assignment. Final review should check aggregate counts as well as list paging.
- Workload shows at most 200 active tasks and labels truncation; order assignees are looked up in that same bounded active list, so completed/omitted tasks show “—” (`FulfilmentPanel.tsx:24–27,125–148`). Master-data selectors are also bounded. These were inspected, not stress-tested beyond their limits.
- Generic manager `useCommand` callers retain no durable pending request; drawer-close protection is not navigation/reload protection. Worker/order localStorage and adjustment/planning sessionStorage have different persistence scopes. Cross-tab coordination, storage denial/corruption and browser-profile loss were not exercised. Returning to an active partial task was tested; discovery of a completed task's unresolved response from the queue was not.
- Chromium only; no physical scanner/phone, screen reader, other browser, load, CI, hosted deployment, image rehearsal or provisioning simulation. Existing D-036 remains open and unchanged; passing tests is not approval of a new abnormal-departure policy.
- Findings concern the exact source candidate. Concurrent integration changes, including `b3b0119` fixes and pagination, require their own validation. No implementation fixes or self-approval were performed here.

Review changes: this report, its evidence directory, PROGRESS, TEST_PLAN and AI_JOURNAL. Decisions made: review verdict and recommendations recorded here; no product/architecture decision accepted. Remaining blocker: required corrections and independent revalidation of the integrated candidate.
