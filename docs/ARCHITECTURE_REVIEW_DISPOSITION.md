# Independent review disposition

> **Historical record (marked 2026-12-16).** Superseded for the current state by [SUBMISSION](SUBMISSION.md): application `c0e8b48` on `assessment/final`, hosted by the owner. RV-02 remains unresolved. The text below is kept as written.

Both reviewers reported READY WITH REQUIRED FIXES; local dcea84d confirmed, remote not independently checked, no app tests. Owner approved A–G. Original reports are preserved unchanged in [reviews/](reviews/) as [M04_ARCHITECTURE_REVIEW_CLAUDE.md](reviews/M04_ARCHITECTURE_REVIEW_CLAUDE.md) and [M04_ARCHITECTURE_REVIEW_CODEX.md](reviews/M04_ARCHITECTURE_REVIEW_CODEX.md). They were renamed from CLAUDE.md and CODEX.md so agent tooling does not load a review as instructions. These are design resolutions, not verified fixes.

| Claude | Disposition |
|---|---|
| R-01 | DOC-004 before code |
| R-02 | immutable receipt layer |
| R-03 | commitment-linked balance, physical F separate from eligible backing |
| R-04 | derived claims, loss/uncertainty safeguards |
| R-05 | coarse order, repack sequence/void |
| R-06 | lazy expiry and injected clock |
| R-07 | retain short-pick remainder, freeze doubtful stock, no partial cancel shortcut |
| R-08 | private schema and least-privilege runtime |
| R-09 | simplify, parallel only stable contracts; high risk |
| R-10 | receipt/QC ledger; unknown custody included in occupancy and conversion |
| R-11 | coverage, distinct orders, common multi-day workforce window |
| R-12 | explicit migrations, date strings, exact numeric/range checks; reject blind int aggregate casts |
| R-13 | server resolves scan codes |
| R-14 | real PG and invariant oracle, explicit barriers |
| R-15 | hosted smoke, actual provider compatibility pending |
| R-16 | record real loss despite claims; reconcile complete actual departure once |
| R-17 | arrays, immutable identity, settings on warehouse, single availability count |
| R-18 | labelled synthetic demand with distinct-order evidence, env credentials, command seeds |
| R-19 | verify/pin supported LTS tooling |

| Codex | Disposition |
|---|---|
| AR-01 | receipt layers + exact custody |
| AR-02 | no normal independent eligible storage claims; reconcile unsupported claims and freeze uncertainty |
| AR-03 | mandatory start, stop acknowledgement and actual-departure reconciliation |
| AR-04 | ineligible F retained, recovery before replacement, repack |
| AR-05 | unknown physical custody conversion and conservation |
| AR-06 | command/target/payload hash, historical authorization |
| AR-07 | covered dates, distinct orders, common worker window |
| AR-08 | net effective capacity, existing valid claims convert |

AT-18–24 remain P0 despite Codex test prioritization labels. Provider/library claims unverified; test during foundation. No additional review required before unrelated foundation; independent code validation still required.
