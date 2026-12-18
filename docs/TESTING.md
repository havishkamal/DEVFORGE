# Testing

The historical test record is in [TEST_REPORT.md](../TEST_REPORT.md). It describes
the tests and environments used at the time; it is not a guarantee of production
readiness or universal compatibility.

## Checks to run for every release candidate

1. Run `npm test` on the supported Node versions.
2. Run the real-Docker CleanRoom test where Docker is available.
3. Run the five-tool fixture validation.
4. Run the action on at least one separate GitHub repository.
5. Inspect the Markdown and JSON reports, including secret-redaction checks.
6. Confirm the final GitHub Actions run is green on the exact commit being tagged.

The project currently targets GitHub-hosted Ubuntu runners. Other operating
systems and self-hosted runners require separate validation.
