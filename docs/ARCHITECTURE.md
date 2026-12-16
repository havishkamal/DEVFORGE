# Architecture

**Choices:** JavaScript (ES modules) on GitHub's `node24` action runtime; built-in
`fetch` and `node:test`; one bundled library, js-yaml. No framework, build step or
`npm install`, so the files you upload are exactly the files that run.

```mermaid
flowchart TD
  Y[action.yml] --> M[src/main.js] --> R[shared/runner.js]
  R --> C[config.js: inputs and .devforge.yml]
  R --> T[tools/index.js]
  T --> A["five tools: run(ctx)"]
  A --> S[shared: files, redact, yaml, imports, changes, github]
  A --> P[result: status, summary, findings, sections]
  P --> Q[report.js: summary, Markdown, JSON]
```

Each tool exports `{ id, title, run(ctx) }` and receives the repository root, its
own options, the inputs, a logger and a GitHub client. Tools do not import each
other. A tool that throws is marked `failed`; the others still run.

| Path | Purpose |
|---|---|
| `shared/` | Common code |
| `tools/<name>/` | One folder per tool |
| `tests/`, `fixtures/` | Automated tests and sample projects |
| `examples/` | Workflows and settings to copy |
