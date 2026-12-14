# Case study: building a WMS with three AI tools

How one backend engineer with no warehouse experience used AI to learn the domain, then design, build and check this system between 12 and 14 December 2026. Every statement links to a record in this repository. No time saving was measured, so none is claimed.

## Roles

| Who | Did |
|---|---|
| Owner | Reasoned through the exercises, approved scope, policies, architecture and merges |
| ChatGPT | Taught the domain, drafted requirements and architecture |
| Claude Code | Built the foundation, command kernel, inventory core and part of inbound; ran the final review |
| Codex | Reviewed Claude's work; completed inbound; built reservations, outbound, recovery and planning |

The tools share no chat history, so the repository docs were the shared memory (D-002, [AGENTS.md](../AGENTS.md)).

## 1. Learning before building
The owner answered concrete problems before seeing the theory, and the corrections became rules. Three from [AI_JOURNAL.md](AI_JOURNAL.md):

- **Full freezer (J-003).** The owner suggested leaving ice cream in the truck. Correction: truck cooling cannot be assumed, and planned departures are not free space. Result: capacity is claimed only by real pending work.
- **Damaged and missing goods (J-004).** Rejected goods are still physically present. Result: inspection results are conditions of stock, and only a confirmed removal takes goods out.
- **A counting difference (J-005).** Sixty extra units in one location may be an unrecorded move, not new stock. Result: a short pick freezes the stock and never assumes a loss.

This produced 42 candidate rules, then 29 functional requirements, 16 invariants and 24 P0 acceptance tests, approved before any application code.

## 2. Independent review found what green tests missed

| Review | Tests were | Found |
|---|---|---|
| Codex on Claude's foundation (J-014) | 93 of 93 passing | **FAIL**: an old password could still create a session during a reset, plus three more defects |
| Codex on Claude's command kernel (J-018) | passing | Pass, with obligations for the next slice |
| Claude on Codex's operational slices ([review](reviews/FINAL_ACCEPTANCE_REVIEW_CLAUDE.md)) | 438 of 438 passing | **CHANGES REQUIRED**: three High defects |

The last review is the clearest example. All inventory invariants held, but an order could stay "cancelling" forever, and a worker's phone could say "recorded" when nothing had moved. The database was right and the person holding the goods was misinformed. Probing the API and using the screens found this; the test suite did not.

## 3. Tests were tested too
- Four faults were injected into the kernel one at a time; the intended tests caught each one (J-017).
- Most security regression tests were shown to fail on the original code (J-015).
- A single unexplained CI failure was investigated and exposed a real lost-update bug in the edit forms. Whether it caused that failure was never established, and the journal says so (J-021).
- A secret scan that had silently checked no files was marked invalid and repeated (J-021).

## 4. Growth of the checks

| Milestone | Unit | PostgreSQL integration | Browser |
|---|---|---|---|
| Foundation, after fixes | 33 | 62 | 4 |
| Command kernel | 71 | 100 | 4 |
| Inventory core | 132 | 146 | 7 |
| Inbound and reservations merged | 145 | 210 | 13 |
| Outbound and recovery | 150 | 240 | 15 |
| Planning | 157 | 262 | 19 |
| Final acceptance | 158 | 270 | 21 |

Source: [TEST_PLAN.md](TEST_PLAN.md) §8. These counts show coverage growing. They are not a quality score.

## 5. What did not work well
- **Review fell behind.** Later slices were stacked before earlier ones were accepted, so three High defects reached the final candidate.
- **The final reviewer also fixed the findings.** Those fixes still need another reviewer.
- **The demo and the hosted environment came last.** Hosting is still untested.
- **One question stays open on purpose.** Nobody had decided what happens when goods leave incompletely, so the agents blocked the case and asked instead of inventing a rule (D-036).

## What we would repeat
1. Write rules and acceptance tests before code.
2. Let one AI build and a different one try to break it.
3. Require a failing test before trusting a fix.
4. Record failures and unknowns next to the results.
