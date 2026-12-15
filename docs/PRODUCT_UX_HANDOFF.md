# PRODUCT-UX handoff

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

> **Later:** merged into `claude/release-integration` ([handoff](RELEASE_INTEGRATION_HANDOFF.md)). The order list is now paged and filtered by the server, so the "Paging and filters" wish below is met. The text below is unchanged.

Branch `claude/product-ux`, from `45daa6e`. Local commit only; not pushed. Independent review is pending.

The manager and worker interface was redesigned in `apps/web`. The API, contracts, database and dependencies are unchanged, and so is the open D-036 behaviour.

## What changed

| Area | Now |
|---|---|
| Shell | Grouped navigation with icons, current section, open-exception count. On a phone the menu is a drawer |
| Overview | Exceptions, held orders, waiting tasks, stock position, order stages, inbound progress, workload, fullest locations. Each count opens the matching records. All figures come from existing endpoints |
| Stock figures | Physical, available, reserved and unidentified custody are always shown apart, on the overview and in Inventory |
| Orders | A filterable list, plus one page per order with a progress line, the next steps, lines, recovery and cancellation. Cancellation and each recovery form have their own reason field; they used to share one |
| Inbound, adjustments, zones, tasks, exceptions | Tables first. Forms open in a drawer; destructive actions ask for confirmation and are red |
| Planning | Summary figures, section links, stock against demand per SKU, staffing gap, units without a cost. A banner marks synthetic history |
| Audit trail | Readable old → new values. The raw record is under "Technical details" |
| Worker | Large scan fields and buttons, route and remaining quantity first. Recorded, held and unanswered results look different |

## Before and after

Both sides use the same synthetic demo data.

![Overview](screenshots/product-ux/overview.png)
![Order](screenshots/product-ux/order.png)
![Inbound](screenshots/product-ux/inbound.png)
![Planning](screenshots/product-ux/planning.png)
![Audit trail](screenshots/product-ux/audit.png)
![Adjustments](screenshots/product-ux/adjustments.png)
![Drawer and confirmation](screenshots/product-ux/dialogs.png)
![Worker](screenshots/product-ux/worker.png)

## For the reviewer

- **Drawers and retries.** The hook that holds a command's Idempotency-Key lives outside its drawer ([`command-dialog.tsx`](../apps/web/src/components/command-dialog.tsx)). Closing and reopening after a lost answer reuses the key. A browser test proves it.
- **Worker and order commands** still use the persisted request in [`pending-command.ts`](../apps/web/src/lib/pending-command.ts), which is unchanged.
- **Old links** of the form `/manager/orders?order=<id>` open the new order page.
- **Shared components** are in [`components/`](../apps/web/src/components), status names and colours in [`lib/labels.ts`](../apps/web/src/lib/labels.ts).
- **Audit values** come from [`audit/changes.ts`](../apps/web/src/features/audit/changes.ts), which has unit tests. A change it cannot describe says so and still shows the raw record.

## Validation

Details and failures are in [TEST_PLAN](TEST_PLAN.md) §8.

- Lint, typecheck and build pass.
- 179 unit tests and 27 browser tests pass. Six browser tests are new.
- Integration: six of eight runs passed all 270 tests. Two runs failed the same deadlock test, which depends on timing. The backend is identical to `45daa6e`.

Existing browser tests changed only where a step moved, for example "New adjustment" before its form. Their assertions were kept or made stricter.

## Backend changes that would improve the interface

None was made, and nothing above depends on them.

| Wish | Why |
|---|---|
| Return time, user and balance in the adjustment list | The screen joins adjustments to the movement list, so older rows can lack these details |
| Paging and filters for the order list | Only the 200 most recent orders are listed, and the tab counts cover only those |
| Assignee on an order's tasks | The order page looks it up in the active task list |
| Mark committed stock in an expectation's goods | Picked goods at packing still offer "Put away…", as before. The server decides |
| Names next to ids in audit records | Some records show only a short id |

## Limitations

- Checked in Chromium only, at 1440 and 390 px. Not checked with a physical scanner, a real phone or a screen reader.
- The web bundle is about 670 kB before compression. The build's size warning was there before.
- Light theme only.
