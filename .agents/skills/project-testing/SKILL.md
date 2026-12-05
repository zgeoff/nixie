---
name: project-testing
description:
  "nixie's test facts, the shared testing rules it replaces for the model API lane and the MSW
  server, and its own test topics: the MSW server, the unit tests' prerequisites, the imp, userns
  and model API lanes, time limits, the test build, where e2e code lives, the browser lane, the e2e,
  bundle, e2e browser and restic lanes and the nixie harnesses. Load it beside testing before you
  design, write, run or review a nixie test."
metadata:
  kind: rule-set
---

# nixie testing

## References

- [The browser lane](./references/browser-lane.md): read it before you write, run or debug a
  `*.browser.test.ts` suite.
- [The e2e, bundle, e2e browser and restic lanes](./references/e2e-and-restic-lanes.md): read it
  before you write, run or debug a suite in an app's `e2e/` folder, including a `*.restic.test.ts`
  suite and a journey, or a `*.bundle.test.ts` suite.
- [The nixie harnesses](./references/nixie-harnesses.md): read it before you start nixie in a test,
  in process or as a child process, or write a crash suite that arms fault points.
- [Agent SDK probes](./references/agent-sdk-probes.md): read it before you write a check of an SDK
  behaviour nixie relies on.
- [The heavy unit tests](./references/heavy-unit-tests.md): read it before you add a unit test that
  starts a server, spawns a process, runs Docker or drives a browser, or rename one.
- [Lanes that need a real system](./references/real-system-lanes.md): read it before you run or
  write an imp, model API or GPT-Live test.

## Facts

| Fact          | Where                                                                                                                                                                                                                                                                  |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Test commands | the `test:*` scripts in the root [`package.json`](../../../package.json); `lanes` in [`rig.config.ts`](../../../rig.config.ts) for each lane nixie adds or changes, with its limit. Every other lane keeps its limit from the `testing` skill's "Slow tests" reference |
| Test utils    | [`libs/testing/src/`](../../../libs/testing/src/) for a helper that 2 server packages share; otherwise `src/test-utils/` in the package that owns what the helper starts, builds or fakes                                                                              |

Count as a server package any package the nixie server runs: the server app, a module, an adapter or
a lib.

## Departures

- Run the `*.gpt-live.test.ts` files by hand. CI never runs them. The `sdk-contract.yml` workflow
  runs the `model-api` lane only on a PR that changes the Agent SDK version. This replaces the
  nightly run in the `testing` skill's "Where each test runs" rule. For the by-hand run in an imp
  that each such PR also needs, read the Agent SDK bump rule in [AGENTS.md](../../../AGENTS.md).
- Never build an MSW server of your own. A `bun test` from the repo root runs every package's tests
  in one process, and `@heynixie/mock-server` builds one test network for all of them, with
  `createTestNetwork` from `@zgeoff/testing/fetch`, from a preload in the root
  [`bunfig.toml`](../../../bunfig.toml). Expect the network to reject each request that no handler
  matches and to fail the test in `afterEach`. A request to a loopback host goes to Bun's own
  `fetch`.

## The MSW server

- Answer a request to an outside API with an MSW handler. Add a package's default handlers with
  [`addMockHandlers`](../../../libs/mock-server/src/add-mock-handlers.ts), in the package's
  `src/mocks/test-preload.ts`. When the package has no preload, write one, as
  [the web client's preload](../../../apps/web/src/mocks/test-preload.ts) does, and add it at the
  end of the `preload` list in the root `bunfig.toml`.
- Give each handler a URL that no other package's handler matches. Of 2 matching handlers, the one
  whose preload comes last in [`bunfig.toml`](../../../bunfig.toml) wins. Each preload's
  `addMockHandlers` calls `network.use` before each test, and `network.use` puts the handlers it
  gets in front.
- For one test's handler, call `network.use(...)`, as the `testing` skill's "Per-test handlers"
  section says. After each test, `@heynixie/mock-server` resets the handlers to those that
  `addMockHandlers` added.
- When the code under test takes a resolver for host names, as the code in `guests/fetch/` does, use
  a `.test` host. Map it to a loopback address with
  [`buildStubResolver`](../../../libs/egress/src/test-utils/build-stub-resolver.ts), and serve the
  request from a loopback server.
- Open a `WebSocket` in a test only to a loopback host. `@heynixie/mock-server` passes those sockets
  through.

## Test commands

To run the tests for your change, follow [The tests for your change](#the-tests-for-your-change). To
rerun a test file, pass its path to the command from this table, such as
`bun run test:agent-sdk <path>`. Use the first row whose files match the test file.

| Files                                                                                                               | Command                                                                                                                              | In CI                                 |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| `*.browser.test.ts` outside `apps/server/e2e/`, except `start-web-journey.browser.test.ts`                          | `bun run test:browser`                                                                                                               | in `main.yml`, as `test-browser`      |
| `*.agent-sdk.test.ts`                                                                                               | `bun run test:agent-sdk`                                                                                                             | in `main.yml`, as `test-agent-sdk`    |
| `apps/*/e2e/**`, except `*.browser.test.ts` and `*.restic.test.ts`                                                  | `bun run test:e2e`                                                                                                                   | in `main.yml`, as `test-e2e`          |
| `*.browser.test.ts` in `apps/server/e2e/`, and `start-web-journey.browser.test.ts` in `apps/server/src/test-utils/` | `bun run test:e2e-browser`                                                                                                           | in `main.yml`, as `e2e-browser`       |
| `*.bundle.test.ts` outside `e2e/`                                                                                   | `bun run test:bundle`                                                                                                                | in `main.yml`, as `test-e2e`          |
| `*.restic.test.ts` in `apps/*/e2e/`                                                                                 | `bun run test:restic`                                                                                                                | in `main.yml`, as `images`            |
| `*.imp.test.ts`                                                                                                     | `bun run test:imp`                                                                                                                   | no                                    |
| `*.userns.test.ts`                                                                                                  | `bun run test:userns`                                                                                                                | in `main.yml`, as `shell-namespaces`  |
| `*.model-api.test.ts`                                                                                               | `bun run test:model-api` in an imp, with the flags in the [SDK contract suite runbook](../../../docs/runbooks/sdk-contract-suite.md) | in `sdk-contract.yml`, on an SDK bump |
| `*.gpt-live.test.ts`                                                                                                | `NIXIE_GPT_LIVE=1 bun run test:gpt-live <file>`                                                                                      | no                                    |
| `*.heavy.test.ts`                                                                                                   | `bun run test:heavy <file>`                                                                                                          | in `main.yml`, as `test-heavy`        |
| every other `*.test.ts` or `*.test.tsx`: the unit tests                                                             | `bun run test <file>`                                                                                                                | in `pr.yml`                           |

### Where a unit test goes

Give a unit test file that starts a server, spawns a process, runs Docker or drives a browser the
`.heavy` suffix, and it runs in `test-heavy` in `main.yml`. Every other unit test keeps the plain
`.test.ts` name and runs in `pr.yml`. To tell the two apart, read
[the heavy unit tests](./references/heavy-unit-tests.md).

### The tests for your change

- The pre-push hook runs the unit tests related to the `.ts`, `.tsx` and `.toml` files you push, so
  don't run `bun run test:related` by hand first. When it says `origin/main` is missing, run
  `git fetch origin main` and push again.
- To rerun the test files you're working on, name each one: `bun run test <file>` for a unit test,
  or the lane's command from the table for a lane file. For a file under `e2e/`, use the command
  that the e2e reference linked below gives for its lane, because outside CI rig refuses
  `bun run test:e2e`. Name each file, because rig refuses a folder. rig runs only files that git
  tracks, so `git add` a new test file first.
- Run nothing wider. Outside CI, rig refuses a folder, a lane or the whole suite, and the test
  preload refuses a bare `bun test` that names no test file. Each refusal says why. CI runs the full
  suite on every push. Set `RIG_ALLOW_WIDE_RUN=1` only where a runbook's command sets it.
- Expect a related run to take seconds to a minute or two. When one runs longer, stop it and report
  it as friction. Don't wait for it.
- `bun run test:related`, `bun run test <file>` and `bun run test:heavy <file>` first run
  `scripts/test-utils/prepare-tests.ts`. It fetches the memory encoder's model files, installs the
  headless browser, and builds the test bundles and the migrated-data template, one step at a time.
  It prints `prep: <step>` as each step starts and `prep: <step> done in <ms> ms` as it ends, then
  `prep done in <s> s, starting tests`. A cold checkout spends minutes in the bundle step, so a run
  that prints no test output yet is still preparing, not hung. A failing step stops the run before
  any test starts. Without these builds, a unit test skips or runs past its limit.
- A built template that embeds no path is shared by every checkout of the same files: the release
  bundle, the migrated data, the `nixie-db-N-migrations` templates, the backup job's bundle and the
  model gateway's binary. A build that bakes in its checkout's absolute paths is keyed by the
  checkout, so a new worktree builds its own: the test bundle, the conversation guest, the web build
  and the previous-release builds. Pass `checkout` to `readTestTemplate` for such a build, and leave
  it out for any other.
- For one file under `e2e/`, follow
  [The e2e, bundle, e2e browser and restic lanes](./references/e2e-and-restic-lanes.md).

### The userns lane

The shell guest runs each command in new user, network and process namespaces, through `unshare`.
Its `*.userns.test.ts` suites need a Linux host that allows unprivileged user namespaces.

- Check your host with `unshare --user --map-root-user true`. When it fails, run
  `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`, the step CI runs before the lane.
- Never add a skip for a host that refuses them. A skipped suite has not passed, and CI's runner
  allows them.
- Put a test in a `*.userns.test.ts` file only when it runs a command through `unshare`. Test the
  rest of the shell guest in its unit tests.

## Time limits

- Never set a time limit in a test. rig gives each test its lane's limit, and a raised limit only
  hides a slow test. The `zgeoff/max-test-timeout` lint rule fails a limit above the lane's.
- Give each model API test a limit of its own: the one exception. A live model's time varies by
  test. Time each one in an imp, and pass about twice that time as the third argument to `test()`,
  within the model-api lane's limit.

## Other test setup

- Before you change a test that asserts on an error Bun raises, install the Bun version in
  `.bun-version`. Such an error, like a refused connection's code, can change between Bun releases.
- When you add a pattern to `pathIgnorePatterns` in the root `bunfig.toml`, add it to the `ignore`
  list in `rig.config.ts` too. rig passes each lane its patterns as flags, and a
  `--path-ignore-patterns` flag replaces the bunfig's list.
- Read nixie's test or release bundle in a unit test through `readTestBundle`. Never build one in
  the test: a whole-server build takes seconds.
- Register a reset of shared state, such as an `afterEach`, in a preload file that the root
  `bunfig.toml` lists. A hook that an imported helper module registers binds only to the first file
  that imports it. Put a reset of one package's state in that package's `src/mocks/test-preload.ts`.
  Put a reset that several packages need in a new file in `libs/testing/src/`, and list that file.
  Leave the MSW handlers out: `@heynixie/mock-server` resets them.

## The test build

- Put test-only code that a product file holds inside `if (NIXIE_TEST_BUILD) { … }`.
  `NIXIE_TEST_BUILD` is a global boolean constant, which
  [`nixie-test-build.d.ts`](../../../nixie-test-build.d.ts) declares.
  [`define-test-build.ts`](../../../libs/testing/src/define-test-build.ts), a preload in the root
  `bunfig.toml`, sets it to `true` for every `bun test` from the repo root, and nixie's test bundle
  sets it at build time. Its release bundle sets it to `false`, so the bundler drops the guarded
  code. [Crash tests](../../../docs/architecture/core/crash-tests.md) lists that code.
- Leave code that only test files import without the guard.

## Where e2e code lives

- Put each `e2e/` suite in the folder of the app it starts, with a prefix from the testing skill's
  "E2e prefixes" section. Declare each app's program under `programs` in `rig.config.ts`.
- Start the web client and the backup job from `resolveProgram` in `@zgeoff/rig/e2e`. Outside a
  journey, start nixie with
  [`startE2ENixie`](../../../apps/server/src/test-utils/start-e2e-nixie.ts) from
  `@heynixie/server/test-utils`.
- Put a helper that `e2e/` suites share where the Test utils row of the facts table says, with its
  own test beside it, such as
  [`start-web-journey.ts`](../../../apps/server/src/test-utils/start-web-journey.ts).
- Put each browser suite of `e2e/` in `apps/server/e2e/`, named `journey-<name>.browser.test.ts`,
  and start it with `startWebJourney`, which starts nixie from the test bundle, then the built web
  app.
