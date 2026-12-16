# Development log: 16 December 2026

## Batch 1
- Checked Marketplace requirements and the action runtime.
- Created the shared foundation, five tools, `action.yml` and `src/main.js`.
- Wrote fixtures and tests. First run: 53 passed, 1 failed, 1 skipped.
- Fixed: CleanRoom skipped checks after `git clone` followed by `cd`.
- Changed: ChangeRadar applies `exclude` patterns to changed files.
- Added regression tests for both changes (57 tests in total).
- Interrupted by the message limit.

## Batch 2
- Re-ran tests (see `docs/TESTING.md`), including Node 24 and Docker.
- Added documentation, examples, the check workflow and licence; packaged the ZIP.

## Decisions
No install step; failure history on a separate branch is opt-in; command execution
needs Docker; risky switches cannot come from repository settings files.

## Batch 3: quality assurance
- Added coverage review, awkward-input probes, schema and workflow linting, and runs on two public projects.
- Fixed 17 problems, two of them security issues (listed in `TEST_REPORT.md`).
- Modified: shared (files, log, redact, config, imports), all five tools, `action.yml`, one existing test.
- Added: `tests/regression.test.js`, `tests/paths.test.js`, `TEST_REPORT.md`.
- Result: 79 tests; 79 pass with Docker enabled, 78 + 1 skipped without.
