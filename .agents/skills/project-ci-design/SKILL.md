---
name: project-ci-design
description:
  "nixie's test budget, its required checks and the scripts every pull request must pass. Load it
  beside ci-design before you add or change a workflow, a job or a step in nixie."
metadata:
  kind: rule-set
---

# nixie CI design

## Facts

| Fact            | Where                                                                              |
| --------------- | ---------------------------------------------------------------------------------- |
| Test budget     | 3 min, the median of the scripts step in `checks`, as `ci-design` defines it       |
| Required checks | `gh api repos/zgeoff/nixie/rules/branches/main`, the `required_status_checks` rule |
| PR scripts      | [`.github/ci.yml`](../../../.github/ci.yml), which the shared `checks.yml` runs    |

## Departures

- Run no slow-test job and no main-branch workflow. nixie runs only the pull request checks, so a
  heavy test runs only when you name its file.
