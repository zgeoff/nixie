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

None.

## The Compose recipe

- Add a path to the `compose-recipe` entry of `slow-tests` in [`ci.yml`](../../../.github/ci.yml)
  when the recipe in `deploy/compose/`, or the test build of nixie that the `compose-recipe` job of
  [`main.yml`](../../../.github/workflows/main.yml) starts in it, reads a new file. `pick-tests`
  skips the job when no listed path changed, so a missing path lets a change that breaks the recipe
  merge, and the next push that changes a listed path is the first to fail.
