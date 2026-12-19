# DevForge GitHub App

This directory contains the GUI, backend, GitHub App authentication helper and the adapter that invokes the existing five-tool engine.

## Local run

Requires Node.js 24 and a system `tar` executable.

```sh
npm run start:app
```

Open `http://localhost:3000`.

## Required server configuration

Set these as deployment secrets/environment variables. Never commit private keys or webhook secrets.

- `PORT`: HTTP port (default 3000).
- `GITHUB_APP_ID`: numeric GitHub App ID.
- `GITHUB_PRIVATE_KEY`: GitHub App private key in PEM format.
- `GITHUB_WEBHOOK_SECRET`: webhook secret configured in the GitHub App settings.
- `GITHUB_APP_SLUG`: registered GitHub App slug; when set, the dashboard shows an installation link.
- `DEVFORGE_DATA_DIR`: persistent data directory (default `app/data` locally; `/srv/devforge/data` in the provided container).

The App uses a short-lived JWT to mint installation access tokens. Tokens are cached in memory until close to expiry. Installation tokens download the selected repository archive and call the existing engine. Repository contents are read-only. FailureVault history is persisted in the server's mounted data volume, separated by a one-way repository hash.

## Webhook events

- `push`: analyzes the pushed commit.
- `pull_request`: analyzes supported open/update/reopen PR events using the merge commit.
- `workflow_run` with action `completed`: analyzes the workflow's commit and lets FailureVault inspect the completed run's failed jobs/logs.

Webhook deliveries are HMAC-SHA256 verified and duplicate delivery IDs are ignored. Unsupported events are acknowledged and ignored. The FailureVault data branch is not used, preventing recursive App runs.

## Engine integration

The App calls `runDevForge` from `shared/runner.js`; it does not reimplement the tools. Repository archives are checked for unsafe paths, links, excessive entries and expanded size before extraction into a temporary workspace. The workspace is removed after analysis. CleanRoom command execution is forcibly disabled in this web worker. Workflow log inspection requires Actions: read permission. Pull-request file inspection requires Pull requests: read permission.

## Deploy with Docker

Build:

```sh
docker build -f Dockerfile.app -t devforge-app .
```

Run with secrets injected by your hosting provider and a persistent volume:

```sh
docker run --rm -p 3000:3000 -v devforge-data:/srv/devforge/data --env GITHUB_APP_ID --env GITHUB_PRIVATE_KEY --env GITHUB_WEBHOOK_SECRET --env GITHUB_APP_SLUG devforge-app
```

## Current limitations

- The dashboard is a status view, not yet a user-authenticated multi-tenant workspace. It displays anonymized event summaries, not private repository reports.
- Event summaries and FailureVault data persist in a local volume. This is a single-instance file store, not a multi-instance database.
- Webhook jobs run in the web process; durable queue/retry handling and separate worker isolation are still needed.
- Repository archive analysis is limited to 50 MB compressed, 30,000 entries and 300 MB expanded. Resource quotas and a hardened worker are required before arbitrary public installations at scale.
- No check runs or pull-request comments are written back yet.
- Billing, paid plans, subscriptions and Marketplace listing are not implemented.
- The App must be registered, configured with a real HTTPS webhook URL, installed on test repositories, and tested end-to-end before production use.
