# The e2e lane

Put a test here when only the real program can prove it: that nixie recovers from a kill, that two
nixies never share a store, or that the release bundle runs. Most of these tests start a test build
of the real nixie. rig builds it once, before the tests, from the `nixie` program in
[`rig.config.ts`](../../../../rig.config.ts). Its entry,
[`run-fault-nixie.ts`](../../../../apps/nixie/src/test-utils/recover/run-fault-nixie.ts), starts
nixie's own command. The product holds no fault point, and the release build refuses the entry.

## Ship backups

Outside CI, set `NIXIE_RESTIC_BINARY` to the path of the restic executable. Otherwise the tests that
use restic in [ship-backups.test.ts](../../../../apps/backup-job/e2e/ship-backups.test.ts) and
[ship-backup.test.ts](../../../../apps/nixie/e2e/ship-backup.test.ts) skip even with restic on
`PATH`.

## Name a fault point

Pass a fault point to `start` on the test build from
[`createFaultNixie`](../../../../apps/nixie/src/test-utils/recover/create-fault-nixie.ts). Write it
as `<moment>:<event kind>`, such as `before-commit:threads.delivered`. nixie kills itself with
SIGKILL at the first commit of a transaction that appends an event of that kind.

- Use the event kind from `events_log`. For a posted message, use `threads.delivered`.
  `conversation.posted` is the message type.
- Use `before-commit` to lose the transaction. nixie dies before it sends the commit to SQLite.
- Use `after-commit` to keep the transaction and lose everything after it. nixie dies after SQLite
  commits, before its own code gets SQLite's answer.
- Pick an event kind that first occurs during the work you want to interrupt, because only the first
  match kills nixie. When you enroll a device or post a message, nixie appends events too.
- To kill nixie at a moment that no commit marks, such as while a program runs in a sandbox, start
  it with `null`. Wait for the moment from outside, then call `stop('SIGKILL')` on its handle, and
  check that it returns 137.

## Write the test

- Name the file for what it proves:
  - `recover-<what>.test.ts`, to kill nixie and start it again on the same files.
  - `enforce-<what>.test.ts`, for a guarantee that holds only between processes, such as the store's
    lock.
  - `build-<what>.test.ts`, to run what the release build writes. Write the bundle in the test,
    because rig builds only the test build.
- Leave out the `.docker` suffix even when the test needs Docker, because the docker lane builds no
  program.
- Start each nixie with `await using`, so a failed test leaves no process.
- When you expect nixie to refuse its start, run it with `run` from `@zgeoff/testing/process`,
  because `start` of `createFaultNixie` fails unless nixie serves.
- With a fault point, start
  [`waitForKill`](../../../../apps/nixie/src/test-utils/recover/wait-for-kill.ts) before you await
  the act that nixie dies in. When nixie never answers, that act stays open until the lane's limit.
  `waitForKill` fails, and names the point, when nixie outlives the point or ends any other way.
- Give a turn its scripted model with
  [`startTurnModel`](../../../../apps/nixie/src/test-utils/recover/start-turn-model.ts). The model's
  guest runs as a process of the host, so the lane proves nothing about the guest's own sandbox.
- See each new test fail once, so you know it can fail. To fail a test that has a fault point, swap
  `before-commit` and `after-commit` and run the test, then swap them back.

## Run one file

1. `git add` a new test file, because rig runs only files that git tracks.
2. For the code sandbox tests, pull the image with `bun run ci:test-docker:pull-image`.
3. Run `bun run test:e2e apps/nixie/e2e/<file>`. Never run the file with a bare `bun test`: that
   starts nixie from source, where a model has no built guest to run.

## Limits

- Keep each test well under the lane's 15 s, with at most one kill per test. Each start takes about
  a second.
- Expect the system clock in the nixie you start. A test can't move it, so cut no work that waits
  out a long delay, such as the time before a send's next try.
- Expect no pull request to run the lane. When your change can break it, run
  `gh workflow run main.yml --ref <branch>` before the merge, and watch the `test-e2e` job.
