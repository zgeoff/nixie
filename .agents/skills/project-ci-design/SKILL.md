---
name: project-ci-design
description:
  "nixie's test budget and required checks, what its breaking-change job compares, which test lanes
  run after each merge, why pr.yml has a job of its own, where the images job's image check lives,
  and where that job may push. Load it beside ci-design before you add or change a workflow, a job
  or a step in nixie."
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
- Mark a breaking change with `!` in the pull request title, including a change to a package's
  public entry or to a released schema revision. `breaking-change.yml` prints each package's name
  and `exports` map, one line per revision in a `*-schema.ts` file, and one line per Kysely
  migration that the distribution's start applies, each with its owner, its position, its name and
  its checksum. Appending a revision or a migration passes. Editing, renaming, removing or inserting
  before a released one fails without the `!`, because the store refuses to open on any of them. The
  check leaves `testbeds/` out, because a base from before their removal holds testbed revisions
  that were never released. Keep the command inline, because it also runs in a checkout of the base,
  which may predate any script it would call.
- Keep `test-e2e`, `test-docker` and `test-browser` at `always` under `slow-tests` in `ci.yml`,
  because no pull request runs the e2e, docker or browser lane. Find each lane's files, command and
  limit in the `project-testing` skill.
- Keep the step in `test-docker` and `test-e2e` that pulls the tests' image before the tests start,
  because a cold pull would count against the first test's limit.
- Keep `test-imp` at `daily`, because it boots a VM per test and depends on two outside registries.
  To test `v2/standard`, run `gh workflow run main.yml --ref v2/standard -f tests=test-imp`. The
  daily run never tests it, because GitHub starts a schedule only from the default branch.
- Give `test-imp` no secret. It installs a throwaway impd on its own runner, at the version of the
  `@impz/client` pin, and reads the token that impd made.
- Keep `check-kvm.sh` in `scripts/test-imp/` a shell script, though under `ci-design` you'd write it
  in TypeScript. It is impz's own check, and it runs before Bun is installed.
- When a test needs an image that nixie builds, run it in the `images` job, on the digest that job
  built, and skip the test when no image is set. `test-docker` builds no image.
- Keep `v2/standard` in the push trigger of `main.yml`, because the v2 pull requests merge there.
  Under the `ci-design` skill you'd name only `main`. Keep the branch in the push concurrency group,
  though under `ci-design` you'd give every push the same one. GitHub keeps one waiting run per
  group in the whole repo, so in a shared group a push to `v2/standard` would replace a waiting
  release run of `main`. Mark this with the `chex-allow main-run-concurrency` line in `main.yml`.
- Keep the `name-leaks` job in [`pr.yml`](../../../.github/workflows/pr.yml), which makes `pr.yml`
  the repo's own file and not a repo-sync copy (principle 7). `chex ci-plan` refuses
  `check:name-leaks` in `ci.yml` as a shared check, but the shared `checks.yml` never runs it.
- Put the image check, which the images job in `main.yml` runs, and the check of the preview recipe
  in `apps/nixie/src/image/`, though under `ci-design` you'd put step scripts in `scripts/<job>/`.
  Each check signs a device in and reads its operations through the distribution's own API, and a
  root script that imported a package's source would cross a package boundary.

## Releases

- Never add a release, publish or deploy job to `main.yml` without the user's agreement.
- Push the images job's image only to the registry service that the job starts, which ends with the
  job. Log in to no registry from the job, and give it no token that can write a package, so the job
  publishes nothing, as the bullet above requires.
