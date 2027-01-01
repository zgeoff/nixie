---
name: project-testing
description:
  "Load beside testing before you design, write, run or review a nixie test. Choose where to test a
  feature or distribution, which host to start and when to use a real process or browser. Find
  nixie's test commands, limits and rules for cleanup, requests, clocks, SQLite, recovery and
  replacing tests."
metadata:
  kind: rule-set
---

# nixie testing

## References

- [The e2e lane](./references/e2e-lane.md): a test that only the real nixie can prove.
- [Web screens](./references/web-screens.md): a screen test, or a new preload.
- [Workers that wake on a commit](./references/workers-that-wake.md): read it before you test a
  worker or what wakes it, or change what wakes one.

## Facts

| Fact          | Where                                                                                                                                                                               |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Test commands | the `test*` scripts in the root [`package.json`](../../../package.json), and `lanes` in [`rig.config.ts`](../../../rig.config.ts)                                                   |
| Test preload  | `preload` in the root [`bunfig.toml`](../../../bunfig.toml), which loads nixie's own from `scripts/test-run/`                                                                       |
| Test utils    | `src/test-utils/` in the package whose code you test, such as [the kernel](../../../modules/kernel/src/test-utils/). Export helpers as `./test-utils` when other packages need them |

## Departures

- [Answer requests](#requests-and-temp-folders) on a loopback host, a Unix socket or with a stand-in
  for `fetch`. Skip the MSW setup in
  [Boundaries in testing](https://github.com/zgeoff/skills/blob/main/skills/testing/SKILL.md#boundaries)
  because nixie doesn't install MSW.

## Where to test behaviour

- Name what must stay true. If the behaviour must hold in every distribution that ships the feature,
  test it beside the feature through its declared ports. See how
  [the agent tests](../../../modules/agents/src/agents.test.ts) distinguish omitting settings from
  clearing them.
- Test each distribution's choices and the behaviour that depends on its wiring in its own tests.
  Give a new distribution its own checks for those choices. Keep features independent.
- Use the cheapest test that fails when the behaviour breaks.
  - Call a decision directly. Check who can call a tool in
    [the caller list](../../../apps/nixie/src/start/build-nixie-capabilities.test.ts). Granting a
    test actor that tool yourself would hide a missing grant.
  - Start only the parts you need. See how
    [the thread tests](../../../apps/nixie/src/threads/test-utils/start-thread-files-host.test.ts)
    deliver a file and check who can open it.
  - Start the full distribution to test its startup, installed policy or effects that need the whole
    setup. Keep a model exchange when the behaviour depends on what the model receives.
  - Kill [a real process](../../../apps/nixie/e2e/recover-script.test.ts) to test recovery from
    disk. Render [a screen](./references/web-screens.md) for wording and controls. Use Chrome for
    layout or browser permissions. Serve nixie when the browser must cross the real server boundary.

## Before removing a case

- Trace each assertion to a current writer. For behaviour that still matters, find or write a
  replacement test. Break that behaviour and confirm the replacement fails for that reason. Restore
  the code and rerun the replacement. Keep the old check if the replacement misses the fault.
- Use the fewest records that distinguish the outcomes. For paging, request a small page and add one
  more record. Exercise a fixed limit only when the limit itself matters.
- Before 1.0, build fresh fixtures from current writers. Keep checks for supported upgrades and
  refusals. Retire an old format only under an explicit decision about existing data. For a one-time
  conversion, check on copies that the retained data survives restart, replay and restore. Prove
  rollback too. Stop if work or references remain unresolved. Follow the
  [migration rules](../../../AGENTS.md#database) for every other change.

## Resource lifetime

- Register cleanup as soon as you acquire a resource. Leave a helper's cleanup to the helper.
- Use the same registry for dependent resources. When a helper uses
  [`registerTestCleanup`](../../../apps/nixie/e2e/recover-ordinary-thread.test.ts), register your
  dependent resources there too. When you own both resources, you can use
  [`createTestStack`](../../../apps/nixie/src/test-utils/create-test-stack.ts) as
  [the Google test](../../../apps/nixie/src/google/build-nixie-google.test.ts) does.
- Register folder removal before host shutdown. Both helpers run callbacks in reverse order and
  release them. Check the order when
  [a helper registers shutdown](../../../apps/nixie/src/start/test-utils/start-secret-probe-host.ts).
- Keep fixtures out of
  [`onTestFinished`](../../../apps/nixie/src/test-utils/create-test-stack.test.ts). Bun 1.5 runs
  those callbacks in registration order and holds their captured data until exit.

## Test commands

| Files                                   | Command                       | Limit | In CI                                       |
| --------------------------------------- | ----------------------------- | ----- | ------------------------------------------- |
| `*.docker.test.ts`, which need Docker   | `bun run test:docker <file>`  | 15 s  | `main.yml`, as `test-docker`                |
| `apps/nixie/e2e/*.test.ts`              | `bun run test:e2e <file>`     | 15 s  | `main.yml`, as `test-e2e`                   |
| `*.browser.test.ts`, which need Chrome  | `bun run test:browser <file>` | 10 s  | `main.yml`, as `test-browser`               |
| `*.imp.test.ts`, which need a real impd | `bun run test:imp <file>`     | 60 s  | `main.yml`, as `test-imp`, daily or by name |
| other `*.test.ts` or `*.test.tsx` files | `bun run test <file>`         | 5 s   | every pull request, `main.yml`              |

- Run commands at the repo root. Name each file and `git add` new tests first. rig sees only tracked
  files. To protect small hosts, rig refuses wide tests outside CI and the preload refuses a bare
  `bun test`.
- Run affected e2e, Docker and browser files before you push. Pull the Docker image first with
  `bun run ci:test-docker:pull-image` so the pull doesn't count against a test's limit. To include
  the pandas case in
  [the code tests](../../../apps/nixie/src/code/build-code-feature.docker.test.ts), set
  `NIXIE_CODE_IMAGE` to your [image](../../../guests/code/Dockerfile). CI uses the release image.
- Run affected imp tests on your branch or set up impd locally as
  [the runbook](../../../docs/runbooks/imp-isolation-tests.md) describes. Use impd for guest
  isolation. `startHostImpd` runs guest commands on the host.
- Leave related unit tests to pre-push. If it can't find `origin/main`, run `git fetch origin main`
  and push again.
- Add files you start by path in a child process to the package's `entry` in
  [`knip.json`](../../../knip.json) because knip can't discover those entries from path strings.

## Requests and temp folders

- Use a [loopback host](../../../scripts/test-run/make-guarded-fetch.ts), a Unix socket or a
  stand-in for `fetch`. The preload fails a test on any other request through `fetch`, even when you
  catch the error. Check redirects, child processes, WebSockets and raw sockets yourself. The
  preload checks only the first URL in the test process.
- Use `tmpdir()` and remove the folder after the test. The preload uses
  [memory when available](../../../scripts/test-run/read-memory-tmpdir.ts) to speed SQLite commits,
  so leftover files can consume memory. Put fixtures of hundreds of MB under `/var/tmp` explicitly
  because the preload replaces `TMPDIR`.

## Tests on real SQLite

- Use [`startTestHost`](../../../modules/kernel/src/test-utils/start-test-host.ts) for the kernel
  and core services and
  [`startTestDistribution`](../../../testing/distribution/src/start-test-distribution.ts) for a
  feature. Both migrate a separate store and give you a manual clock and repeatable IDs.
- Use `createProjectionStore` from `@heynixie/kernel/test-utils` to check rows live and after
  replay. For core storage use `createTestStore` from `@heynixie/storage/test-utils`. Run the
  storage contract suite in [the SQLite adapter](../../../adapters/store-sqlite/). Never import that
  adapter in core or feature tests. Lint enforces this boundary.
- Advance the clock to a deadline. For work off the event loop, such as compression, `advanceTo`,
  `act` and `attempt` can return early. Use `waitFor` from `@zgeoff/testing` on the outcome. Before
  asserting absence, observe something that happens after the work.

## Restarts, crashes and kills

- Use `restart` on either host for a clean stop. Writes finish and workers hear the abort.
- Use `crash` to roll back a write without signalling the workers. Rebuild each feature and service.
  `startTestDistribution` calls your `build` again.
- Await the new host because calls on the crashed host stay unanswered. From inside a write,
  [pass the promise to the test](../../../modules/kernel/src/test-utils/create-crash-switch.test.ts).
  Work can continue until the next store call or clock sleep, including another model request. Stop
  the crashed service's timers, sockets and child processes yourself.
- Kill the real program to check files on disk. Both test hosts keep the store in memory.

## Tests that start nixie

- Use [`writeInstalledStore`](../../../apps/nixie/src/test-utils/write-installed-store.ts) to copy
  the installed store for each test.
  [`startAssistantTestHost`](../../../apps/nixie/src/loop/test-utils/start-assistant-test-host.ts)
  copies the store. Install to check installation or compare distinct installs. Copies from the same
  install share the key and installation and actor IDs.
- Register shutdown as soon as
  [`startTestNixie`](../../../apps/nixie/src/start/test-utils/start-test-nixie.ts) returns
  `kind: 'started'`. It registers none. To inspect only the startup plan, use
  [`buildTestNixie`](../../../apps/nixie/src/start/test-utils/build-test-nixie.ts). Keep test
  options in the test helpers, outside production startup.
- Pass `add` to provide a test feature. Supply allowed callers for every operation or startup fails.
  Call the feature's operations through `actByName`. The client's `act` accepts only distribution
  operations.
- Wait for `scripted.requests.length` with `waitFor` before polling storage because reads block the
  host thread. If the request is the last thing you need to observe, hold its reply with `gate` so
  another turn can't start.

## Import edges and lint rules

- When you add or change an edge in [`.oxlintrc.json`](../../../.oxlintrc.json), add an import it
  refuses to [`import-edges.test.ts`](../../../import-edges.test.ts), and check that the test fails
  with the edge loosened.
- When you add or change a `nixie/*` lint rule, add the code it refuses to
  [`nixie-plugin.test.ts`](../../../scripts/oxlint/nixie-plugin.test.ts).

## Time limits

- Never set a time limit in a test. rig gives each test its lane's limit, and the
  `zgeoff/max-test-timeout` lint rule fails a limit above the lane's.
