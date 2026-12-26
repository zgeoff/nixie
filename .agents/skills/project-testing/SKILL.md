---
name: project-testing
description:
  "nixie's test facts: each test lane with its command, its limit and where CI runs it; what the
  test preload does to requests and temp folders; which helper starts the code under test; how to
  test a feature or core-tier code on a real SQLite store; when to crash, restart or really kill a
  host; how to test a web client screen; how to start nixie from a copied installed store, and add a
  feature or a row to it; how to wait on the model and on workers that wake on a commit; and where
  to prove an import edge or a nixie lint rule. Load it beside testing before you design, write, run
  or review a nixie test."
metadata:
  kind: rule-set
---

# nixie testing

## Which helper

Take the first line that fits:

1. A function works something out from its inputs: call it directly.
2. The kernel or a core service does something: use
   [`startTestHost`](../../../modules/kernel/src/test-utils/start-test-host.ts), beside that code.
3. A feature does something, whichever distribution it is in: use
   [`startTestDistribution`](../../../testing/distribution/src/start-test-distribution.ts), beside
   the feature.
4. The standard distribution does something, because of how it is wired or set up: use
   [`startTestNixie`](../../../apps/nixie/src/start/test-utils/start-test-nixie.ts), in
   `apps/nixie`.
5. The real program survives being killed or restarted: write an e2e test, in `apps/nixie/e2e/`.

To choose between 3 and 4, ask: "If someone built a different distribution with this feature, should
this still be true?" When the answer is yes, take 3. When it is no, take 4.

## References

- [The e2e lane](./references/e2e-lane.md): a test that only the real nixie can prove.
- [Web screens](./references/web-screens.md): a screen test, or a new preload.
- [Workers that wake on a commit](./references/workers-that-wake.md): read it before you test a
  worker or what wakes it, or change what wakes one.

## Facts

| Fact          | Where                                                                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Test commands | the `test*` scripts in the root [`package.json`](../../../package.json), and `lanes` in [`rig.config.ts`](../../../rig.config.ts)  |
| Test preload  | `preload` in the root [`bunfig.toml`](../../../bunfig.toml), which loads nixie's own from `scripts/test-run/`                      |
| Test utils    | `src/test-utils/` in the package that owns what the helper starts, builds or fakes, exported as `./test-utils` when others need it |

## Departures

- Answer a request with a local server or a stand-in, as
  [Requests and temp folders](#requests-and-temp-folders) says. Under the `testing` skill you'd use
  MSW, which nixie doesn't install.

## Resource lifetime

- When your test must stop a host, defer each resource's cleanup on one `AsyncDisposableStack` as
  soon as you acquire it, so you release it even if setup fails. Bun runs `onTestFinished` callbacks
  in registration order. The stack reverses that order, stopping the host before removing its
  folder.
- Immediately register stack disposal in `onTestFinished`. Capture only the stack because Bun 1.5
  keeps callbacks until exit. If you capture the fixture, you keep its model requests alive. The
  stack releases its callbacks after disposal.
- In `apps/nixie`, use [`createTestStack`](../../../apps/nixie/src/test-utils/create-test-stack.ts)
  as in [the Google test](../../../apps/nixie/src/google/build-nixie-google.test.ts).

## Test commands

| Files                                                   | Command                       | Limit | In CI                                       |
| ------------------------------------------------------- | ----------------------------- | ----- | ------------------------------------------- |
| `*.docker.test.ts`, which need Docker                   | `bun run test:docker <file>`  | 15 s  | `main.yml`, as `test-docker`                |
| `apps/nixie/e2e/*.test.ts`, which run the real nixie    | `bun run test:e2e <file>`     | 15 s  | `main.yml`, as `test-e2e`                   |
| `*.browser.test.ts`, which need Chrome                  | `bun run test:browser <file>` | 10 s  | `main.yml`, as `test-browser`               |
| `*.imp.test.ts`, which need a real impd                 | `bun run test:imp <file>`     | 60 s  | `main.yml`, as `test-imp`, daily or by name |
| every other `*.test.ts` or `*.test.tsx`: the unit tests | `bun run test <file>`         | 5 s   | every pull request, `main.yml`              |

- Use e2e for kills and checks only the real program can pass. Test nixie in process as a unit
  unless you need Docker, Chrome or impd.
- Before pushing, run affected e2e, docker and browser files by name. PRs skip them.
- Before testing Docker, run `bun run ci:test-docker:pull-image` so the pull takes none of the
  test's time.
- For changes an imp test covers, run `test-imp` on your branch. Pushes and PRs skip it. Follow
  [the runbook](../../../docs/runbooks/imp-isolation-tests.md) for that job or local impd setup and
  variables. Test guest commands and access in this lane because `startHostImpd` runs commands on
  the host.
- Expect one test in
  [`build-code-feature.docker.test.ts`](../../../apps/nixie/src/code/build-code-feature.docker.test.ts)
  to skip, because it needs the code image. The `images` job in `main.yml` runs it on the image that
  job built. To run it, set `NIXIE_CODE_IMAGE` to a local build of
  [the code image](../../../guests/code/Dockerfile).
- Leave related unit tests to the pre-push hook. If `origin/main` is missing, run
  `git fetch origin main` and push again.
- Run the commands above from the repo root, where the scripts live. Name each file. Outside CI, rig
  and the preload refuse broad test runs because memory may be scarce. Run `git add` first for a new
  test, because rig runs only tracked files.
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

## Tests on real SQLite

- Run storage code against the real SQLite store, because a stand-in can't run the SQL that Kysely
  builds.
- Test a feature with `startTestDistribution` from `@heynixie/test-distribution`, in a test file
  beside the code. Test the kernel or a core service with `startTestHost` from
  `@heynixie/kernel/test-utils`. Both run the migrations on the test's own store, with a manual
  clock and repeatable IDs.
- With `startTestDistribution`, work that waits off the event loop, such as compressing bytes, can
  still be running when `advanceTo`, `act` or `attempt` returns. Wait for its outcome with `waitFor`
  from `@zgeoff/testing`. To test that nothing happened, first wait for an outcome that comes after
  the work, then assert.
- Test the rows a projection builds, live and after a rebuild, with `createProjectionStore` from
  `@heynixie/kernel/test-utils`.
- Test core-tier code on a store from `createTestStore` in `@heynixie/storage/test-utils`, beside
  the code.
- Never import `@heynixie/store-sqlite` in a core or feature package, because lint refuses it there
  in tests too. Neither `startTestHost` nor `createTestStore` needs it.
- Run the store contract suite from `@heynixie/storage/test-utils` in `adapters/store-sqlite`.

## Restarts, crashes and kills

- Call `restart` on a `startTestHost` host, or on what `startTestDistribution` returns, to test a
  clean stop: a write in flight commits, and work under way hears the abort.
- Call `crash` to test what a kill leaves at one point of a write, a send or a worker's round: the
  write in flight rolls back, and nothing hears an abort. Pass it each feature from a new
  `defineFeature` call, and each service built again, because the crashed host never releases its
  own. `startTestDistribution` does both by calling your `build` again.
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
- To add an invented feature to the nixie you start, pass `add` to
  [`startTestNixie`](../../../apps/nixie/src/start/test-utils/start-test-nixie.ts). Return the
  feature, and one row for each of its operations. In each row, list every caller the test needs,
  such as `you` for the user's own client. The start refuses a feature whose operation has no row.
- Call an added operation from the user's client with `actByName`, because `act` takes only the
  distribution's own operations.
- Call `buildTestNixie`, from the same file, when the test reads the plan and starts no host.
- As soon as `startTestNixie` returns, defer stopping the host on the [stack](#resource-lifetime)
  because `startTestNixie` registers no cleanup.
- When a test needs something else in the start, add it to the file that holds `startTestNixie`.
  Never add an option to the product's start that only tests pass.
- Run the real install only in a test of the install, or in a test that needs 2 installs to differ.
  Copies made for the same install time share their root key, installation ID and actor IDs.
- Wait for the model's requests with `waitFor` on the length of `scripted.requests` before you poll
  a store. The requests are in memory, and a store read runs on the thread that the host's own work
  waits for.
- Hold a scripted answer open with its `gate` when the test checks nothing after it. An answer
  commits when it lands, and that commit can start another turn.

## Import edges and lint rules

- When you add or change an edge in [`.oxlintrc.json`](../../../.oxlintrc.json), add an import it
  refuses to [`import-edges.test.ts`](../../../import-edges.test.ts), and check that the test fails
  with the edge loosened.
- When you add or change a `nixie/*` lint rule, add the code it refuses to
  [`nixie-plugin.test.ts`](../../../scripts/oxlint/nixie-plugin.test.ts).

## Time limits

- Never set a time limit in a test. rig gives each test its lane's limit, and the
  `zgeoff/max-test-timeout` lint rule fails a limit above the lane's.
