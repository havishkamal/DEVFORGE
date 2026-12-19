# DevForge

**Five developer checks, one GitHub Action.**

DevForge analyses a GitHub repository and publishes a readable summary plus Markdown and JSON reports on the workflow run. It requires no separate server, paid service or installation step in the consuming project.

| Tool | ID | What it tells you |
|---|---|---|
| FailureVault | `failurevault` | Has this CI failure happened before, and was a resolution recorded? |
| CleanRoom | `cleanroom` | Do documented setup instructions match files in the repository? |
| WorkflowWaste | `workflowwaste` | Which common GitHub Actions inefficiencies may be worth reviewing? |
| ConfigGraph | `configgraph` | Where are recognised settings defined and referenced, without printing their values? |
| ChangeRadar | `changeradar` | Which files may be affected by a change, based on recognised imports? |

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
| `tools` | all enabled tools | Comma-separated tool IDs; `all` selects all five |
| `config` | `.devforge.yml` | Settings file |
| `fail-on` | `none` | `error` or `warning` makes the job fail on findings |
| `report-dir` | `devforge-report` | Where report files are written |
| `github-token` | workflow token | Reads job logs and changed files where permitted |
| `cleanroom-execute` | `false` | Opt-in: run supported README commands in Docker |
| `vault-storage` | `file` | `file`, or `branch` (opt-in) |
| `vault-path` | `.devforge/failure-history.json` | History file |
| `vault-branch` | `devforge-data` | History branch |
| `run-id` | current or triggering run | Run that FailureVault reads |
| `log-file` | empty | Read a saved log instead of the API |
| `base-ref`, `head-ref` | from the event | Commits that ChangeRadar compares |

## Outputs and reports

The Action exposes `status` (`passed`, `findings`, `failed`), `errors`,
`warnings`, `findings`, `report-path` and `json-path`. Each enabled tool
writes its own `<tool-id>.md` and `<tool-id>.json`; combined reports are
written as `report.md` and `report.json`.

## Permissions

Start with the minimum permissions needed by the selected tools:

| Feature | Permission |
|---|---|
| Static repository checks | `contents: read` |
| FailureVault reading job logs | `actions: read` |
| ChangeRadar pull-request API fallback | `pull-requests: read` |
| FailureVault branch storage | `contents: write` |

Grant `contents: write` only when you intentionally enable branch storage.
Do not use a broad personal access token for routine runs.

## FailureVault memory

- Use [examples/failure-memory.yml](examples/failure-memory.yml).
- `branch` storage keeps history between runs on the `devforge-data` branch.
- `file` storage writes on the runner. It is lost when the run ends unless you
  save it yourself; runner-local files are not persistent storage.
- Retention defaults to 500 entries and 365 days since last seen (both configurable).
- To record a fix, add a line to `.devforge/resolutions.yml`:
  `"the-fingerprint": "what fixed it"`.
- Anyone who can read the repository can read the history. Redaction is pattern
  based and cannot guarantee removal of every possible secret. Treat logs and
  reports as potentially sensitive.

## Safety and execution

- DevForge does not intentionally edit source files or workflow definitions.
- ConfigGraph reports setting names and locations, not their values.
- CleanRoom command execution is **off by default** and must be explicitly enabled
  in the workflow. Only a limited set of command shapes is eligible.
- When enabled, CleanRoom runs commands in Docker against a temporary project
  copy. It does not pass the GitHub token or host environment variables into the
  container. It excludes common credential files and local credential folders.
- The container has network access because package installation commands may
  need to download dependencies. Docker isolation is not a guarantee that an
  untrusted setup script is safe. Enable execution only for repositories you
  trust. See [Security](docs/SECURITY.md).

## Supported scope and limitations

DevForge is a collection of repository checks, not a universal static analyser.
Results are rule- and pattern-based; findings can be missed or incorrectly raised.
Review recommendations before changing a project.

| Tool | Main inputs | Important limits |
|---|---|---|
| FailureVault | GitHub Actions failed-job logs, or a supplied log file | Depends on accessible logs and recognisable error text; matches are hints, not proof |
| CleanRoom | README and recognised setup documents/commands | Checks known command patterns and common project manifests across major ecosystems; it does not reconcile every ecosystem's dependency imports or understand every shell |
| WorkflowWaste | YAML files in `.github/workflows/` | Rule-based checks; does not follow reusable workflows or composite actions |
| ConfigGraph | Recognised environment, JSON/YAML, TOML, XML, properties, INI and Compose settings | Does not fully understand code-defined or dynamically generated configuration; dynamic references may be missed |
| ChangeRadar | Git changes and static local dependencies in JavaScript/TypeScript, Python, Go, Java/Kotlin, C#, Rust modules, Ruby relative requires, PHP relative includes and C/C++ quoted headers | Pattern-based only; aliases, dynamic imports, reflection, macros, generated code, databases and network dependencies may be missed |

Additional limits:

- Designed for GitHub-hosted Ubuntu runners. Windows, macOS and self-hosted
  runners are not currently verified.
- Files over 1 MB and symbolic links are skipped by repository file scanning.
- ChangeRadar language support is static and convention-based; Unity/Unreal-specific project semantics and build pipelines are not analysed. ChangeRadar requires enough Git history to compare commits; use
  `actions/checkout` with `fetch-depth: 0` when needed.
- Reports are estimates and should not replace code review, CI tests or security tools.

## Developing and testing

Node.js 22 or newer. No packages need to be installed for the test suite.

```bash
npm test
```

See [Architecture](docs/ARCHITECTURE.md), [Testing](docs/TESTING.md),
[Beginner guide](BEGINNER_GUIDE.md), [Security](docs/SECURITY.md) and
[Marketplace preparation](docs/MARKETPLACE.md).

## Licence

MIT. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).


See [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md) for the detailed compatibility matrix and known gaps.
