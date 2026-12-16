# Marketplace preparation

## Four different things

1. **Library:** the files in this folder. Done.
2. **Working Action:** it has run successfully on GitHub. **Not yet verified.**
3. **Release:** a tagged version, such as `v1.0.0`. Not created.
4. **Marketplace listing:** the release published to Marketplace. Not done.

## Listing text

- **Product:** DevForge
- **Metadata name:** DevForge Toolkit (the form checks that it is unique)
- **Tagline:** Five developer checks, one GitHub Action
- **Description:** DevForge remembers CI failures, verifies setup instructions,
  audits workflows, maps configuration and estimates change impact. Turn each
  tool on or off. No paid services; risky features are opt-in.
- **Primary category:** Continuous integration. **Second:** Code quality

## Requirements

- A public repository with one `action.yml` at its root
- A unique `name`: not an existing action, category, user or organisation
- Two-factor authentication on your account
- Acceptance of the GitHub Marketplace Developer Agreement
- You meet GitHub's Terms of Service, including its minimum age of 13
  (higher where local law requires)

Source: <https://docs.github.com/en/actions/sharing-automations/creating-actions/publishing-actions-in-github-marketplace>
Read it again before publishing, because rules change. Actions that meet the
requirements are published without a manual review.

## Repository settings checklist

- [ ] Visibility: Public
- [ ] Issues enabled
- [ ] Private vulnerability reporting enabled (Settings, Advanced Security)
- [ ] Description and topics added
- [ ] Two-factor authentication on

## Submission checklist

- [ ] "DevForge check" workflow is green
- [ ] One example workflow tried in a second repository
- [ ] README reads correctly on GitHub
- [ ] Release `v1.0.0` drafted with "Publish this Action to the GitHub Marketplace"

## Versions and releases

Use `vMAJOR.MINOR.PATCH`: patch for fixes, minor for new features, major for
breaking changes. Users write `@v1`, so keep a `v1` tag pointing at the newest
`v1.x.x`. On the website: **Releases**, **Draft a new release**, create the tag,
**Publish release**. Create a second release with the tag `v1` (leave the
Marketplace box unchecked). To move `v1` later, delete that release and its tag,
then create it again.

## Money

A Marketplace action has no checkout or paid subscription. Anyone can use it free.
GitHub Sponsors is a separate programme with its own sign-up and eligibility rules.
