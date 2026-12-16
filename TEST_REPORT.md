# DevForge test report, 16 December 2026

## Verdict

**Ready for testing in a real GitHub repository. Not yet proven production-ready:**
it has never run on GitHub's own runners.

## Commands used and results

| Command | Purpose | Result |
|---|---|---|
| `node --check <file>` on each JavaScript file (vendor excluded) | Syntax | 39 files passed (final ZIP copy) |
| `npm ci` | Lockfile matches package.json | Passed, 0 vulnerabilities (there are no npm dependencies) |
| `npm test` (Node 22.23.5) | Main suite | 78 passed, 0 failed, 1 skipped (Docker) |
| `node --test --test-reporter=tap "tests/*.test.js"` (Node 24.24.0) | Action runtime | 78 passed, 0 failed, 1 skipped |
| `DEVFORGE_DOCKER_TEST=1 node --test --test-reporter=tap "tests/*.test.js"` (Node 22) | With container isolation | 79 passed, 0 failed (substitute image, see below) |
| `node --test --experimental-test-coverage --test-reporter=spec "tests/*.test.js"` | Coverage, first round | Used to find untested code; tests were added |
| `actionlint` | Workflow files and examples | Passed |
| `check-jsonschema --builtin-schema vendor.github-actions action.yml` | Action metadata | Failed on icon, fixed, passed |
| `check-jsonschema --builtin-schema vendor.github-workflows <workflows>` | Workflow schema | Passed |
| `node src/main.js` with GitHub-style variables on expressjs/express and pallets/flask | Real projects | All tools ran (FailureVault skipped, no run to read); no source files changed |
| Same, with a simulated pull request event on flask | ChangeRadar | 4 changed, 67 affected, 40 related tests (not checked by hand for accuracy) |
| Same, on a one-commit shallow clone | ChangeRadar | Skipped with a clear `fetch-depth: 0` message |
| Python `unittest` through CleanRoom in a container, passing and failing | Python execution path | Correct results; token variable and `.git` absent inside; host project unchanged |

## Bugs found and fixed

First round: CleanRoom skipped all checks after `git clone` then `cd`.

This round:

| # | Problem | Fix |
|---|---|---|
| 1 | **Security:** a dangling symbolic link allowed writing outside the repository | Links are checked even when their target does not exist |
| 2 | **Security:** log text could still start a runner command (the runner ignores leading spaces) | A visible `>` prefix |
| 3 | Quoted passwords with spaces and `_PASS` names were not masked | New masking patterns |
| 4 | **Publishing blocker:** icon `tool` is not allowed in `action.yml` | `check-square` |
| 5 | An empty `tools:` section was rejected; `enabled: "false"` left the tool on | Accept empty; reject quoted values |
| 6 | `/*` inside a string hid later imports | Narrower comment removal |
| 7 | `const {A} = process.env` reported as dynamic | Excluded |
| 8 | Editor and tool settings files reported as app configuration | Excluded |
| 9 | False "missing folder" after `mkdir` or project generators | Created folders are tracked |
| 10 | `yarn audit`, `yarn why` and similar reported as missing scripts | Built-in command list |
| 11 | Build outputs such as `./bin/app` reported missing | Excluded |
| 12 | Matrix jobs counted as repeat failures within one run | Count once per run attempt |
| 13 | A byte order mark could stay in the first log line | Removed |
| 14 | `Readme.md` not recognised (express) | Case-insensitive names |
| 15 | Test-only environment names caused warnings (flask) | Downgraded or not reported |
| 16 | Advised `cache: npm` where no lockfile exists (express) | Advice now asks for a lockfile first |
| 17 | `cd /tmp/...` was forgotten in the next code block (express) | Remembered until the next heading |

Each has a test in `tests/regression.test.js`, except 4's schema run which is a command above.

## Not executed, and why

| Not tested | Reason |
|---|---|
| A run on GitHub-hosted runners, `uses: ./`, artifact upload | No GitHub repository exists yet |
| Real GitHub API: job logs, data branch, pull request files | Same; only imitation responses were used |
| Example workflows end to end | Same; they were only linted and schema-checked |
| Official `node:24-slim` and `python:3.12-slim` images | Downloads blocked here; local substitutes (Node 22.23.5, Python 3.13) were used |
| `pip install` inside a container, `npm ci` with real packages in a container | No package download from inside containers was attempted |
| Marketplace publishing | Needs your account |
| Windows, macOS, self-hosted runners, very large repositories | Not available |

## Compatibility and permissions

- `action.yml` uses `node24`; `package.json` requires Node 22 or newer. Both versions were tested.
- One bundled library (js-yaml). Nothing is installed when the action runs.
- `actions/checkout@v5`, `actions/setup-node@v5` and `actions/upload-artifact@v6` each declare Node 24.
- Permissions: `contents: read` (static checks), `actions: read` (job logs),
  `pull-requests: read` (changed-file fallback), `contents: write` only for opt-in branch storage.

## Remaining limitations

- Analysis is rule based and can miss problems or raise false alarms.
- WorkflowWaste may suggest timeouts or concurrency that a project has no need for.
- ConfigGraph reports settings read by frameworks as unused, and does not read TOML or XML.
- ChangeRadar and dependency checks cover JavaScript, TypeScript and Python only.
- Masking cannot recognise every secret.

## Every test executed

### changeradar.test.js

- Passed: traces importers, tests and owners
- Passed: warns about deleted files that are still imported
- Passed: dependency file changes and unsupported files
- Passed: changed files in build folders are listed, excluded ones are not
- Passed: depth limit is respected and invalid values rejected
- Passed: malicious refs are not passed to git, and no history means skipped
- Passed: falls back to the pull request API
- Passed: CODEOWNERS rules follow GitHub ordering

### cleanroom.test.js

- Passed: finds the problems in the sample project
- Passed: a correct README produces no findings
- Passed: commands after git clone and cd are still checked and run from the root
- Passed: missing README, bad manifest, other package manager
- Passed: console blocks ignore program output and unknown languages are skipped
- Passed: only safe command shapes are executable
- Passed: container is restricted and receives no environment secrets
- Passed: nothing is executed without opt-in
- Passed: opted-in execution reports failures and stops at the first one
- Passed: without Docker nothing runs on the host
- Skipped here, passed in the Docker run: real Docker isolation

### configgraph.test.js

- Passed: maps definitions to usages and hides values
- Passed: warns about a committed .env file without showing it
- Passed: other languages and workflow secrets
- Passed: lists components affected by a changed configuration file
- Passed: invalid and empty configuration
- Passed: settings can be ignored

### failurevault.test.js

- Passed: same failure with different times and line numbers has the same fingerprint
- Passed: generic lines identify nothing
- Passed: new failure, then recurrence with a recorded resolution
- Passed: re-reading the same run does not count twice
- Passed: damaged history is reported and never overwritten
- Passed: secrets in logs are not stored
- Passed: missing log, bad paths, bad options and no token
- Passed: reads failed jobs from the API and saves to a data branch, retrying conflicts
- Passed: refuses to write history to the main branch

### integration.test.js

- Passed: all five tools run together and write separate reports
- Passed: only selected tools run
- Passed: fail-on turns findings into a failed job
- Passed: one failing tool does not stop the others
- Passed: bad input stops with a helpful message
- Passed: the token is masked and never written to reports
- Passed: action.yml declares exactly the inputs the code reads

### paths.test.js

- Passed: pip, make, docker, go and cargo checks
- Passed: a missing Makefile target is reported
- Passed: properties, ini and Compose definitions
- Passed: invalid YAML gives a readable message
- Passed: Python imports are traced and renames are handled

### regression.test.js

- Passed: a link to a not-yet-existing outside file is refused
- Passed: log text cannot start a command even after spaces or carriage returns
- Passed: quoted passwords with spaces and _PASS names are masked
- Passed: empty "tools:" is accepted and quoted true/false is rejected
- Passed: a "/*" inside a string does not hide later imports
- Passed: destructuring process.env is not reported as dynamic
- Passed: editor settings with comments are not reported
- Passed: folders created by the instructions are not reported missing
- Passed: yarn and pnpm built-in commands are not treated as scripts
- Passed: programs produced by a build are not reported missing
- Passed: matrix jobs with the same error in one run count once
- Passed: byte order mark does not change the fingerprint input
- Passed: README is found in any letter case
- Passed: tool settings and test-only environment names cause no warnings
- Passed: cache advice accounts for a missing lock file
- Passed: the action icon is one GitHub accepts
- Passed: commands run outside the project are not checked against it, until a new heading

### shared.test.js

- Passed: redacts common credential shapes
- Passed: report text cannot inject HTML, links, mentions or table cells
- Passed: log messages cannot inject workflow commands
- Passed: paths cannot leave the repository, including through links
- Passed: binary and missing files are skipped
- Passed: glob patterns
- Passed: tool selection from inputs and config
- Passed: invalid configuration is rejected clearly
- Passed: config file cannot switch on risky options
- Passed: imports are found and resolved
- Passed: GitHub client explains permission errors and needs a token

### workflowwaste.test.js

- Passed: finds inefficiencies and leaves the file unchanged
- Passed: an efficient workflow has no findings
- Passed: large matrix and frequent schedule
- Passed: invalid YAML, empty files and no workflows
- Passed: rules can be ignored

