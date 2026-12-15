# Final visual acceptance evidence

Independent Codex execution on application `c2260222741a182ebdd13d91cd148ee7cc3e707e`, 2026-12-15. See [report](../../FINAL_VISUAL_ACCEPTANCE_CODEX.md).

- `validated-scenarios.json`: 23 distinct passing groups. Raw JSON/logs preserve earlier failed attempts.
- `baseline-corrected.log`: standard-demo SQL, keyboard/table and 16 responsive combinations. `results-baseline.json` preserves the initial mistaken Table-radio selector; the actual control is a button.
- `corrections.log`: worker refusal/offline/reload/retry and three-zone date checks passed. Outbound used the wrong assignee label. Setup then stopped when unknown-weight goods were correctly refused at a weight-limited location.
- `resume.log`: corrected assignee, 390px partial pick, 231-location/15-zone fixture, attention grouping, late selections and unknown/blocked/error states. An incorrectly named legend-list assertion failed after the actual pick had succeeded.
- `final-probes.log`: corrected legend scope confirms quantities, picked receipts, unknown fallback, positive putaway control, incoming/unidentified capacity and 20 busy responsive combinations. Later error-envelope and planning-control assertions needed correction.
- `final-resume.log`: valid API error envelope verifies staging retry; actual Demand evidence select verifies planning; contrast sample passes.
- `accessibility-hold.log`: border measurements, focus observation and 390px held-result/no-movement check.
- `nontext-contrast.json`: computed CSS colors converted through browser Canvas to sRGB luminance; identifies FVA-01. `contrast.json` is the separate text sample.
- `source-integrity.json`: archived tracked candidate files matched Git; pre-existing evidence hashes unchanged. `scope-verification.txt` records protected-path and published-HEAD differences.
- The four `*-at-ce200621.md` author-input snapshots remain local and are excluded from publication. They duplicate the pinned published inputs and include separate release-blocker context.
- `*.png` / matching `*.txt`: actual screenshots/rendered text. Full-page captures do not replace viewport assertions.
- `review-*.mjs.txt`: executed independent harnesses; credentials come from environment variables. No credential file retained.

Node 24.24.0 / pnpm 10.34.10, existing matching dependencies copied into an exact Git archive. Install log records an incomplete offline package store. The first restricted demo launch failed at the tsx IPC listener; authorized local execution succeeded. No production resources used.

These are iterative probes, not a new application test suite or one replay script: resume scripts continue preceding disposable fixture state. Reproduce from a fresh isolated demo database following the sequence above. Earlier failures are retained harness/setup defects, not hidden application passes. Tile-border contrast remains a finding; unavailable WebKit and screen-reader coverage remain explicit.

## Publication preparation

Owner-authorized documentation publication only; no additional application tests were run. All 13 ignored visual `.log` files were read before explicit staging. Publication retains the independent results, screenshots, synthetic API data and harness evidence. No credentials or personal contact information were found. PNGs contain no text/EXIF metadata; displayed account names are synthetic demo labels.

The local home-directory prefix in `second-browser.txt` is redacted as `<USER_HOME>`. The unrelated 271-entry `columns` schema listing is omitted from the published `baseline-api.json`; all synthetic visual API data remains. Original bytes and the original checksum manifest were preserved in a local temporary backup. Four author-input snapshots remain uncommitted. The earlier functional report/evidence are excluded and unchanged. `SHA256SUMS.json` covers only the publication file set, excluding itself. The cleanup/integrity records describe the completed review before this publication.
