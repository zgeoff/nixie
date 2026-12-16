---
name: project-ci-design
description:
  "nixie's test budget and required checks, what its breaking-change job compares, and why the heavy
  lane runs on every pull request. Load it beside ci-design before you add or change a workflow, a
  job or a step in nixie."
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

- Keep `against: base` in `breaking-change.yml`. It compares with the base and not the shared
  default of the last release, so a breaking change that merged with its `!` never fails a later
  pull request, which answers only for its own change (principle 4).
- Mark a breaking change with `!` in the pull request title. `breaking-change.yml` prints each
  package's name and `exports` map and the checksum of each file in a `src/migrations/` folder, so a
  change to a public entry or a released migration needs it. Keep the command to git and jq, because
  it also runs in a checkout of the base.
- Keep `test:heavy` in [`ci.yml`](../../../.github/ci.yml), so it runs on every pull request, not
  only on main, because the heavy lane holds the proofs that each boundary rule refuses a real
  violation.
- Never add a release, publish or deploy job to `main.yml` without the user's agreement.
