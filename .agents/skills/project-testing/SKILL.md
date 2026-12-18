---
name: project-testing
description:
  "nixie's test facts: the test commands and which ones CI runs, how to test a feature or core-tier
  code on a real SQLite store, and the heavy lane that holds the boundary proofs. Load it beside
  testing before you design, write, run or review a nixie test."
metadata:
  kind: rule-set
---

# nixie testing

## Facts

| Fact          | Where                                                                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Test commands | the `test*` scripts in the root [`package.json`](../../../package.json), and `lanes` in [`rig.config.ts`](../../../rig.config.ts)  |
| Test utils    | `src/test-utils/` in the package that owns what the helper starts, builds or fakes, exported as `./test-utils` when others need it |

## Departures

- Give a test file that spawns a process, installs a scratch workspace or holds a second store
  connection the `.heavy` suffix, though you'd make it an `e2e` test by the "Where each test runs"
  table in the `testing` skill. These tests need the heavy lane's 60 s limit, and CI runs them after
  each merge. The boundary proofs run on every pull request too, as the `project-ci-design` skill
  says.

## Test commands

| Files                                                            | Command                     | In CI                        |
| ---------------------------------------------------------------- | --------------------------- | ---------------------------- |
| the boundary proofs: `turbo.heavy.test.ts` and its helper's test | `bun run test:heavy <file>` | every pull request, main     |
| every other `*.heavy.test.ts`                                    | `bun run test:heavy <file>` | `main.yml`, after each merge |
| every other `*.test.ts`: the unit tests                          | `bun run test <file>`       | every pull request, main     |

- Leave the related unit tests to the pre-push hook, which runs them for the files you push. Don't
  run `bun run test:related` by hand first. When it says `origin/main` is missing, run
  `git fetch origin main` and push again.
- Run each test from the repo root. The root `bunfig.toml` preloads the matchers, so a run inside a
  package fails on a matcher it can't find.
- Name each test file you run. Outside CI, rig refuses a folder, a lane or the whole suite, and the
  test preload refuses a bare `bun test` that names no test file. rig runs only files that git
  tracks, so `git add` a new test file first.
- When a test starts a file as a child process by its path, add that file to the package's `entry`
  in [`knip.json`](../../../knip.json), because knip can't follow a path in a string.

## Tests on real SQLite

- Run storage code against the real SQLite store, never a stand-in, because a stand-in can't run the
  SQL that Kysely builds.
- Test a feature on the real kernel with `startTestHost` from `@heynixie/kernel/test-utils`, in a
  test file beside the code. It runs the feature's migrations on the test's own store, with a manual
  clock and repeatable IDs.
- Test core-tier code on a store from `createTestStore` in `@heynixie/storage/test-utils`, beside
  the code.
- Never list `@heynixie/store-sqlite` in a core or feature package, even as a dev dependency,
  because `turbo boundaries` counts dev dependencies. Neither `startTestHost` nor `createTestStore`
  needs it.
- Test pure logic beside its module in the package itself, with plain values.
- Run the store contract suite from `@heynixie/storage/test-utils` in `adapters/store-sqlite`.

## The boundary proofs

- [`turbo.heavy.test.ts`](../../../turbo.heavy.test.ts) copies the repo's boundary config into a
  scratch workspace, adds one violation per test, and runs `bun run boundaries`, lint, the name
  check and a typecheck there. When you add or change a tag rule or a lint zone, add the violation
  it refuses to that file, and check that the test fails with the rule loosened.

## Time limits

- Never set a time limit in a test. rig gives each test its lane's limit, and the
  `zgeoff/max-test-timeout` lint rule fails a limit above the lane's.
