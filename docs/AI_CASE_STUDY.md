# Case study: building a WMS with three AI tools

How one backend engineer with no warehouse experience used AI to learn the domain, then design, build, check and host this system between 12 and 16 December 2026. Every statement links to a record in this repository. No time saving was measured, so none is claimed.

**In short**
- Rules and acceptance tests were approved before any application code.
- Two coding agents built different parts and reviewed each other. Each found serious defects in work whose tests were all passing.
- The visual interface passed an independent review with limitations. The last functional corrections, and the later camera, styling and 3D work, still wait for one, and one release blocker (RV-02) is open. This document says where that matters.
- The owner deployed the application and used it end to end on a phone: the first evidence from outside the agents' machines (section 10).

## Who did what

| Who | Did |
|---|---|
| Owner | Reasoned through the exercises. Approved scope, policies and architecture. Authorised the merges to `main`. Deployed and operated the hosted application, tested it on a phone, and approved or rejected screens |
| Central Command | The coordinating role that issued directives and assignments, relayed by the owner |
| ChatGPT | Taught the domain, drafted requirements and architecture |
| Claude Code | Built the foundation, command kernel, inventory core, part of receiving, the redesigned screens, the visual interface, camera scanning and the 3D view. Reviewed Codex's work. Integrated the release and the submission |
| Codex | Reviewed Claude Code's work. Completed receiving. Built reservations, outbound, recovery and planning |

The tools share no chat history, so the repository documents were their shared memory (D-002, [AGENTS.md](../AGENTS.md)).

## 1. Learning turned into rules

The owner answered concrete problems before seeing the theory. The corrections became rules, and the rules became tests. Three from [AI_JOURNAL.md](AI_JOURNAL.md):

| Owner's first answer | Correction | Rule today | Proven by |
|---|---|---|---|
| Keep the ice cream in the truck until the freezer has space (J-003) | A truck may not stay cold, and planned departures are not free space | Only real stock and pending work count toward capacity | AT-05, AT-23 |
| Accept the good units and ask the supplier for the rest (J-004) | Damaged goods are still in the building; missing goods never arrived | Inspection changes the condition of stock. Only a confirmed removal takes it out | AT-03 |
| Investigate 60 extra units before changing the number (J-005) | Right, and the cause may be an unrecorded move | A short pick freezes the stock and never assumes a loss | AT-10 |

The result was 42 candidate rules, then 29 functional requirements, 16 invariants and 24 acceptance tests for the first release.

## 2. Judgment that stayed with the owner

- **Scope.** Forecasting, cost estimates and weight limits are in. The 3D viewer, the chat assistant and simulated automation wait until the core is correct (D-010 to D-012).
- **Policy.** The owner approved 32 business rules before coding (D-028). For example, a loss uses free stock first, then protects the oldest reservations.
- **Unknown facts stay unknown.** Stock found without a receipt date is never given an invented one (D-035).
- **An open question stays open.** Nobody had decided what happens when goods leave incompletely. Both agents blocked the case and asked (D-036).
- **Release strategy.** See section 6.
- **A freeze, with named exceptions.** After the release candidate the owner froze features, then approved three exceptions: camera scanning, a visual refinement and the 3D view (D-044 to D-046). The 3D view came last, after the core was built and tested, as D-010 intended.

## 3. What the system guarantees, and why

These guarantees come from the exercises: a person can do the work while the network fails, or while a colleague changes the same stock.

| Guarantee | How |
|---|---|
| Stock is never created or lost silently | It changes only through recorded movements. The database refuses direct edits |
| No half-finished action | Stock, task, audit record and result are saved in one transaction, or not at all |
| Two people cannot promise the same goods or space | Business actions in one warehouse run one after the other. This is simple and correct, but it limits throughput (D-016) |
| A repeated request counts once | Each action has a key. The server returns the stored result for a repeat (D-024) |
| Cancelling an order does not move goods on its own | The order stays *Cancelling* until each picked unit is scanned back or recorded as lost |

## 4. Reviews found what passing tests missed

| Review | Tests at the time | Found |
|---|---|---|
| Codex on Claude Code's foundation (J-014) | 93 of 93 passing | **FAIL.** An old password could still create a session during a reset, plus three more defects |
| Claude Code on Codex's operational slices ([review](reviews/FINAL_ACCEPTANCE_REVIEW_CLAUDE.md)) | 438 of 438 passing | **CHANGES REQUIRED.** An order could stay *Cancelling* forever, and a phone could say "recorded" when nothing had moved |
| Codex on those fixes ([review](reviews/FINAL_ACCEPTANCE_REVALIDATION_CODEX.md)) | 270 integration tests passing | **FAIL.** The demo could fill a database that was not the demo. Orders beyond the newest 200 could not be found, a gap in Codex's own earlier code |
| Codex on Claude Code's redesign ([review](reviews/PRODUCT_UX_REVIEW_CODEX.md)) | 476 of 476 passing | **FAIL.** UX-01 to UX-03, below |

In the second review every stock rule held. The database was right, and the person holding the goods was misinformed. Only trying the screens showed that.

### Review findings UX-01 to UX-03

*These are Codex's review findings. The later work packages UX-01 (camera), UX-02 (styling) and UX-03 (3D), in section 10, reused the names by accident.*


| Finding | What happened | Correction |
|---|---|---|
| **UX-01** (most serious) | A manager reported five unexpected units and lost the connection. After a reload, reporting them again stored ten | The request and its key are saved before sending. Until it is settled, the manager can only retry it or check it, also after a reload or in a second tab |
| **UX-02** | One part of the order page ignored an unsettled action in another part | All actions on an order share one lock |
| **UX-03** | A cancelled order said its goods had been returned when they had been recorded as lost | The page now states only what is known |

The redesign had a test for lost answers, and it passed. It repeated the identical form, so it did not cover a reload. The corrections have 12 new browser tests, based on Codex's own reproductions.

**Status: corrected and tested by the author, not accepted.** A later check with a fresh context found four more ways to lose or repeat an answer (RV-01 to RV-04, J-035, J-036). They were corrected too, but the owner reports that Codex's check of the release ended in FAIL and that RV-02 is unresolved.

## 5. The tests were tested too

- Four faults were put into the command kernel one at a time. The intended tests caught each one (J-017).
- Five of the six session tests were shown to fail on the original code (J-015).
- One unexplained CI failure was investigated and led to a real bug that lost a user's edit. Whether it caused that failure was never established, and the journal says so (J-021).
- A test that failed at random had assumed which of two transactions PostgreSQL would stop. It was rewritten so that the victim is fixed, not retried until green (J-032).
- A secret scan that had silently checked no files was marked invalid and repeated (J-021).

### A demo can be too small to show the truth

The owner asked Claude Code to check its own new visual interface (J-040), and then to correct what it found (J-041).

- With the demo's 9 locations everything looked right. With 247 scripted locations the control tower was nine screens long, expired goods stood behind 51 nearly full places, and orders could not be released at all.
- A script compared over 9,600 figures with the database and found no error. Repeated after a rehearsal of the demo, it found one: picked goods shown as waiting for putaway. The first data had never contained that situation.
- The five corrections have tests, and the six browser tests for them were shown to fail on the old screens.

## 6. Parallel work, and what it cost

Each agent worked in its own branch and directory, against contracts frozen beforehand. That let receiving and reservations progress at the same time.

**The debt.** Later work was stacked on work that nobody had accepted. By 15 December there were four open pull requests and three more branches. Merging them one by one no longer made sense, because the later ones contained the earlier ones.

**The change.** The owner stopped new branches, put one release branch in place of all of them, and moved the backend clean-up to after the merge.

**What integration showed** ([handoff](RELEASE_INTEGRATION_HANDOFF.md))
- Git reported conflicts in five files. Two further clashes appeared only when the tests ran.
- For every pull request, its last commit was checked to be inside the release, and its files and test names were compared.
- Reviewing Codex's fix, Claude Code found that an environment variable could still redirect the demo reset to another local server (RI-01). It was fixed.

## 7. Growth of the checks

| Milestone | Unit | PostgreSQL integration | Browser |
|---|---|---|---|
| Foundation, after fixes | 33 | 62 | 4 |
| Command kernel | 71 | 100 | 4 |
| Inventory core | 132 | 146 | 7 |
| Receiving and reservations merged | 145 | 210 | 13 |
| Outbound and recovery | 150 | 240 | 15 |
| Planning | 157 | 262 | 19 |
| Final acceptance | 158 | 270 | 21 |
| Codex's corrections (one branch) | 178 | 334 | 23 |
| Redesigned screens (parallel branch) | 179 | 270 | 27 |
| Release, both merged | 210 | 335 | 43 |
| Release, after the final revalidation | 212 | 335 | 51 |
| Visual interface | 241 | 335 | 59 |
| Final candidate, after its quality check | 253 | 336 | 65 |
| Submitted application `c0e8b48` (camera, styling, 3D) | 330 | 336 | 76 (one intermittent camera-test failure in an earlier run) |

Source: [TEST_PLAN.md](TEST_PLAN.md) §8 and FINAL-DELIVERY-01. The counts show coverage growing. They are not a quality score: section 4 lists what passing suites missed.

## 8. Checked by the author, independently, or by the owner?

| Area | Result |
|---|---|
| Foundation, command kernel | Codex: passed, and accepted by the owner |
| Reservations, outbound, recovery, planning | Claude Code: changes required. Fixed, and Codex found that the fixes work |
| Demo safety, order paging | Claude Code: passed |
| Inventory core | Merged by the owner. This repository has no separate review report for it |
| Redesigned screens, review findings UX-01 to UX-04, RV-01 to RV-04 | **Open.** Only the author has tested the corrections. The owner reports Codex's release check ended in FAIL; **RV-02 blocks the release** |
| Visual interface (`c226022`) | Codex: **PASS WITH LIMITATIONS**; FVA-01 to FVA-03 open ([report](reviews/FINAL_VISUAL_ACCEPTANCE_CODEX.md)) |
| Camera scanning, styling, 3D view (`c0e8b48`) | **Not independently reviewed.** Owner: camera works on a phone; control tower and 3D approved visually |
| Hosting | Deployed and used end to end by the owner. No agent had access; no load, backup or security test |
| Scanner hardware, real users, real data | **Not tested by anyone** |

## 9. What did not work well

- **Review fell behind.** Three serious defects reached the candidate that was meant to be final.
- **Reviewers also fixed what they found.** Those fixes then needed another reviewer.
- **The demo and hosting came last.** The owner deployed the day before the deadline, from a branch, while RV-02 was open. It worked, but there was no time left to act on what hosting might have found.
- **The journal fell behind on the busiest day.** Six steps on 15 December had no entry until the submission audit added them from the commits (J-041A to J-042A).
- **Readability was not uniform.** Some later backend code is too dense. Codex measured it, including its own, and the [clean-up plan](BACKEND_QUALITY_PLAN.md) follows the merge.

## 10. After the release candidate: the hosted application, the phone and the owner's eye

**Hosting.** The owner deployed the application on Railway with Supabase PostgreSQL, using the guide the agents had rehearsed only locally ([DEPLOYMENT](DEPLOYMENT.md), J-041E). The agents never had access. The address is in the [README](../README.md).

**Camera scanning, two observations.**
1. The owner tried the hosted application on a phone and found no camera scanning: scan fields took typed input only (J-041E).
2. Camera scanning was then built (D-045, J-043): ZXing decodes on the device, a decoded code only fills the field, and nothing is sent until the worker confirms. The automated test uses Chromium's synthetic camera. The owner then scanned labels on a phone on the hosted application, successfully (J-047). Which formats and failure cases were tried was not recorded, so none is claimed.

**Screens judged by looking.**
- The agents' own screenshots caught defects that tests did not: a stale build shown as new, a cut-off line at 1280 px, a 3D camera angle that drew the warehouse as a thin strip (J-044, J-045).
- The owner's eye overruled the agent: the first control tower of UX-03 followed the written assignment, but the owner sent a mockup image, rejected that version and wrote an exact specification (UX-03A-R1, J-045). The owner then approved the screenshot, kept the per-location capacity indicators, and again ruled out a zone-level percentage.
- A rounding defect surfaced during that work: `(57 / 100) * 100` is `56.99999999999999` in JavaScript, so 57 of 100 units read "56%" (J-045).

**The owner's end-to-end run** (J-047). On the hosted application running `c0e8b48`, the owner ran the full inbound-to-outbound lifecycle and reconciled identified inventory to exactly 98 units, and milk to exactly 26.

## 11. Working limits: context, quota and Git

- **Context.** Agents lost their conversation when it grew too long and continued from summaries; the repository documents carried the state (D-002). Once, a fresh context was used on purpose to revalidate the author's own work, and it found four blockers (J-035). It still was not a second opinion.
- **Quota.** Handoff prompts were kept small for a reviewer's limited quota ([FINAL_HANDOFF](FINAL_HANDOFF.md)). Codex completed Claude Code's uncommitted receiving work in place (J-022).
- **Git.**
  - Stacked, unaccepted branches had to be converged into one (section 6).
  - Agents on separate branches reused identifiers: decision D-039, and the names UX-01 to UX-03.
  - A CI failure went unnoticed for hours (J-042A).
  - Polling a rate-limited public API locked the agent out until the owner checked by hand (J-046).
  - The submission is one branch, `assessment/final`, with every earlier branch kept ([SUBMISSION](SUBMISSION.md)).

## 12. Where human judgment corrected the AI

| Situation | AI's position | Owner's correction |
|---|---|---|
| Incomplete departures (D-036) | Both agents blocked the case and asked | The owner kept it as a documented limitation rather than inventing a rule late |
| Branches (section 6) | Agents kept stacking work | One release branch; no new branches; clean-up after the merge |
| Hosting | Deploy from `main` after RV-02 | The owner deployed a labelled staging environment early, which allowed the phone test |
| Control tower (UX-03A-R1) | The agent's reading of the written assignment | Rejected; the owner's own specification was built |
| Journal | Entries fell behind on 15 December | The owner required that every AI-assisted step be recorded; the gaps were filled from the commits |

## What we would repeat, or do earlier

1. Write rules and acceptance tests before code.
2. Let one AI build, and a different one try to break it.
3. Require a failing test before trusting a fix.
4. Accept and merge each slice before stacking the next one.
5. Record failures and unknowns next to the results.
6. Put the product on a real host and a real phone early: the owner's first phone check found a missing feature.
7. Keep the journal current on the busy days too.
