---
name: project-testing
description:
  "nixie's test facts: the unit and heavy lanes, which command runs each test file, which tests CI
  runs, and where test helpers go. Load it beside testing before you design, write, run or review a
  nixie test."
metadata:
  kind: rule-set
---

# nixie testing

## Facts

| Fact          | Where                                                                                                                |
| ------------- | -------------------------------------------------------------------------------------------------------------------- |
| Test commands | the `test`, `test:heavy` and `test:related` scripts in the root [`package.json`](../../../package.json)              |
| Lanes         | `lanes` in [`rig.config.ts`](../../../rig.config.ts), with each lane's time and memory limit                         |
| Test utils    | `src/test-utils/` in the package that owns what the helper starts, builds or fakes                                   |
| CI scripts    | [`.github/ci.yml`](../../../.github/ci.yml), the package scripts every pull request must pass; it runs no heavy test |

## Test commands

| Files                                   | Command                     |
| --------------------------------------- | --------------------------- |
| `*.heavy.test.ts`                       | `bun run test:heavy <file>` |
| every other `*.test.ts`, the unit tests | `bun run test <file>`       |

- Give a test file the `.heavy` suffix when it starts the live model turn, spawns a process or packs
  a tarball. Keep the plain `.test.ts` name on every other test, so it runs in CI.
- Run a heavy test by naming its file. CI runs only the unit tests.

## The tests for your change

- Leave the related unit tests to the pre-push hook, which runs them for the `.ts` files you push.
  When it says `origin/main` is missing, run `git fetch origin main` and push again.
- To rerun your test files, name each one. rig runs only files that git tracks, so `git add` a new
  test file first.
- Run nothing wider. Outside CI, rig refuses a folder, a lane or the whole suite, and says why.

## Time limits

- Never set a time limit in a test. rig gives each test its lane's limit, and a raised limit only
  hides a slow test. The `zgeoff/max-test-timeout` lint rule fails a limit above the lane's.
