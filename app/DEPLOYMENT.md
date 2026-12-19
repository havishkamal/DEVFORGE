# DevForge App deployment checklist

This is an implementation checklist, not a claim that deployment is complete.

1. Manually create a GitHub App in GitHub Developer settings, using `manifest.json` as the configuration reference. Replace the domain placeholders with your real HTTPS application URL. This file is a settings template, not a complete manifest-registration handshake.
2. Configure repository permissions: Actions read, Contents read, Metadata read, Pull requests read. Subscribe to push, pull_request and workflow_run events.
3. Set a random webhook secret and store it as `GITHUB_WEBHOOK_SECRET`.
4. Generate a private key and store the PEM as `GITHUB_PRIVATE_KEY`; store the numeric App ID as `GITHUB_APP_ID`.
5. Set `GITHUB_APP_SLUG` to the slug GitHub assigns to the registered App.
6. Build and deploy `Dockerfile.app` to an HTTPS host with a persistent volume mounted at `/srv/devforge/data` and resource limits.
7. Set the App webhook URL to `https://YOUR-DOMAIN/api/webhooks/github`.
8. Install on a disposable test repository. Verify push analysis, pull-request analysis, completed workflow-run analysis, per-repository FailureVault persistence, permission-denied behavior and duplicate webhook handling.
9. Before public launch, add authenticated user sessions, tenant-scoped run access, a durable queue with retry/recovery, a separate resource-limited worker, rate limits, monitoring and backup/restore tests.
10. Complete GitHub Marketplace publisher verification and paid-plan requirements separately. These steps require the publisher's eligible legal/financial account holder.

Never expose a production instance with placeholder credentials. The current dashboard is an anonymized status view and is not a private per-user report console.
