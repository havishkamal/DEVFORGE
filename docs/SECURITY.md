# Security

## Safe defaults

- CleanRoom command execution is disabled unless the workflow sets
  `cleanroom-execute: true`.
- FailureVault branch storage is disabled unless the workflow sets
  `vault-storage: branch`. It requires `contents: write`; prefer a dedicated
  data branch and grant no broader permission than necessary.
- The action does not intentionally change source files or workflow definitions.
- ConfigGraph displays setting names and locations, not values.

## CleanRoom execution

When explicitly enabled, CleanRoom copies the project into a temporary directory
and runs a restricted set of recognised setup commands in a Docker container.
The container drops Linux capabilities, enables `no-new-privileges`, applies
process, memory and CPU limits, and receives no GitHub token or host environment
variables.

The temporary copy excludes Git metadata, dependency/build folders, common
credential files and local state (including `.env*`, `.envrc`, `.npmrc`,
`.pypirc`, `pip.conf`, `.netrc`, Git credential files, common cloud/SSH/CLI
credential directories, NuGet and Bundler credential folders, service-account
JSON files, Terraform state files and symbolic links.

**Network access remains enabled** so package managers can download dependencies.
A setup command may still execute project-controlled scripts and communicate
over the network. Docker is a containment layer, not a promise that untrusted
code is harmless. Do not enable CleanRoom execution for an untrusted repository.
Review the commands and workflow before opting in.

## Tokens and permissions

Use the built-in `GITHUB_TOKEN` with explicit, minimal workflow permissions.
Grant `actions: read` only when FailureVault reads workflow logs,
`pull-requests: read` only when ChangeRadar needs the pull-request API fallback,
and `contents: write` only when branch storage is enabled. Never paste tokens
into issues, logs or reports.

## Reports and stored history

FailureVault history and workflow reports may contain repository paths, error
messages and operational details. Redaction covers common credential patterns,
but cannot detect every secret. Restrict access to reports and the data branch,
and rotate any credential that may have been exposed.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting feature for this repository
when it is available. Do not publish an exploitable vulnerability or a live
credential in a public issue.
