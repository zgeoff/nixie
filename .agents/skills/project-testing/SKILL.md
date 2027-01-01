---
name: project-testing
description:
  "Gives nixie's test commands, limits, cleanup rules and examples of feature, distribution, browser
  and recovery tests. An agent loads it beside testing before designing, writing, running or
  reviewing a nixie test."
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

| Fact          | Where                                                                                                                                                                                                             |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Test commands | the `test*` scripts in the root [`package.json`](../../../package.json), and `lanes` in [`rig.config.ts`](../../../rig.config.ts)                                                                                 |
| Test utils    | `src/test-utils/` in the package that owns what the helper starts, builds or fakes, such as [the kernel](../../../modules/kernel/src/test-utils/). Export helpers as `./test-utils` when other packages need them |

## Departures

- [Answer requests](#requests-and-temp-folders) on a loopback host, a Unix socket or with a stand-in
  for `fetch`. Skip the MSW setup in
  [Boundaries in testing](https://github.com/zgeoff/skills/blob/main/skills/testing/SKILL.md#boundaries)
  because nixie doesn't install MSW.
- Use [a cleanup registry](#resource-lifetime) for fixtures. Bun keeps objects captured by
  [direct cleanup callbacks](https://github.com/zgeoff/skills/blob/main/skills/testing/SKILL.md#cleanup)
  until exit.
- Leave timeouts to rig. Its [lane limits](#test-commands) apply to every test, including
  [slower tests](https://github.com/zgeoff/skills/blob/main/skills/testing/SKILL.md#speed).
- Keep
  [behaviour checks](https://github.com/zgeoff/skills/blob/main/skills/testing/SKILL.md#principles)
  until you [prove their replacements](#before-removing-a-case). A cheaper test can miss a fault.

## Where to test behaviour

- Name what must stay true. If the behaviour must hold in every distribution that ships the feature,
  test it beside the feature through its declared ports. See how
  [the agent tests](../../../modules/agents/src/agents.test.ts) distinguish omitting settings from
  clearing them.
- Keep behaviour that joins features in the distribution. Test each distribution's own wiring there.
  Share helpers, never acceptance suites. Keep feature tests free of other features and
  distributions.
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

- Trace each assertion about current behaviour to its writer. Find or write the replacement. Break
  the behaviour and confirm the replacement fails for that reason. Restore the code and rerun the
  replacement. Keep the old check if the replacement misses the fault.
- Request a small page and add one extra record to test paging. Exercise a fixed limit only when the
  limit itself matters.
- Before 1.0, prefer a current writer for new behaviour. Keep older inputs for supported upgrades
  and refusals, including the [old JSON migration tests](../../../AGENTS.md#database). Never assume
  permission to drop data or edit a released migration. For any approved conversion, check the
  agreed data and recovery requirements on disposable copies. Stop on unresolved work or references.

## Resource lifetime

- Register cleanup as soon as you acquire a resource. Leave a helper's cleanup to the helper.
- Use the same registry for dependent resources. When a helper uses
  [`registerTestCleanup`](../../../apps/nixie/e2e/recover-ordinary-thread.test.ts), register your
  dependent resources there too. When you own both resources, you can use
  [`createTestStack`](../../../apps/nixie/src/test-utils/create-test-stack.ts) as
  [the Google helper](../../../apps/nixie/src/google/test-utils/start-google-test-nixie.ts) does.
- Within the same registry or stack, register folder removal before host shutdown. Both run
  callbacks in reverse order and release them. Check which mechanism the helper uses when
  [a helper registers shutdown](../../../apps/nixie/src/start/test-utils/start-secret-probe-host.ts).
- Keep fixtures out of
  [`onTestFinished`](../../../apps/nixie/src/test-utils/create-test-stack.test.ts). Bun 1.5 runs
  those callbacks in registration order and holds their captured data until exit.

## Test commands

Use `.test.ts` or `.test.tsx` for each row. Find the named CI jobs in
[main.yml](../../../.github/workflows/main.yml).

| Files                                                                | Command                       | Limit | In CI                                                       |
| -------------------------------------------------------------------- | ----------------------------- | ----- | ----------------------------------------------------------- |
| Docker tests with `.docker` before the test suffix                   | `bun run test:docker <file>`  | 15 s  | `test-docker`                                               |
| A package's `e2e/` tests, currently [here](../../../apps/nixie/e2e/) | `bun run test:e2e <file>`     | 15 s  | `test-e2e`                                                  |
| Chrome tests with `.browser`                                         | `bun run test:browser <file>` | 10 s  | `test-browser`                                              |
| Real impd tests with `.imp`                                          | `bun run test:imp <file>`     | 60 s  | `test-imp`, daily or by name                                |
| Other tests                                                          | `bun run test <file>`         | 5 s   | [pull requests](../../../.github/workflows/pr.yml) and main |

- Run commands at the repo root. Use `git add` first because rig sees only tracked files. Name each
  file. To protect small hosts, rig and
  [the preload](../../../scripts/test-run/read-wide-run-refusal.ts) refuse broad tests outside CI.
- Run affected e2e, Docker and browser files before pushing. For tests using the fallback Docker
  image, run `bun run ci:test-docker:pull-image` first so the pull doesn't count against the limit.
  For [the pandas case](../../../apps/nixie/src/code/build-code-feature.docker.test.ts), set
  `NIXIE_CODE_IMAGE` to a [code image](../../../guests/code/Dockerfile) available in Docker. In CI
  the `images` job does this.
- Run affected imp tests on your branch or set up impd locally following
  [the runbook](../../../docs/runbooks/imp-isolation-tests.md). Use impd for guest isolation.
  [`startHostImpd`](../../../adapters/sandbox-imp/src/test-utils/start-host-impd.ts) runs guest
  commands on the host.
- If [pre-push](../../../lefthook.yml) can't find `origin/main`, run `git fetch origin main`. Push
  again.
- Add files started by path in child processes to the package's `entry` in
  [`knip.json`](../../../knip.json). knip can't follow path strings.

## Requests and temp folders

- Keep requests local. The [root preload](../../../bunfig.toml) checks
  [the URL passed to each fetch](../../../scripts/test-run/make-guarded-fetch.ts) before redirects.
  It [also guards DNS](../../../scripts/test-run/refuse-outside-request.ts) and fails tests even on
  caught fetch refusals. [Imp tests](../../../bunfig.imp.toml) omit those guards. Check redirects,
  child processes, WebSockets and raw sockets yourself.
- Create a folder under `tmpdir()`. Remove that child folder after the test. The preload can replace
  `TMPDIR` with [a memory filesystem](../../../scripts/test-run/read-memory-tmpdir.ts) for faster
  SQLite commits. Put fixtures of hundreds of MB under `/var/tmp` explicitly to save memory.

## Tests on real SQLite

- Use [`startTestHost`](../../../modules/kernel/src/test-utils/start-test-host.ts) for the kernel
  and core services and
  [`startTestDistribution`](../../../testing/distribution/src/start-test-distribution.ts) for a
  feature. Both migrate a separate store and give you a manual clock and repeatable IDs.
- Check rows live and after replay with
  [`createProjectionStore`](../../../modules/kernel/src/test-utils/create-projection-store.ts). For
  core storage use
  [`createTestStore`](../../../modules/storage/src/test-utils/create-test-store.ts). Run the
  [storage contract](../../../modules/storage/src/test-utils/store-contract-cases.ts) in
  [the SQLite adapter](../../../adapters/store-sqlite/). Lint forbids that adapter in core and
  feature tests.
- Advance the clock for a deadline. Leave it still to prove a commit wakes a worker. With
  `startTestDistribution`, off-thread work can outlast `advanceTo`, `act` or `attempt`. Use
  `waitFor` on the outcome. Before asserting absence, observe something that follows the work.

## Restarts, crashes and kills

- Use `restart` on either host for a clean stop. Writes finish and workers hear the abort.
- Use `crash` to roll back a write without signalling the workers. Rebuild each feature and service.
  `startTestDistribution` calls your `build` again.
- Await the crash promise. Use the host it returns with `startTestHost`. `startTestDistribution`
  replaces its host internally. Calls on the crashed host stay unanswered. From inside a write,
  [pass the promise to the test](../../../modules/kernel/src/test-utils/create-crash-switch.test.ts).
  Work can continue until the next store call or clock sleep, including another model request. Stop
  the crashed service's timers, sockets and child processes yourself.
- Kill the real program to check files on disk. Both test hosts keep the store in memory.

## Tests that start nixie

- Use [`writeInstalledStore`](../../../apps/nixie/src/test-utils/write-installed-store.ts) to copy
  the installed store for each test.
  [`startAssistantTestHost`](../../../apps/nixie/src/loop/test-utils/start-assistant-test-host.ts)
  copies the test installation by default. Install to check installation or compare distinct
  installs. Copies share the key, installation ID and actor IDs.
- Register shutdown as soon as
  [`startTestNixie`](../../../apps/nixie/src/start/test-utils/start-test-nixie.ts) returns
  `kind: 'started'`. It registers none. To inspect only the startup plan, use
  [`buildTestNixie`](../../../apps/nixie/src/start/test-utils/build-test-nixie.ts). Keep test
  options in the test helpers, outside production startup.
- Pass [`add`](../../../apps/nixie/src/start/test-utils/types.ts) to return a test feature. Include
  a row of allowed callers for each operation installed at startup. Missing rows prevent startup.
  Call added operations through
  [`actByName`](../../../apps/nixie/src/start/test-utils/start-test-nixie.test.ts). The client's
  `act` accepts only distribution operations.
- Use `waitFor` on
  [`scripted.requests.length`](../../../modules/agent/src/loop/test-utils/build-scripted-provider.ts)
  before polling storage because reads block the host thread. If the request proves the behaviour,
  hold the reply with
  [`gate`](../../../modules/agent/src/loop/test-utils/build-scripted-provider.ts) to prevent another
  turn.

## Import edges and lint rules

- When you add or change an edge in [`.oxlintrc.json`](../../../.oxlintrc.json), add an import it
  refuses to [`import-edges.test.ts`](../../../import-edges.test.ts). Confirm the test fails when
  you loosen the edge.
- When you add or change a `nixie/*` lint rule, add the code it refuses to
  [`nixie-plugin.test.ts`](../../../scripts/oxlint/nixie-plugin.test.ts).
