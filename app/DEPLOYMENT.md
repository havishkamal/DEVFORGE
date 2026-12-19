# DevForge App deployment checklist

This is an implementation checklist, not a claim that deployment is complete.

1. Create the GitHub App using `manifest.json`, replacing the domain placeholders through GitHub's App registration flow.
2. Configure repository permissions: Actions read, Contents write, Metadata read, Pull requests read, Pull requests read. Subscribe to push, pull_request and workflow_run events.
3. Set a random webhook secret and store it as `GITHUB_WEBHOOK_SECRET`.
4. Generate a private key and store the PEM as `GITHUB_PRIVATE_KEY`; store the numeric App ID as `GITHUB_APP_ID`.
5. Build and deploy `Dockerfile.app` to an HTTPS host with persistent storage and resource limits.
6. Set the App webhook URL to `https://YOUR-DOMAIN/api/webhooks/github`.
7. Install on a disposable test repository. Verify push analysis, workflow-run analysis, per-repository FailureVault persistence, permission-denied behavior and duplicate webhook handling.
8. Add authenticated user sessions, durable tenant-scoped run storage, queue/worker separation, rate limits, monitoring and recovery before public launch.
9. Complete GitHub Marketplace publisher verification and paid-plan requirements separately. These steps require the publisher's eligible legal/financial account holder.

Never expose a production instance with placeholder credentials or a public dashboard that can reveal private repository data.
