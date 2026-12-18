# Marketplace preparation

This document tracks the release process; it does not mean the Action has been
published or approved.

## Product identity

- **Product:** DevForge
- **Action name:** DevForge Toolkit
- **Tagline:** Five developer checks, one GitHub Action
- **Description:** DevForge remembers CI failures, checks documented setup
  instructions, audits GitHub Actions workflows, maps recognised settings and
  estimates code-change impact.
- **Suggested category:** Continuous integration or Code quality (confirm the
  available categories in the Marketplace form).

## Current release status

- Public repository and root `action.yml`: present.
- Automated tests and fixture validation: previously passed on GitHub Actions.
- Real-repository test: previously completed successfully on a separate test
  repository. This is useful evidence, not proof of compatibility with every
  project or environment.
- Dedicated GUI/dashboard: not included in the current GitHub Action.
- Official version tag/release: not created.
- Marketplace listing: not submitted.

## Repository checklist

- [ ] Confirm repository visibility is Public.
- [ ] Confirm Issues are enabled.
- [ ] Add a concise repository description and relevant topics.
- [ ] Enable private vulnerability reporting if available.
- [ ] Review the current GitHub Marketplace publishing requirements.
- [ ] Confirm account security and eligibility requirements.

## Submission checklist

- [ ] All required workflow checks are green on the final commit.
- [ ] Test the documented installation example in a separate repository.
- [ ] Review README, licence, security notes and examples.
- [ ] Create a versioned release (for example, `v1.0.0`) only after the
  release candidate has passed.
- [ ] Select the Marketplace publication option in the release form, if
  eligible, and complete the required account-owner steps.

## Versioning

Use `vMAJOR.MINOR.PATCH`: patch for compatible fixes, minor for compatible
features, major for breaking changes. If maintaining a moving major tag such
as `v1`, update it deliberately after each compatible v1 release and verify
that it points to the intended commit.

## Commercial model

Publishing a GitHub Action does not automatically create paid checkout or
subscription functionality. Any sponsorship or paid offering is separate and
has its own eligibility and setup requirements.
