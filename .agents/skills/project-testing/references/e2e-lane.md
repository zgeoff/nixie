# The e2e lane

In this lane, start a test build of the real nixie, kill it and start it again on the same files.
rig builds it once, before the tests, from the `nixie` program in
[`rig.config.ts`](../../../../rig.config.ts). Its entry,
[`run-fault-nixie.ts`](../../../../apps/nixie/src/test-utils/recover/run-fault-nixie.ts), starts
nixie's own command. The product holds no fault point, and the release build refuses the entry.

## Name a fault point

Pass `start` of
[`createFaultNixie`](../../../../apps/nixie/src/test-utils/recover/create-fault-nixie.ts) a fault
point, written `<moment>:<event kind>`, such as `before-commit:conversation.posted`. nixie kills
itself with SIGKILL at the first commit of a transaction that appends an event of that kind.

- Use `before-commit` to lose the transaction. nixie dies before it sends the commit to SQLite.
- Use `after-commit` to keep the transaction and lose everything after it. nixie dies after SQLite
  commits, before its own code gets SQLite's answer.
- Pick an event kind that nothing appends before the work you want to cut, because only the first
  match kills nixie. Enrolling a device and posting a message append events too.
- To kill nixie at a moment that no commit marks, such as while a program runs in a sandbox, start
  it with `null`. Wait for the moment from outside, then call `stop('SIGKILL')` on its handle, and
  check that it returns 137.

## Write the test

- Name the file for what recovers, as `recover-<what>.test.ts`. Leave out the `.docker` suffix even
  when the test needs Docker, because the docker lane builds no program.
- Start [`waitForKill`](../../../../apps/nixie/src/test-utils/recover/wait-for-kill.ts) with the
  fault point before you await the act that nixie dies in. When nixie never answers, that act stays
  open until the lane's limit. `waitForKill` fails, and names the point, when nixie outlives the
  point or ends any other way.
- Start each nixie with `await using`, so a failed test leaves no process.
- See each new test fail once, so you know it can. In a test with a fault point, swap
  `before-commit` and `after-commit`, run the test, then swap them back.
- Give a turn its scripted model with
  [`startTurnModel`](../../../../apps/nixie/src/test-utils/recover/start-turn-model.ts). The model's
  guest runs as a process of the host, so the lane proves nothing about the guest's own sandbox.

## Run one file

1. `git add` a new test file, because rig runs only files that git tracks.
2. For the code sandbox tests, pull the image with `bun run ci:test-docker:pull-image`.
3. Run `bun run test:e2e apps/nixie/e2e/<file>`. Never run the file with a bare `bun test`: that
   starts nixie from source, where a model has no built guest to run.

## Limits

- Keep each test well under the lane's 15 s, with one kill per test. Each start takes about a
  second.
- Expect the system clock in the nixie you start. A test can't move it, so cut no work that waits
  out a long delay, such as the time before a send's next try.
- Expect no pull request to run the lane. When your change can break it, run
  `gh workflow run main.yml --ref <branch>` before the merge, and watch the `test-e2e` job.
