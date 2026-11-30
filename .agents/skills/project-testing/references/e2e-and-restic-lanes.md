# The e2e, bundle, e2e browser and restic lanes

Write and run the tests that read a build: nixie's test bundle, the previous release's bundle, the
web build or the backup job's bundle. Each lane's command makes the builds its tests read before the
tests start. When you run one file without its lane's command, make each build it reads first. A
build helper, such as `readWebBuild`, makes a missing build itself, inside the test's own time
limit, and a build takes longer than that limit, so the test fails.

| Lane        | Files                                                                            | Command                    |
| ----------- | -------------------------------------------------------------------------------- | -------------------------- |
| e2e         | the `e2e/` folder of each app, except `*.browser.test.ts` and `*.restic.test.ts` | `bun run test:e2e`         |
| bundle      | `*.bundle.test.ts`, outside the `e2e/` folders                                   | `bun run test:bundle`      |
| e2e browser | `*.browser.test.ts` in `apps/server/e2e/`                                        | `bun run test:e2e-browser` |
| restic      | `*.restic.test.ts` in the `e2e/` folders                                         | `bun run test:restic`      |

Run each command from the repo root. rig, the test runner `@zgeoff/rig`, runs every lane. `rig e2e`
runs each app's `e2e/` folder with a limit of 15 s per test, after it builds each program that
`programs` in [`rig.config.ts`](../../../../rig.config.ts) declares. `bun run test:e2e` runs the
bundle lane first, then `rig e2e`.

- Outside the `e2e/` folders, give a test that reads the web build or the backup job's bundle the
  suffix `*.bundle.test.ts`. Give a test there that reads only nixie's test bundle the plain
  `*.test.ts` suffix. `bun run test` runs the unit tests, and builds that bundle first.
- Stop each process and remove each folder that a test makes. The files of a lane share one process,
  so anything a file leaves behind stays for every later file.
- To run one bundle or restic file again, pass its path: `bun run test:bundle <path>` or
  `bun run test:restic <path>`. Before the tests, rig runs the lane's start hook, a script in
  `scripts/test-utils/` that [`rig.config.ts`](../../../../rig.config.ts) names, and the hook makes
  the lane's builds. For a restic file, also set `NIXIE_RESTIC_BINARY`, as in [Restic](#restic). For
  an e2e browser test, use the command in [E2e browser tests](#e2e-browser-tests).
- To run one file of the e2e lane again, pass its path: `bun run test:e2e <path>`. The command runs
  the bundle lane first, then builds each program and runs only that file.
- A suite gets the command that starts a program from `resolveProgram(name)` in `@zgeoff/rig/e2e`.
  Outside `rig e2e`, in CI, it throws: the e2e lane's builds name each program, and the restic
  lane's start hook names the backup job.

## Builds

| Build                   | Build command                         | Read it in a test with                                        |
| ----------------------- | ------------------------------------- | ------------------------------------------------------------- |
| nixie's test bundle     | `bun run test:bundles`                | `startWebJourney` in `apps/server/src/test-utils/`            |
| the previous release    | `bun run test:previous-release-build` | `readPreviousReleaseBuild` from `@heynixie/server/test-utils` |
| the web build           | `bun run test:web-build`              | `readWebBuild` from `@heynixie/web/test-utils`                |
| the backup job's bundle | `bun run test:backup-job-build`       | `readBackupJobBundle` from `@heynixie/backup-job/test-utils`  |

`bun run test:bundles`, with an `s`, builds nixie's test bundle. `bun run test:bundle` runs the
bundle lane. A build helper in the last column reads a build that its command made. The web build,
the backup job's bundle and nixie's test bundle that the e2e lane runs come from `programs` in
`rig.config.ts` instead: `resolveProgram('web')`, `resolveProgram('backup-job')` and
`startE2ENixie`, which calls `resolveProgram('nixie')`.

- Start the web server with `start` from `@zgeoff/testing/process`, on the command that
  `resolveProgram('web')` returns, with `NIXIE_API_URL` and `NODE_ENV=production` in its `env`.
- Start the backup job with `run` from `@zgeoff/testing/process`, on the command that
  `resolveProgram('backup-job')` returns, with `args: ['run']`.
- Run a build command again after you change a file the build is made from. Each build helper keeps
  its build in a folder under `node_modules/.cache/nixie-test-bundles/`, named by a hash of those
  files, so a change leaves the build missing.
- Give `startE2ENixie` a `release` path only in a suite that checks the release bundle. The release
  bundle is the one nixie ships, with the test-only code left out. The `release` path is the
  bundle's entry file. The suite writes its own release bundle, as
  [`build-release-bundle.test.ts`](../../../../apps/server/e2e/build-release-bundle.test.ts) does.
- To check that the previous release starts on data the checked-out code wrote, write the test in
  `apps/server/e2e/`, as
  [`compat-rollback-check.test.ts`](../../../../apps/server/e2e/compat-rollback-check.test.ts) does:
  1. Get the previous release with `readPreviousReleaseBuild()`. It takes the newest `v*` tag
     reachable from `HEAD`, other than a tag on `HEAD` itself. With no such tag it throws: run
     `git fetch --tags` first.
  2. Pass it to `runRollbackCheck`, from
     [`run-rollback-check.ts`](../../../../apps/server/src/test-utils/run-rollback-check.ts). The
     check starts the checkout's release bundle, then the previous release on the same data.
  3. Expect the result's `verdict` to be `pass` or `declared`:
     - `pass`: the previous release logged `http.listening`, and its `/health/ready` report shows
       the `database` part ready. The lane runs no imp daemon, so the parts that need one stay
       unready.
     - `declared`: the previous release refused the database, because this build raised
       `oldestReader` in [`nixie-schema.ts`](../../../../libs/db/src/schema/nixie-schema.ts) above
       the schema version the previous release writes. You raise it when you add a migration the
       release before cannot read, so expect this refusal.
     - `fail`: any other outcome. Print the result's `output`, the previous release's own output.
- To run such a file alone, run `bun run test:bundles` and `bun run test:previous-release-build`
  first. `bun run test:e2e` runs both itself. The previous release's build is cached in a folder
  named by its tag and a hash of
  [`read-previous-release-build.ts`](../../../../apps/server/src/test-utils/read-previous-release-build.ts),
  which holds the build steps. Run `test:previous-release-build` again after a new `v*` tag or an
  edit to that file.

## E2e browser tests

Write each journey the user takes through the web app as a `*.browser.test.ts` file in
`apps/server/e2e/`, named `journey-<name>.browser.test.ts`. Examples are signing in, sending a
message, approving a memory proposal, and a reset. A journey drives the web app in Chrome against
nixie's test bundle. `bun run test:e2e-browser` runs them with rig's browser runner, the one the
[browser lane](./browser-lane.md) uses, and its limit of 10 s per test. `bun run test:e2e` and
`bun run test:browser` leave the journeys out. A journey starts nixie with `startSpawnedNixie`,
which reads the test bundle that `bun run test:bundles` made, because the browser lane builds no
program.

- **Run one journey with `bun run test:e2e-browser --test-name-pattern='<test name>'`.** Do not use
  `-t '<test name>'`: rig reads the name as a path, so the filter selects no test. The script builds
  nixie's test bundle, then runs the browser lane, which makes its own web build and starts Chrome.
  A journey never calls `readWebBuild`.
- **Add a path to the `changes` job of
  [`e2e-browser.yml`](../../../../.github/workflows/e2e-browser.yml) and
  [`e2e-browser-main.yml`](../../../../.github/workflows/e2e-browser-main.yml) when a journey reads
  a file outside the job's paths.** CI runs the journeys in those jobs, on a pull request that
  changes a listed path.
- **Start each journey with
  [`startWebJourney`](../../../../apps/server/src/test-utils/start-web-journey.ts).** It starts
  nixie, the web server and a proxy that serves both on one origin, as a deployment does, and opens
  a Chrome view. It stops each of them when the test finishes. Read the fields of the journey it
  returns in its `WebJourney` type. `journey.server` is the first nixie process, never the web
  server. After nixie exits, such as after a reset, call `journey.startServer`. It starts a new
  nixie process on the same data and returns it, and the web server's requests then reach that
  process.
- **Wait for the page to hydrate before you click a submit button.** A click before hydration
  submits the form as plain HTML, and React never sees it. On the conversation page, wait for an
  enabled `input[type=file]`: the image pickers stay disabled until the page hydrates. On any other
  page, wait with `waitForPage` for the enabled control, as the
  [browser lane's](browser-lane.md#traps) trap about controls in the server's HTML says.
- **Wait on the page with `waitForPage(view, expression)`** from `@heynixie/web/test-utils`. It runs
  the expression, a string of JavaScript, in the page until it gives `true`. After 5 s it throws an
  error that holds the expression, so you see a failed wait before the 10 s limit ends the test.
  Keep any `timeoutMs` you pass under the 10 s test limit too.
- **In a journey that resets during a turn, hold the model reply only until the reset starts.** Pass
  the reply as `{ text, gate }` to `journey.nixie.model.addReplies`, where `gate` is a promise.
  Resolve it once `journey.server.waitForLogEvent('reset.started')` returns. The reset command waits
  up to 30 s for each turn in flight to end, more than the 10 s limit.
- **Raise an `online` event in the page after nixie starts again:**
  `view.evaluate("dispatchEvent(new Event('online'))")`. While nixie is down, the page waits longer
  between each try to reconnect to nixie's stream of new records, up to 30 s. The event makes it try
  at once.

## Restic

- **Set `NIXIE_RESTIC_BINARY` to run a restic suite locally.** Each restic suite skips when neither
  `NIXIE_RESTIC_BINARY` nor `CI` is set, even with `restic` on `PATH`. Run
  `NIXIE_RESTIC_BINARY=<path-to-restic> bun run test:restic`. The lane's start hook builds the
  backup job and names its build for `resolveProgram('backup-job')`. In a new suite, copy the skip
  check from
  [`cli-backup-retention.restic.test.ts`](../../../../apps/backup-job/e2e/cli-backup-retention.restic.test.ts).
- **Read the restic lane's result in the `rehearse` job of
  [`images.yml`](../../../../.github/workflows/images.yml).** `pr.yml` does not run a restic suite.
  `images.yml` runs only on a pull request that changes a path in its `changes` job, and runs the
  lane on the restic that the backup image ships.
- **Plan each restic test around 500 ms for each restic command that opens a repository.** restic
  derives each repository key with scrypt, tuned to take that long. Keep each test, with the time
  the backup job takes, under the lane's 40 s limit.
