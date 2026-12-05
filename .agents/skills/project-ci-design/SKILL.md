---
name: project-ci-design
description:
  "nixie's test budget and required checks, and how to keep the slow-test paths of the
  compose-recipe job true to the files the recipe reads. Load it beside ci-design before you add or
  change a workflow, a job or a step in nixie."
metadata:
  kind: rule-set
---

# nixie CI design

## Facts

| Fact            | Where                                                                              |
| --------------- | ---------------------------------------------------------------------------------- |
| Test budget     | 3 min, the median of the scripts step in `checks`, as `ci-design` defines it       |
| Required checks | `gh api repos/zgeoff/nixie/rules/branches/main`, the `required_status_checks` rule |

## Departures

- `breaking-change.yml` compares with `against: base`, not the shared default of the last release,
  so a breaking change that merged with its `!` never fails a later pull request, which answers only
  for its own change (principle 4).
- The `config-schema` job sits in `breaking-change.yml`, not in `pr.yml`, because it reads the pull
  request title and `pr.yml` does not run on a title edit.
- Never add `publish` to the `needs` of `release` in
  [`main.yml`](../../../.github/workflows/main.yml): `publish` needs `release`, so the two would
  wait on each other. The `chex-allow release-shape` line above `release` marks this.

## The Compose recipe

- Add a path to the `compose-recipe` entry of `slow-tests` in [`ci.yml`](../../../.github/ci.yml)
  when the recipe in `deploy/compose/`, or the test build of nixie that the `compose-recipe` job of
  [`main.yml`](../../../.github/workflows/main.yml) starts in it, reads a new file. `pick-tests`
  skips the job when no listed path changed, so a missing path lets a change that breaks the recipe
  merge, and the next push that changes a listed path is the first to fail.
