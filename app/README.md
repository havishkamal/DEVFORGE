# DevForge GitHub App foundation

This directory contains the first server-backed GUI foundation for DevForge.

## Run locally

Requires Node.js 22 or newer.

```sh
node app/server.js
```

Open `http://localhost:3000`.

Optional environment variables:

- `PORT`: HTTP port (default: 3000)
- `GITHUB_WEBHOOK_SECRET`: webhook secret used to verify GitHub's `X-Hub-Signature-256`
- `GITHUB_APP_ID` and `GITHUB_PRIVATE_KEY`: presence is shown in the status panel only; App authentication is not implemented in this foundation.

## API

- `GET /api/health`: backend and configuration readiness.
- `GET /api/tools`: the five DevForge tool descriptions.
- `GET /api/events`: recent verified webhook event metadata (in-memory only).
- `POST /api/webhooks/github`: validates the webhook HMAC before accepting an event.

## Security and current limits

- Webhook signatures are verified with HMAC-SHA256 and constant-time comparison.
- Request bodies are capped at 1 MB.
- Security response headers and a restrictive content-security policy are applied.
- The browser receives no credentials or private keys.
- Event history is in-memory and is lost when the server restarts.
- This is not yet a production GitHub App: installation authentication, durable tenant-scoped storage, repository access, isolated analysis workers, billing, and end-to-end engine execution are not implemented.
- CleanRoom can execute repository-provided commands in its Action environment. It must not be exposed through this web server until an isolated, resource-limited worker boundary is designed and tested.

The existing GitHub Action and its five tool implementations remain unchanged.
