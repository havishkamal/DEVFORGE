# DevForge

**Five developer checks, one GitHub Action.**

DevForge reads your repository and writes a report on the workflow run page.
It needs no paid service, no server and no install step.

| Tool | ID | What it tells you |
|---|---|---|
| FailureVault | `failurevault` | Has this CI failure happened before, and how was it fixed? |
| CleanRoom | `cleanroom` | Do your setup instructions match the project? |
| WorkflowWaste | `workflowwaste` | Which parts of your workflows waste time or minutes? |
| ConfigGraph | `configgraph` | Where is each setting defined and used? |
| ChangeRadar | `changeradar` | What else might this code change affect? |

## Quick start

Create `.github/workflows/devforge.yml` with the contents of
[examples/all-tools.yml](examples/all-tools.yml), replacing `YOUR-USERNAME`.
Then open the **Actions** tab, choose the run, and read the summary.

```mermaid
flowchart LR
  A[Workflow] --> B[DevForge action]
  B --> C[Shared foundation]
  C --> F[FailureVault] & R[CleanRoom] & W[WorkflowWaste] & G[ConfigGraph] & H[ChangeRadar]
  F & R & W & G & H --> O[Summary, report files, outputs]
```

## Choosing tools

Use the `tools` input, for example `tools: workflowwaste, configgraph`.
Leave it empty to run all five, or switch tools off in `.devforge.yml`
(see [examples/devforge.yml](examples/devforge.yml)).

## Inputs

| Input | Default | Meaning |
|---|---|---|
| `tools` | all | Tools to run |
| `config` | `.devforge.yml` | Settings file |
| `fail-on` | `none` | `error` or `warning` makes the job fail on findings |
| `report-dir` | `devforge-report` | Where report files are written |
| `github-token` | workflow token | Reads job logs and changed files |
| `cleanroom-execute` | `false` | Opt-in: run setup commands in Docker |
| `vault-storage` | `file` | `file`, or `branch` (opt-in) |
| `vault-path` | `.devforge/failure-history.json` | History file |
| `vault-branch` | `devforge-data` | History branch |
| `run-id` | current or triggering run | Run that FailureVault reads |
| `log-file` | | Read a saved log instead of the API |
| `base-ref`, `head-ref` | from the event | Commits that ChangeRadar compares |

## Outputs

`status` (`passed`, `findings`, `failed`), `errors`, `warnings`, `findings`,
`report-path`, `json-path`. Each tool also writes `<id>.md` and `<id>.json`.

## Permissions

| Feature | Permission |
|---|---|
| Static checks | `contents: read` |
| FailureVault reading logs | `actions: read` |
| ChangeRadar API fallback | `pull-requests: read` |
| FailureVault branch storage | `contents: write` |

## FailureVault memory

- Use [examples/failure-memory.yml](examples/failure-memory.yml).
- `branch` storage keeps history between runs on the `devforge-data` branch.
- `file` storage writes a file on the runner. It is lost when the run ends unless
  you save it yourself (for example with `actions/cache`, which also expires).
- Retention: 500 entries, 365 days since last seen (both configurable).
- To record a fix, add to `.devforge/resolutions.yml`:
  `"the-fingerprint": "what fixed it"`
- Anyone who can read your repository can read the history. Secrets are masked
  by pattern matching, which cannot catch every secret.

## Safety

- DevForge never edits your source files or workflows.
- Setting values are never printed by ConfigGraph.
- Command execution and branch writing can only be enabled in the workflow file.
- CleanRoom execution uses a container with network access and a copy of the
  project, with no tokens. It runs only `npm ci`, `npm install`, `npm test`,
  `npm run <name>`, `pip install -r <file>`, `pip install .`, `pytest` and
  `python -m pytest` / `unittest`, taken from the README.

## Limitations

- All analysis is rule and pattern based. It can miss things and can be wrong.
- ChangeRadar and dependency checks follow JavaScript/TypeScript and Python only.
- ConfigGraph does not read TOML, XML or code-based configuration.
- Very large files (over 1 MB) and symbolic links are skipped.
- Designed for GitHub-hosted Ubuntu runners. Other runners are untested.

## Developing

Node.js 22 or newer. No packages to install.

```bash
npm test
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/TESTING.md](docs/TESTING.md),
[BEGINNER_GUIDE.md](BEGINNER_GUIDE.md) and [docs/MARKETPLACE.md](docs/MARKETPLACE.md).

## Licence

MIT. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
