# DevForge: permanent project notes

## Product (fixed)
One library and one Marketplace offering with exactly five independent tools:
FailureVault (CI failure memory), CleanRoom (setup instruction verification),
WorkflowWaste (workflow efficiency audit), ConfigGraph (configuration lineage),
ChangeRadar (change impact estimate). Do not rename, replace or split them.
The owner is a beginner: explain manual steps simply, one at a time.

## Stack and structure
Node 24 action, ES modules, no install or build step. Only bundled library:
`shared/vendor/js-yaml.mjs`. See `docs/ARCHITECTURE.md`; behaviour is in `README.md`.

## Conventions
- A tool exports `{ id, title, run(ctx) }` and returns `{ status?, summary, findings, sections?, notes?, data? }`.
- A finding is `{ level: error|warning|info, rule, message, file?, line?, why?, suggestion? }`.
- Add tests for every change. Run `npm test`.
- A new input goes in both `action.yml` and `INPUT_NAMES` (a test checks this).

## Security rules
- Risky options are action inputs only, never read from `.devforge.yml`.
- Never run README commands on the host; only allow-listed commands in Docker.
- Read files through `shared/files.js`; redact before printing or storing.
- Never modify the user's source or workflow files.
- Never overwrite a damaged failure history.
