# The nixie harnesses

Pick the harness by what the suite needs:

- Use the spawned harness, `startE2ENixie`, in a suite in `apps/server/e2e/`, when the suite needs a
  real guest, a crash, a signal, an exit code, or a restart on the same data directory. Only a child
  process gives a test those. The spawned harness runs the conversation and task roles on the loop
  harness, with the loop guest in each step's sandbox, and the call role on the Agent SDK harness.
  Pass `isAgentSDKHarness: true` only in a suite that tests the Agent SDK harness. Pass
  `isLoopGuestScripted: true` only when the suite must set the answer the guest sends the host, such
  as a failure that no model reply produces. A stand-in guest then answers each step from the
  answers the suite queues with the `addLoopReplies` request, and the scripted model gets no
  request.
- Use the in-process harness, `startInProcessNixie`, for every other suite that starts nixie, except
  a browser journey, which starts nixie through `startWebJourney`. The in-process harness runs every
  role on the host's side of the Agent SDK harness, with a stub in place of the conversation guest:
  the program that runs each turn through the Agent SDK inside a sandbox, as the
  [glossary](../../../../docs/glossary.md) says. Only an in-process test can read the turn frames:
  the messages each turn sends to that guest.

Put an in-process suite in a `*.test.ts` file beside the source file it tests. When it runs one flow
across several packages, put it beside the source file in `apps/server/src/` that wires those
packages.

## The in-process harness

[`startInProcessNixie`](../../../../apps/server/src/test-utils/start-in-process-nixie.ts) starts
nixie inside the test process, with the stub guest from
[`buildStubGuestSandboxes`](../../../../modules/sandbox/src/test-utils/build-stub-guest-sandboxes.ts)
in place of the sandbox adapter. A turn starts no guest process and no Agent SDK.

- To check what the model sees, assert on `guest.received` in the harness's result: the turn frames
  the stub guest received.
- Never make the stub imitate the SDK's request to the model. A copy of the SDK's logic drifts from
  the SDK, and no test catches the drift.
- Run no migration in the test. Each harness start copies its data directory from the migrated-data
  template: a data directory with every migration run.
  - `bun run test` and `bun run test:related` build the template with `bun run test:templates`
    before the unit tests start.
  - After any change under `libs/db/src/` or `modules/log/src/`, run `bun run test:templates` again.
    The template's name holds a hash of those folders, so the first start after such a change finds
    no template, builds one itself, and can run past the unit lane's 5 s limit. The migrated-data
    template embeds no path, so a new worktree at the same commit reuses the one another checkout
    built.
  - Read [`writeMigratedData`](../../../../modules/log/src/test-utils/write-migrated-data.ts) for
    the template's inputs. It also builds the template on a start that finds none.
- Start a writer that a test needs with
  [`startTestWriter`](../../../../modules/log/src/test-utils/start-test-writer.ts), from
  `@heynixie/log/test-utils`. On an empty data directory, it copies the same template first.
- To test a migration, leave both harnesses out. Open an empty data directory of your own with
  [`startWriter`](../../../../modules/log/src/writer/start-writer.ts), which runs every migration.

## A crash suite on the spawned harness

[`startE2ENixie`](../../../../apps/server/src/test-utils/start-e2e-nixie.ts) runs the server's test
bundle as a child process: the server built with its test-only code, such as its fault points,
switched on. CI runs the suites with `bun run test:e2e`, which builds the test bundle before the
first start. To run one file, run `bun x rig e2e <path>`.

- The test process holds a scripted model, and a provider double that answers in place of the
  outside service that a connector's tool reaches.
- Queue one reply for each model request. A request that finds no reply left fails its step at once.
  On the loop harness, a step sends one request at most, so a turn of 2 requests takes 2 steps. Each
  record names its step in `stepKey`, such as `conversation:2`, the second step on the
  `conversation` thread.
- A start leaves tool search off. With `isLoopToolSearch: true`, the scripted model answers a
  request with a search of its own before a queued reply calls a deferred tool, and keeps that reply
  for the next request. Queue no reply for the search.
- A fault point is a named place in the server. An action or a step that reaches an armed fault
  point reports its arrival and waits there until the test releases it or kills nixie.
- Each start of nixie runs one action of its own, on the `queue-check` thread, to check its action
  queue. That action stops at every armed action fault point. Arm a fault point only after the queue
  check ends, or the fault point traps the queue check's action in place of yours.
- Inside the test bundle, nixie reads the harness clock. The clock moves only when the test calls
  `nixie.harness.advance`. The test process keeps real time.

Write a crash suite in this order.
[`recover-retry.test.ts`](../../../../apps/server/e2e/recover-retry.test.ts) shows the arguments of
each call.

1. Assign the result of `startE2ENixie()` to `nixie`.
2. Start the child process with `nixie.harness.start()`, assign its result to `child`, and await
   `child.ready`.
3. Await `nixie.waitForQueueCheck()`.
4. Arm a fault point with `child.request('arm', { point, kind: 'action' })`.
5. Script the model with `nixie.model.addReplies`, such as a call to the test connector's
   `test_send` tool, which queues an action.
6. Send a message with `child.request('sendMessage', { thread, text })`.
7. Await `child.waitForArrival(point)`. Then await `child.kill()`.
8. Start a new child process with `nixie.harness.start()`, and await its `ready`. Repeat step 3
   before you arm anything.
9. Read nixie's records with `nixie.readRecords()` or `nixie.waitForRecord()`, and assert on them.
   Match only the records whose `thread` is your suite's, because the queue check writes records
   too.

## The test prep and templates

[`prepare-tests.ts`](../../../../scripts/test-utils/prepare-tests.ts) builds the templates that
tests read, one step at a time. A template that embeds no path is shared by every checkout of the
same files: the release bundle, the migrated data, the `nixie-db-N-migrations` templates, the backup
job's bundle and the model gateway's binary. A template that bakes in its checkout's absolute paths
is keyed by the checkout, so a new worktree builds its own: the test bundle, the conversation guest,
the web build and the previous-release builds. Pass `checkout` to `readTestTemplate` for such a
template, and leave it out for any other. Without the builds, a unit test skips or runs past its
limit.
