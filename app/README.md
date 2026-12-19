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
- `GITHUB_APP_SLUG`: the registered GitHub App slug; when set, the dashboard shows an installation link.
- `DEVFORGE_DATA_DIR`: persistent data directory (default `app/data` locally; `/srv/devforge/data` in the provided container).

The App uses a short-lived JWT to mint installation access tokens. Tokens are cached in memory until close to expiry. Installation tokens are used to download the selected repository archive and call the existing engine. Repository contents are read-only; FailureVault history is persisted in the server's mounted data volume, separated by a one-way repository hash. Repository contents are read-only; FailureVault history is persisted in the server's mounted data volume, separated by a one-way repository hash.

## Webhook events

- `push`: analyzes the pushed commit.
- `pull_request`: analyzes supported open/update/reopen PR events using the merge commit.
- `workflow_run` with action `completed`: analyzes the workflow's commit and lets FailureVault inspect the completed run's failed jobs/logs.

Webhook deliveries are HMAC-SHA256 verified and duplicate delivery IDs are ignored. Unsupported events are acknowledged and ignored.

## Engine integration

The App calls `runDevForge` from `shared/runner.js`; it does not reimplement the tools. The repository is downloaded to a temporary workspace and removed after analysis. CleanRoom command execution is forcibly disabled in the App worker. FailureVault history is stored in the persistent App data volume in a separate hashed folder per repository; no repository write permission is needed. Workflow log inspection requires Actions: read permission.

## Deploy with Docker

Build:

```sh
docker build -f Dockerfile.app -t devforge-app .
```

Run with secrets injected by your hosting provider:

```sh
docker run --rm -p 3000:3000 --env GITHUB_APP_ID --env GITHUB_PRIVATE_KEY --env GITHUB_WEBHOOK_SECRET devforge-app
```

Do not expose the service publicly until a persistent session/database layer, user authentication, per-installation authorization, rate limiting, resource quotas, observability and production deployment protections have been added and tested.

## Current limitations

- The dashboard is a status/operations view, not yet a user-authenticated multi-tenant workspace.
- Event and run history shown in the dashboard is in-memory and resets when the service restarts. FailureVault history itself is stored separately in the repository's `devforge-data` branch.
- Repository archive analysis is currently limited to 50 MB compressed and 30,000 archive entries. A hardened worker with disk, CPU, memory and time quotas is required before processing arbitrary public installations at scale.
- No check runs or pull-request comments are written back yet.
- Billing, paid plans, subscriptions and Marketplace listing are not implemented.
- The App must be registered, configured with a real HTTPS webhook URL, installed on test repositories, and tested end-to-end before production use.
