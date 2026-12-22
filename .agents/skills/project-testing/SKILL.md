---
name: project-testing
description:
  "nixie's test facts: each test lane with its command, its limit and where CI runs it; what the
  test preload does to requests and temp folders; how to test a feature or core-tier code on a real
  SQLite store; when to crash, restart or really kill a host; how to start nixie from a copied
  installed store; how to wait on the model and on workers that wake on a commit; and the boundary
  proofs. Load it beside testing before you design, write, run or review a nixie test."
metadata:
  kind: rule-set
---

# nixie testing

## References

- [The e2e lane](./references/e2e-lane.md): a test that kills nixie.

## Facts

| Fact          | Where                                                                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Test commands | the `test*` scripts in the root [`package.json`](../../../package.json), and `lanes` in [`rig.config.ts`](../../../rig.config.ts)  |
| Test preload  | `preload` in the root [`bunfig.toml`](../../../bunfig.toml), which loads nixie's own from `scripts/test-run/`                      |
| Test utils    | `src/test-utils/` in the package that owns what the helper starts, builds or fakes, exported as `./test-utils` when others need it |

## Departures

- Put a test that kills the real nixie in `apps/nixie/e2e/`. Give any other test file the `.heavy`
  suffix when its tests need a process of their own to be killed, stop on a signal, exit or start
  up, or when they drive a whole nixie. By the "Where each test runs" table in the `testing` skill,
  you'd make such a file an `e2e` test.
- Answer a request with a local server or a stand-in, as
  [Requests and temp folders](#requests-and-temp-folders) says. Under the `testing` skill you'd use
  MSW, which nixie doesn't install.

## Test commands

| Files                                                            | Command                       | Limit | In CI                          |
| ---------------------------------------------------------------- | ----------------------------- | ----- | ------------------------------ |
| the boundary proofs: `turbo.heavy.test.ts` and its helper's test | `bun run test:heavy <file>`   | 5 s   | every pull request, `main.yml` |
| every other `*.heavy.test.ts`                                    | `bun run test:heavy <file>`   | 5 s   | `main.yml`, as `test-heavy`    |
| `*.docker.test.ts`, which need Docker                            | `bun run test:docker <file>`  | 15 s  | `main.yml`, as `test-docker`   |
| `apps/nixie/e2e/*.test.ts`, which kill nixie                     | `bun run test:e2e <file>`     | 15 s  | `main.yml`, as `test-e2e`      |
| `*.browser.test.ts`, which need Chrome                           | `bun run test:browser <file>` | 10 s  | `main.yml`, as `test-browser`  |
| `*.imp.test.ts`, which need a real impd                          | `bun run test:imp <file>`     | 60 s  | never: you run them by hand    |
| every other `*.test.ts` or `*.test.tsx`: the unit tests          | `bun run test <file>`         | 5 s   | every pull request, `main.yml` |

- Before you push, run each heavy, e2e, docker and browser file your change reaches, by name. No
  pull request runs them, apart from the boundary proofs, so yours stays green when you break one.
- Before your first Docker test, pull the tests' image with `bun run ci:test-docker:pull-image`, so
  the pull never counts against a test's limit.
- Before an imp test, set up its impd and variables as
  [the imp tests runbook](../../../docs/runbooks/imp-isolation-tests.md) says. Put a test of what a
  sandbox's guest runs or reaches in the imp lane: `startFakeImp` runs each guest command on the
  host.
- Expect one test in
  [`build-code-feature.docker.test.ts`](../../../apps/nixie/src/code/build-code-feature.docker.test.ts)
  to skip, because it needs the code image. The `images` job in `main.yml` runs it on the image that
  job built. To run it, set `NIXIE_CODE_IMAGE` to a local build of
  [the code image](../../../guests/code/Dockerfile).
- Leave the related unit tests to the pre-push hook, which runs them for the files you push. When
  the hook reports that `origin/main` is missing, run `git fetch origin main` and push again.
- Run each test from the repo root. The root `bunfig.toml` preloads the matchers, so a run inside a
  package lacks them.
- When you add a preload to the root `bunfig.toml`, add it to
  [`apps/web/bunfig.toml`](../../../apps/web/bunfig.toml) too. rig runs the web client's unit tests
  on that list, which adds a browser DOM.
- Name each test file you run. Outside CI, rig refuses a folder, a lane or the whole suite, and the
  test preload refuses a bare `bun test` that names no test file, because the host may have little
  memory. rig runs only files that git tracks, so `git add` a new test file first.
- When a test starts a file as a child process by its path, add that file to the package's `entry`
  in [`knip.json`](../../../knip.json), because knip can't follow a path in a string.

## Requests and temp folders

- Answer a request from a server on a loopback host or a unix socket, or pass the code a stand-in
  for `fetch`. The preload rejects every other `fetch`, and fails the test even when the code
  catches the rejection. Find the hosts that pass in
  [`make-guarded-fetch.ts`](../../../scripts/test-run/make-guarded-fetch.ts).
- Check for yourself that a child process, a `WebSocket`, a raw socket or a redirect from your own
  server reaches no outside host. The preload checks only the URL that the test process passes to
  `fetch`.
- Make each temp folder under `tmpdir()`, and remove it when the test ends. The preload points
  `TMPDIR` at `/dev/shm` when [the host has room](../../../scripts/test-run/read-memory-tmpdir.ts),
  because SQLite waits for the disk on every commit. A folder you leave there holds memory until the
  host restarts.
- Put a test's files in `/var/tmp` when they take hundreds of MB, such as an installed workspace, so
  they don't fill the memory. Name the folder in the test, because the preload replaces a `TMPDIR`
  that you set for the command.

## Tests of the web client's screens

- Render a screen with [`render`](../../../apps/web/src/system/test-utils/render.tsx), which gives
  it what a signed-in page has, except the router. Answer its calls with
  [`buildStubNixie`](../../../apps/web/src/system/test-utils/build-stub-nixie.ts), which runs the
  real client and records each call, so a test can check what the screen sent.
- Write a `*.browser.test.ts` file only for what the unit tests' DOM can't show, such as layout.

## Tests on real SQLite

- Run storage code against the real SQLite store, never a stand-in, because a stand-in can't run the
  SQL that Kysely builds.
- Test a feature on the real kernel with `startTestHost` from `@heynixie/kernel/test-utils`, in a
  test file beside the code. It runs the feature's migrations on the test's own store, with a manual
  clock and repeatable IDs.
- Test the rows a projection builds, live and after a rebuild, with `createProjectionStore` from
  `@heynixie/kernel/test-utils`.
- Test core-tier code on a store from `createTestStore` in `@heynixie/storage/test-utils`, beside
  the code.
- Never list `@heynixie/store-sqlite` in a core or feature package, even as a dev dependency,
  because `turbo boundaries` counts dev dependencies. Neither `startTestHost` nor `createTestStore`
  needs it.
- Run the store contract suite from `@heynixie/storage/test-utils` in `adapters/store-sqlite`.

## Restarts, crashes and kills

- Call `restart` on a `startTestHost` host to test a clean stop: a write in flight commits, and work
  under way hears the abort.
- Call `crash` to test what a kill leaves at one point of a write, a send or a worker's round: the
  write in flight rolls back, and nothing hears an abort. Pass it each feature from a new
  `defineFeature` call, and each service built again, because the crashed host never releases its
  own.
- Expect code that already runs to go on until its next store call or clock sleep. So a test that
  counts model requests can see one more.
- Await the promise that `crash` returns to get the next host. Never await a call to the crashed
  host, because that call stays unanswered. When a feature's code calls `crash` inside a write, hand
  the promise to the test, as
  [these tests](../../../modules/kernel/src/test-utils/create-crash-switch.test.ts) do.
- End a crashed service's own timers, sockets and child processes in the test. `crash` leaves them
  running.
- Kill the real program in `apps/nixie/e2e/`, as [the e2e lane](./references/e2e-lane.md) says, to
  prove that a store file on disk recovers. `crash` can't show that, because its store stays in
  memory.

## Tests that start nixie

- Start nixie on a store from
  [`writeInstalledStore`](../../../apps/nixie/src/test-utils/write-installed-store.ts), which
  installs once per test process and copies the result into each test's folder. To drive the
  assistant, call
  [`startAssistantTestHost`](../../../apps/nixie/src/loop/test-utils/start-assistant-test-host.ts),
  which starts on such a copy.
- Run the real install only in a test of the install, or in a test that needs 2 installs to differ.
  Copies made for the same install time share their root key, installation ID and actor IDs.
- Wait for the model's requests with `waitFor` on the length of `scripted.requests` before you poll
  a store. The requests are in memory, and a store read runs on the thread that the host's own work
  waits for.
- Hold a scripted answer open with its `gate` when the test checks nothing after it. An answer
  commits when it lands, and that commit can start another turn.

## Workers that wake on a commit

- Find the workers that wake on a commit with `git grep wakesOn`. Expect such a worker to do its
  work when another writer commits an event of a kind its `wakesOn` names, or an event on a subject
  of a type it names. It sleeps through every other commit, and through its own commits, except
  after a round that a hold on everything, such as a pause, kept from running: the next commit wakes
  it then.
- Expect every worker to do its work at the due time its last round returned, or after `everyMs`
  when that comes first.
- To test one round of a worker's work, leave `startTestHost` at its default, which starts no worker
  loop. Call `runWorker`, and check the due time it returns.
- To test that a commit wakes a worker, pass `workers: 'running'` to `startTestHost`, leave the
  clock still after the commit, and await `waitForQuiet`. When you move the clock, the test passes
  even if only the timer woke the worker.
- To test that a worker sleeps through a commit, call `recordStatements` on the test host's `store`
  before the commit, await `waitForQuiet` after it, and check that no recorded statement reads the
  worker's table.
- To test that a worker starts work when it comes due, pass `workers: 'running'`, `advance` the
  clock to the due time, then await `waitForQuiet`.
- On a host from `startAssistantTestHost`, move time with `advanceClock`, then `waitFor` the result.
  Use `waitForQuiet` only on a `startTestHost` host, whose store answers with no real I/O.
- When you change what wakes a worker, run each heavy, e2e, docker or browser test file that starts
  nixie or a kernel host, by name. Neither the pre-push hook nor a pull request runs them. Find them
  in this list, and count a file whose child starts the host:

  ```bash
  git ls-files 'apps/nixie/*.heavy.test.ts' 'apps/nixie/e2e/*.test.ts' 'apps/nixie/*.docker.test.ts' 'apps/nixie/*.browser.test.ts' 'migration/*.heavy.test.ts'
  ```

## The boundary proofs

- [`turbo.heavy.test.ts`](../../../turbo.heavy.test.ts) copies the repo's boundary config into a
  scratch workspace, adds one violation per test, and runs `bun run boundaries`, lint, the name
  check and a typecheck there. When you add or change a tag rule or a lint zone, add the violation
  it refuses to that file, and check that the test fails with the rule loosened.

## Time limits

- Never set a time limit in a test. rig gives each test its lane's limit, and the
  `zgeoff/max-test-timeout` lint rule fails a limit above the lane's.
