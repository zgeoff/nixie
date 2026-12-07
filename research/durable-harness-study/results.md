# Spike results: pi-durable against nixie's durable core

This study read the source of `@earendil-works/pi-durable`, a durable agent harness, beside nixie's
own durable core, and the docs of 3 general durable execution engines. It ran no code. The study
informs the choice between 2 designs for one harness
([GEO-2966](https://linear.app/zgeoff/issue/GEO-2966)).

## Setup

| What was read                      | Version                                                      |
| ---------------------------------- | ------------------------------------------------------------ |
| pi-durable, in `packages/durable`  | 1.8.0, tag `v1.8.0`, commit `867444aa6`, released 2026-12-03 |
| pi-agent-core, in `packages/agent` | 1.8.0, the same commit                                       |
| pi-ai, in `packages/ai`            | 1.8.0, the same commit                                       |
| chord, in `packages/chord`         | 1.8.0, the same commit                                       |
| nixie                              | commit `345f11315`                                           |
| Restate                            | Server v1.8.1-hotfix.3, docs fetched 2026-12-08              |
| Temporal                           | Server v1.32.2, docs fetched 2026-12-08                      |
| DBOS                               | Python 3.7.0, docs fetched 2026-12-08                        |

Read each fact with its tag:

- [code] means a reader read the fact in source.
- [test] means a reader read it in the body of a test. A test known only by its title says so.
- [docs] means a reader read it only in a README, a spec or a doc page.
- [guess] means the fact is inferred, and nothing read states it.
- [checked] means this study opened the cited lines again after the first reading and found the
  claim true. [Section 1](#1-claims-checked-in-source) lists the 14 claims checked that way, and a
  later section tags a fact [checked] only where it repeats one of them. Every other fact rests on
  one reading.

Read each path this way:

- A library path that starts with `src/`, `test/`, `docs/spec.md`, `docs/suspendable/`,
  `CHANGELOG.md` or `README.md` sits under `packages/durable/` in the library's repo. A path that
  starts with `packages/` is relative to that repo's root.
- A path that starts with `modules/`, `apps/`, `guests/`, `libs/`, `research/` or
  `docs/architecture/` sits in this repo.

This doc uses 4 names throughout:

- "The library" is pi-durable.
- "The loop package" is pi-agent-core, and "the provider package" is pi-ai.
- "A library run" is what the library calls a `run`: the model calls and tool calls from one
  admitted input to its final answer. [docs] `docs/spec.md:54-57`
- "Design (a)" runs the library in a guest, with the library's own database file on the host and
  each entry copied to nixie's event log. "Design (b)" runs one thin loop with no session, where the
  host builds the model input from the event log before each model call and the log is the only
  transcript.

The library is large. Its source is 36,529 lines of TypeScript, its spec is 7,351 lines, and its
tests have 1,631 titles. The loop package's whole loop is one file of 952 lines,
`packages/agent/src/agent-loop.ts`. [code]

To count them again at the tag:

- Count the source lines with `wc -l` over the `.ts` files that `git ls-files` lists under
  `packages/durable/src`.
- Count the test titles as the lines under `packages/durable/test` and
  `packages/durable/test-workers` that open an `it(` or `test(` call, with or without a modifier
  such as `.each`.

## 1. Claims checked in source

This study opened the lines of each claim again and read them.

| #   | Claim                                                                                                                                                                                                                                                                      | Lines opened                                                                                                                                                                                                                                         | Result    |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| 1   | In nixie, an interrupted step adds no error and no retry delay, and no count limits how often the step is claimed again                                                                                                                                                    | `modules/tasks/src/task/projection/tasks-projection.ts:134-139,176-212`, `modules/tasks/src/step/build-step-failure-plan.ts:32-67`, `modules/tasks/src/task/projection/claim-task.ts:99-150,186-202`, and a search for every writer of `step_errors` | Confirmed |
| 2   | The event log holds no tool calls or results in a form that rebuilds a model input                                                                                                                                                                                         | `modules/tools/src/tool-called-codec.ts:5-23`, `modules/tools/src/tool-result-codec.ts:7-18`, `modules/sessions/src/turn/read-recent-turns.ts:54-61`, and a search for every reader of `toolUses`                                                    | Confirmed |
| 3   | The history builder that Codex uses does not give equal bytes for equal input, because each block ID is random, and the ID is random so that text before the block cannot guess it                                                                                         | `libs/wire/src/backup/mint-block-id.ts:1-5`, `modules/sessions/src/session/read-session-opening.ts:146,231`, `modules/sessions/src/turn/run-planned-turn.ts:103-125`                                                                                 | Confirmed |
| 4   | Nothing identifies a repeated direct tool call                                                                                                                                                                                                                             | `modules/tools/src/run-tool-call.ts:72-78`, `modules/actions/src/action/create-allowed-action.ts:116-139`                                                                                                                                            | Confirmed |
| 5   | The library has no lease and refuses no stale writer, and requires the host to ensure one owner                                                                                                                                                                            | `src/types.ts:696-704`, `README.md:1054`, `docs/spec.md:4957-4960`, and a search of `src/storage` and `src/session` for a lease or an epoch                                                                                                          | Confirmed |
| 6   | Once the `request` checkpoint is stored, the library charges a restart below the restart limit as a failed retry attempt, whether or not the request went out, and at the limit it ends the library run first                                                              | `src/harness/generation.ts:289-293,572-642`, `src/harness/live.ts:257-263`                                                                                                                                                                           | Confirmed |
| 7   | A tool call interrupted after its intent is stored runs again only when the stored intent and the current declaration both say `safe`                                                                                                                                      | `src/harness/tool.ts:236-243`                                                                                                                                                                                                                        | Confirmed |
| 8   | The library moves the first system message to the front when it is the baseline or only user messages precede it, and a live test measures the cache                                                                                                                       | `src/harness/context.ts:263-280`, `test/system-order-cache-e2e.test.ts:133-145`                                                                                                                                                                      | Confirmed |
| 9   | The library does not import the loop package                                                                                                                                                                                                                               | `packages/durable/package.json:185-194`, `src/harness/generation.ts:811,839`, and a search of `packages/durable` for the package name                                                                                                                | Confirmed |
| 10  | The provider package's Anthropic adapter keeps thread state for each session in process memory. It continues a thread only when the request carries a session ID and new messages follow a prefix that hashes the same with the same request settings, once for each reply | `packages/ai/src/api/anthropic-messages.ts:246-250,263-276,322-350,362-387,727-733`                                                                                                                                                                  | Confirmed |
| 11  | nixie's lease check guards only a write that calls it, and the step run ID check guards the action queue                                                                                                                                                                   | `modules/tasks/src/lease/require-lease.ts:7-26`, `modules/actions/src/action/build-action-queue.ts:34-44`                                                                                                                                            | Confirmed |
| 12  | A writable open of the library counts a restart for a `running` record only                                                                                                                                                                                                | `src/harness/scheduler.ts:479-517`                                                                                                                                                                                                                   | Confirmed |
| 13  | The loop package refuses to continue from an empty list or one that ends in an assistant message, and runs only the tool calls of the message it has just streamed                                                                                                         | `packages/agent/src/agent-loop.ts:86-92,144-150,268-279`                                                                                                                                                                                             | Confirmed |
| 14  | nixie's database writer sets WAL and `synchronous = full`                                                                                                                                                                                                                  | `libs/db/src/sqlite/sqlite-worker.ts:69-72,83-85`                                                                                                                                                                                                    | Confirmed |

Notes on the rows:

- Row 1 is confirmed as read, and nobody reproduced the loop itself. `task.step_interrupted` sets
  only `started_step_key` to null. `task.lease_expired` sets the state to `ready` and clears a pause
  request. Neither writes `step_errors` or `claimable_at`. The projection writes `step_errors` in 5
  places: 0 when the task is created, 0 at a step commit, 0 at a revival, 0 at a restart of the
  task, and the new count at `task.step_errored`. Only `buildStepFailurePlan` produces that last
  record, after a step function throws in a live process. A claim has 3 base conditions:
  `claimable_at` in the past, a `ready` or `running` state and no live lease. An interrupted step
  meets all 3 again at once. [checked] The claim's other filters select by kind of task, by runner
  and by a named task, and its `task_claim` gate bars a task under a hold, so a claim can still skip
  the task. [code] `modules/tasks/src/gate/build-gate-filter.ts:17-33`
- Row 2 needs its nuance. The log does hold a `tool_called` record and a `tool_result` record for
  each call, written mid-turn, with the input and the result as erasable fields. The history builder
  reads neither kind, and the records leave out what a model input needs.
  [Section 6](#6-what-design-b-needs-that-nixie-does-not-have) lists what they leave out.
- Row 3 has a doc that says the opposite. `docs/architecture/core/model-profiles.md:223-224` says a
  rebuild reads its block IDs from inputs of the step, "so the same log gives the same opening". The
  one caller outside tests passes no `mintBlockID`, so each block ID comes from
  `crypto.randomUUID()`. [checked]
- Row 4 has one exception that the row's lines show. A queued action whose hash matches an action of
  the same step key, or an open action of the same task, is identified as a repeat. A direct tool
  call gets `callID: crypto.randomUUID()` on each request and has no such check. [checked]
- Row 8 runs only with `PI_LIVE_E2E=1` and an Anthropic credential. It expects less than 0.2 of the
  prompt read from cache with the input first, and more than 0.8 with the system message first. This
  study did not run it. [checked]

## 2. The library mechanism by mechanism, beside nixie

### 2.1 The unit of work and its record

The library:

- A task is a durable state machine. Its record holds a checkpoint that names a phase, and a phase
  handler runs again from its top after a restart. [docs] `README.md:162`
- Every commit of a task's state replaces the whole record. [docs] `docs/spec.md:2309-2310`
- 3 built-in task kinds do the work of a library run: `pi.generation` for one assistant response and
  its tool round, `pi.tool` for one tool call and `pi.compaction` for one summary. [code]
  `src/harness/registry.ts:10`
- The transcript is a list of entries. An entry is immutable: no storage path updates or deletes
  one. [code] `src/storage/sqlite/commit.ts:243-261`, and a search of `src/storage` for a delete
- Mutable state sits in documents, such as `pi.live` for the model call in flight and the tool
  slots, `pi.inbox` for queued inputs, `pi.usage` for spend and `pi.provider` for the provider
  session ID. [code] `src/harness/live.ts:167-200`
- A phase must make durable progress. A phase that returns with its checkpoint unchanged ends its
  task `faulted`. [code] `src/harness/scheduler.ts:2440-2444`
- A task owns its child tasks, and owned work never outlives its owner: a task whose children still
  run holds its outcome as `completing`. [code] `src/harness/scheduler.ts:2589-2596`

nixie today:

- nixie does it another way. The unit is a task step, and one step is one whole model turn: every
  model call and every tool call until the model stops. The step key is
  `<taskID>:<committed_steps + 1>`. [code] `modules/tasks/src/task/projection/claim-task.ts:189`
- The record is the event log, which is append-only with erasable fields, plus projections built
  from it.
- nixie has no checkpoint inside a step. A step commits once, in one transaction, at its end. [code]
  `modules/tasks/src/step/write-step-commit.ts:41-213`
- nixie lacks the progress rule. Nothing ends a step that is interrupted again and again. See
  [2.5](#25-crash-loops).

### 2.2 The commit and the store

The library:

- One commit stores its entries, task records and document changes atomically. In SQLite, one SQL
  transaction covers the batches of a storage call. A batch that the storage refuses stops the call
  there: the batches before it are stored and published, and the refused batch and each later one
  are not. [code] `src/storage/sqlite/storage.ts:166-199`; [docs] `docs/spec.md:6927-6935`
- A writer groups the commits admitted while a storage call is in flight into the next call, and
  publishes them one by one in order. [code] `src/session/writer.ts:71-81`
- A commit marked deferred is seen by watchers before it is stored. The library defers 2 kinds:
  partial model output and running tool output. A crash loses the output that still waits for a
  throttle, and the commits not yet stored. Model output has one throttle, at most one partial every
  `partialIntervalMs`, and tool output has another, `outputIntervalMs`. Each is 100 ms by default.
  `persistWithinMs` bounds the commits not yet stored at 1,000 ms by default. [docs]
  `docs/spec.md:5112-5119`; [code] `src/harness/generation.ts:755-769`,
  `src/harness/tool.ts:689,1004`, `src/harness/agent.ts:37-41`
- An error that a storage method throws fails the Session, and nothing above the storage retries. A
  host reopens, and a call that threw may or may not have committed. [docs] `docs/spec.md:6888-6894`
- A read that the storage refuses as invalid, and a read whose caller cancelled it, fail only their
  call. An error from a commit always fails the Session. [docs] `docs/spec.md:6915-6920`
- SQLite mints IDs from a counter in process memory and saves it at commit. A task or a submission
  written with an ID that its type already owns is an upsert. [code]
  `src/storage/sqlite/storage.ts:186-193,250-254`, `src/storage/sqlite/commit.ts:251-258`
- The SQLite driver for Node sets `journal_mode = WAL` and `synchronous = NORMAL`, so the newest
  commit can be lost on a power failure. [code] `packages/chord/src/sqlite/node.ts:220-221`
- A storage conformance suite of 32 cases runs on every backend. [test]
  `src/testing/storage-conformance.ts`

nixie today:

- nixie has the atomic commit: every write transaction runs through `withWriteTransaction` on one
  writer. [code] `modules/log/src/record/with-write-transaction.ts:33`
- nixie's writer sets WAL and `synchronous = full`, so every commit syncs to disk in full. [checked]
  `libs/db/src/sqlite/sqlite-worker.ts:69-72,83-85`; [docs]
  `docs/architecture/core/database.md:23-26`
- nixie lacks group commit and deferred commits. A live reply is its own lease-guarded transaction
  mid-turn. [code] `modules/sessions/src/turn/write-live-reply.ts:23-52`
- nixie does the failure another way. A step function that throws writes `task.step_errored`, and a
  task fails after 3 such errors. An error outside a step function stops its pool and exits the
  server. [code] `modules/tasks/src/step/default-max-step-errors.ts:1`,
  `modules/tasks/src/task/start-claim-pool.ts:43-46,97-99`
- Every key-store ID in nixie is random, by rule, so 2 writers cannot mint the same key-store ID.

### 2.3 One owner

The library:

- A `running` task record holds no owner ID and no expiry. [checked] `src/types.ts:696-704`
- The library has no lease, no owner token and no writer epoch. A search of its storage, session and
  store code finds none. [checked]
- The README states the obligation: "One process writes a storage at a time; there is no
  cross-process locking". [checked] `README.md:1054`
- The spec states it for a harness: "Old and new Harness instances must never own the same Session
  concurrently". [checked] `docs/spec.md:4957-4960`
- What 2 writers on one SQLite file would do is a guess, and no test covers it. The seqs would stay
  unique, because each transaction reads `next_seq`. Both processes would mint the same IDs, a
  colliding entry would be refused and fail that Session, and a colliding task or submission would
  overwrite the other process's record without an error. [guess]

nixie today:

- nixie has leases, on 2 kinds of work only: `task` and `action`. A lease lasts 60,000 ms and renews
  at a third of that. [code] `modules/tasks/src/types.ts:130`,
  `modules/tasks/src/lease/start-lease-renewal.ts`
- nixie checks the lease in each write that calls `requireLease`. The check refuses those writes and
  no others: it cannot stop a write to a file that never asks it. [checked]
  `modules/tasks/src/lease/require-lease.ts:7-26`
- nixie has a writer epoch, checked in every write transaction, so one process writes the database.
  [code] `modules/log/src/record/with-write-transaction.ts:33`
- A guest can outlive its step's lease, so the action queue also refuses a call whose step run ID,
  `stepKey@generation`, is not the current claim's. [checked]
  `modules/actions/src/action/build-action-queue.ts:34-44`
- That check covers queued actions. For a direct tool call, a reader found a step check only on the
  proposal path of the call recorder and in some direct tools. [code]
  `modules/tools/src/call-record/make-call-recorder.ts:312`

Under design (a), a writable open of the library treats every `running` record as interrupted, and
the library refuses no second writer. nixie's lease does not close that gap for a separate file. An
old guest can outlive its lease, and it can still write the file after a new holder has opened it.
Design (a) therefore has to exclude a stale writer at the store, or prove that the old guest has
stopped before `open()` runs. How it does so is an open question of the
[pi-durable spike](https://linear.app/zgeoff/issue/GEO-2967).

### 2.4 Restart

```mermaid
flowchart TD
  open["A writable open()"] --> scan["One commit over every live task"]
  scan --> counted["A running record: written back as pending, restarts one higher"]
  scan --> kept["A pending, waiting, sleeping or completing record: unchanged"]
  counted --> reconcile["Reconcile pass: commits abort marks and held outcomes"]
  kept --> reconcile
  reconcile --> resume["resume(): scheduling starts"]
  resume --> limit{"restarts at restartLimit?"}
  limit -->|no| phase["The phase handler runs again from its top"]
  limit -->|yes| ended["One commit ends the task where a person can see it"]
```

The library:

- A writable `Harness.open()` does the recovery. A read-only open loads the records and changes
  none. [checked] `src/harness/scheduler.ts:479-517`
- A stored status is the whole distinction. `running` means in flight, and `waiting`, `sleeping` and
  `completing` mean parked. [docs] `docs/spec.md:2595-2596`
- A clean `close()` is not a crash. It writes the tasks it stopped back as `pending` with no count.
  [code] `src/harness/scheduler.ts:621-636`
- A crash counts every task that was running, "not only the one that killed it, so a long stream
  next to the culprit can end too". [docs] `docs/spec.md:2621-2622`
- The reconcile pass applies what a crash left unapplied: abort marks below a cancelled owner, and
  held outcomes whose children have ended. [code] `src/harness/scheduler.ts:1086-1124`
- Open starts no work. Scheduling starts at `resume()` or at a call that implies it. [code]
  `src/harness/scheduler.ts:479-481,529-534`

nixie today:

- nixie has a restart sweep of 5 stages. [code]
  `modules/tasks/src/lease/run-restart-sweep.ts:26-112`
  1. Free every lease of an older writer epoch, and move each `running` task to `ready`.
  2. Write `task.step_interrupted` for each task with a started step.
  3. Turn each action with an open attempt into an unknown outcome.
  4. Fire each overdue step timer.
  5. Remove stale sandboxes and secrets that no holder needs.
- nixie has 9 more repairs at start outside the sweep, such as the restore pause, `reviveHeldTasks`
  and the calls sweep.
- nixie has no count on stage 1 or stage 2. See [2.5](#25-crash-loops).
- nixie lacks the split between a crash and a clean close for a step: both interrupt the step, and
  the step runs again whole.

### 2.5 Crash loops

The library:

- `settings.restartLimit` is 5 by default. A value below 1 becomes 5, and `Infinity` turns the limit
  off. [code] `src/harness/agent.ts:60-66`
- `restarts` counts the writable opens that found the same task `running` with no changed state
  between them. A commit of a state that differs from the current one resets it, and so does an
  abort mark. Committing the same checkpoint again does not. [code]
  `src/harness/scheduler.ts:3214-3217,3303-3307`
- The count of restarts is separate from the retry policy's count of attempts. The `request` phase
  checks the restart limit first. Below the limit, a restart that finds a stored `request`
  checkpoint charges a failed attempt and commits a new state, so a model request that crashes its
  host every time ends its library run when the retries run out. At the limit, as on the first crash
  with a `restartLimit` of 1, the library run ends `restart_limit` and no attempt is charged.
  [checked] `src/harness/generation.ts:289-293,572-642`, `src/harness/live.ts:257-263`. With the
  default of 3 retries, that is the fourth attempt. [code] `src/harness/agent.ts:23-28`
- At the restart limit a built-in task ends where a person can see it: a tool call ends with an
  error result that says it "was interrupted N times in a row", a model call ends its library run
  `restart_limit`, and a compaction records a failure. [code] `src/harness/tool.ts:384-401`,
  `src/harness/generation.ts:622-642`
- Past the limit the task skips its own cleanup, because "that cleanup may be what cut the task
  off". [code] `src/harness/live.ts:265-274`
- The README names the failure: "Work that deterministically crashes its process, by exhausting
  memory or CPU before its next checkpoint, would otherwise be resumed and crash again forever".
  [docs] `README.md:265`
- The library fixed this failure in 3 steps. Version 1.4.0 added the count and parked the task. 5
  review commits in that release fixed ways the count was wrong. Version 1.5.0 replaced parking with
  a visible end, and made a crash during a model request a failed attempt, after a host that died
  mid-request sent the request again on every open "forever". [docs]
  `CHANGELOG.md:209-210,274,288,299`

nixie today:

- nixie lacks a limit for a step that kills its process. An interrupted step adds neither an error
  nor a retry delay: `task.step_interrupted` clears only the started step key, and
  `task.lease_expired` sets the state to `ready` and clears a pause request. [checked]
  `modules/tasks/src/task/projection/tasks-projection.ts:188-197`
- The step error count rises only when a step function throws in a live process. A step commit, a
  revival and a restart of the task set it back to 0. [checked]
  `modules/tasks/src/step/build-step-failure-plan.ts:37`
- So a step that exhausts memory, or that the container runtime kills, is marked interrupted, and
  its task meets the 3 base conditions of a claim again: `claimable_at` in the past, a `ready` or
  `running` state and no live lease. [checked]
  `modules/tasks/src/task/projection/claim-task.ts:99-150`. A claim's other filters, from line 109,
  select by kind of task, by runner and by a named task, and its gate bars a task under a hold.
  [code] `modules/tasks/src/gate/build-gate-filter.ts:17-33`
- Each piece of that loop is read in code. Nobody reproduced the loop, so the loop itself is a
  guess. [guess]
- nixie has a bound for actions. An unknown outcome goes to the user by the third unknown in a row.
  It goes sooner when the connector declares no reconcile, when the retry schedule has no attempt
  left, or when the idempotency key is no longer kept. [code]
  `modules/actions/src/action/pick-reconcile-step.ts:5-6,26-46`
- nixie has a bound for model calls inside a turn, `limits.modelCalls`, and turn and dollar limits
  for a started task.
- The turn limit counts `model.turn_ended` records. [code]
  `modules/sessions/src/task/build-turns-meter.ts:7-12`. A turn interrupted before that record is
  written would not count toward it. [guess]
- The dollar limit reads one of 2 sources. A task run that has a meter or a saved meter read counts
  the meter reads of its sandboxes and the dollars of its worker runs. A task run with neither
  prices its records, which include failed-turn spend, summaries and worker charges. [code]
  `modules/sessions/src/task/build-dollars-meter.ts:26-61`. From either source, an interrupted turn
  would escape the limit for the charges not yet written at the crash. [guess]

### 2.6 The model call

```mermaid
flowchart TD
  prepare["prepare: render the prompt"] -->|"commit: the request checkpoint, with settings and cutoff pinned"| request["request: send, and stream the answer"]
  request -.->|"deferred commits: partial output"| request
  request -->|"commit: the assistant entry with its usage, and the next state"| next{"Next state"}
  next -->|"an answer"| finish["finish"]
  next -->|"tool calls: the same commit creates a tool task for each call, or for the first call only in a sequential round"| tools["tools: wait for every call of the round"]
  next -->|"an error that retries"| retry["retry: a stored sleep"]
  next -->|"a first overflow, with compaction on and an eligible cut"| compaction["Wait for one compaction"]
  retry -->|"commit: attempt one higher"| prepare
  compaction -->|"the compaction stored a summary"| prepare
  compaction -->|"the compaction failed or stored no summary"| failed
  request -->|"restart below the restart limit, with the request checkpoint stored"| interrupted["commit: a stored partial, when there is one, becomes an aborted entry, and the attempt fails"]
  request -->|"restart at the restart limit"| cutoff["The library run ends restart_limit, and no attempt is charged"]
  interrupted -->|"a retry is left"| retry
  interrupted -->|"no retry is left"| failed["The library run ends with a failure"]
```

The library:

- One `pi.generation` task covers one assistant response and its tool round, with the phases
  `prepare`, `request`, `retry`, `poll`, `tools`, `finish`, `drain`, `afterTools` and `yield`. The
  task can send several requests: one for each attempt under the retry policy, and the polls of a
  deferred response. [code] `src/harness/generation.ts:72-158,329-355`
- The `request` checkpoint pins the model, the thinking level, the stream options and a `cutoff`
  entry ID. A request sent again after a clean close uses them unchanged. [code]
  `src/harness/generation.ts:270-287`; [test] `test/harness-generation-recovery.test.ts:75-123`
- One commit classifies the answer: it appends the assistant entry with its usage, and sets the next
  state. [code] `src/harness/generation.ts:829-924`
- The partial message of a model call goes to `pi.live`, at most one commit every
  `partialIntervalMs`, 100 ms by default. A tool's running output has its own setting,
  `outputIntervalMs`. [code] `src/harness/generation.ts:761-826`, `src/harness/tool.ts:689,1004`
- Below the restart limit, a restart that finds a stored `request` checkpoint is a failed attempt,
  whether or not the request went out, and the library never sends the same attempt again. With a
  retry left, the next attempt sends a new request after the retry delay. At the restart limit, the
  library run ends `restart_limit` before any attempt is charged. A stored partial becomes an
  aborted entry, and with no stored partial no entry is appended. [checked]
  `src/harness/generation.ts:289-293,572-642`; [code] `src/harness/generation.ts:732-736`
- Later requests leave out every assistant message whose stop reason is `aborted`, `error` or
  `deferred`. [code] `src/harness/context.ts:10,283-289`
- The retry policy defaults to 3 retries with waits of 2, 4 and 8 seconds, and no jitter. The retry
  delay is a stored sleep that holds no process. [code] `src/harness/agent.ts:23-28`,
  `packages/ai/src/utils/retry.ts:198-202`
- After a retry delay the task goes back to `prepare`, so the prompt renders again and settings
  changed meanwhile apply. [code] `src/harness/generation.ts:345-346`
- Which errors retry comes from matching the provider's error text against 2 lists of patterns.
  [code] `packages/ai/src/utils/retry.ts:7-177`

nixie today:

- nixie does it another way. The model call runs inside a harness in a guest, and the host sees
  frames: `assistant`, `read`, `call`, `ended`, `failed` and others.
- nixie lacks a record of one model call. `model.turn_ended` is written once for each step, at
  commit, with usage summed over the turn. [code]
  `modules/sessions/src/step/build-step-result.ts:113-138`
- A crash mid-turn runs the whole step again. The rerun first voids the live replies of the lost
  attempt with reason `attempt_lost`. On the Agent SDK harness it resumes the session at the last
  committed boundary, on a new fork. On the Codex harness it rebuilds the history from the log.
  [code] `modules/sessions/src/turn/run-resumed-turn.ts:79-86`
- nixie has step retries: a step error sets `claimable_at`, and a task fails after 3. The
  conversation never fails.
- nixie lacks the pinned request. A rerun renders everything again.

### 2.7 The tool call

```mermaid
flowchart TD
  round["The model call's commit: the assistant entry and a tool task for each call, or for the first call only in a sequential round"] --> validate["call: validate, and run the beforeTool hooks"]
  validate -->|"commit: the intent, with the arguments and the replay flag"| execute["execute: the tool runs"]
  execute -.->|"deferred commits: running output"| execute
  execute -->|"commit: the result entry and the task's outcome"| committed["The result committed"]
  validate -->|"restart before the intent commit"| validate
  execute -->|"restart before the result commit"| safe{"Do the stored intent and the current declaration both say safe?"}
  safe -->|"yes"| execute
  safe -->|"no: commit an error result that says the tool may have partially run"| committed
  committed --> wake["The model-call task wakes when every call of the round has an outcome"]
```

The library:

- One commit appends the assistant entry and creates a tool task for each call. In a sequential
  round it creates only the first call's task, and each later call gets its task when the call
  before it ends. [code] `src/harness/generation.ts:1178-1205,364-385`
- A tool task commits its intent, the checkpoint `{ phase: "execute", arguments, replay }`, before
  it runs the tool. [code] `src/harness/tool.ts:360-382`
- The spec names the pattern: commit an intent phase, perform the effect, commit the outcome.
  "Reopening in an intent phase means the effect may have happened." [docs] `docs/spec.md:2431-2440`
- A tool declares `replay: "safe"` or `"unsafe"`, and an omitted value is `unsafe`. [code]
  `src/harness/tool.ts:229`
- A call interrupted after its intent runs again only when the stored intent and the tool's current
  declaration both say `safe`. [checked] `src/harness/tool.ts:236-243`
- The error result holds the partial output, then "Tool X was interrupted and may have partially
  run". [test] `test/harness-tools-recovery.test.ts:109-134`
- A call that finished but whose result commit was not stored follows the same rule. An unsafe call
  ends `interrupted` though it ran to its end. [docs] `docs/spec.md:4145-4148`
- A safe rerun gets the stored arguments and skips the `beforeTool` hooks. [code]
  `src/harness/tool.ts:244-257`
- The library's own `read`, `write`, `edit` and `bash` tools declare nothing, so they are unsafe.
  Only `codemode` and `tool_search` declare `safe`. [code] `src/codemode/codemode.ts:252`,
  `src/tool-search/tool-search.ts:75`
- Each result is its own commit, so a tool call whose result committed survives a crash that
  interrupts a sibling. [code] `src/harness/tool.ts:1178-1225`
- The spec is plain that this is not exactly-once: "a replay-safe tool with external effects still
  needs its own idempotency". [docs] `docs/spec.md:4125-4128`

nixie today:

- nixie records each call mid-turn: `tool_called` before the tool runs and `tool_result` when it
  settles. [code] `modules/tools/src/run-tool-call.ts:265-288,392`
- nixie lacks a way to use those records on a rerun. Each request gets a new `callID`. [checked]
  `modules/tools/src/run-tool-call.ts:78`
- The model's tool-use ID is stored when the harness sends one, under the meta key that its
  descriptor names, and is null otherwise. [code] `modules/tools/src/create-run-server.ts:128-136`.
  On a rerun the model writes the call again, so the ID would be a new one. [guess]
- So when a step runs again and the model calls a direct tool again, the tool runs again. No doc
  that the readers opened says so.
- nixie does effects on outside systems another way, and further than the library. An action goes
  through a queue, with an attempt record, an idempotency key toward the outside system, an unknown
  outcome after an interrupted attempt, a reconcile check, and a question to the user by the third
  unknown in a row. Decision 0019 forbids a blind retry of an action that may have been sent.
- nixie identifies a repeated action by its hash. [checked]
  `modules/actions/src/action/create-allowed-action.ts:116-139`
- nixie decides policy at each tool call, at one decision point. [code]
  `modules/tools/src/run-tool-call.ts:208`

### 2.8 Building the model input, and the prompt cache

The library:

- Each request is derived from committed entries, never from a stored message array. `request` reads
  the context as of the pinned `cutoff`. A `beforeRequest` hook can then replace the derived
  messages. [code] `src/harness/generation.ts:310-315`
- The derivation puts each assistant message's tool results directly after it, in the order of the
  calls, whatever order they finished in. A missing result is made up as an error result, and a
  result with no call is dropped. [code] `src/harness/context.ts:344-382`
- The first system message moves to the front when only user messages precede it, and when it is the
  baseline, which is the first `pi.system` entry after the head marker. Any other system message
  stays where it was committed. A library run's input is committed before the prompt renders, so
  without the move a request would start with the user message. [checked]
  `src/harness/context.ts:263-280`
- A change of prompt or tools appends a `pi.system` entry that holds only the change, and the
  earlier prefix stays as it was. A new head marker with no later `pi.system` entry gets one
  complete baseline, which omits every retained earlier `pi.system` entry from the context. A change
  of section order removes every section and adds each one again. [code]
  `src/harness/prompt.ts:54-93`
- The host's prompt renderers have to be deterministic: "any change in rendered text, such as an
  embedded timestamp, appends a system delta and invalidates provider prompt caches". So the prefix
  stays the same only while the rendered context does, and it helps only with a provider that caches
  a leading prefix. [docs] `docs/spec.md:4875-4890`
- The library fits no image by itself. A host fits its input with `fitImage` or `fitImages` before
  it submits the input, and the `fit-images` extension fits the images of each result that a
  model-issued call writes, before the result is stored. The extension leaves the result of a nested
  call as it is. No stored byte changes later. [docs] `docs/spec.md:4760-4778`
- Each conversation keeps a provider session ID, a UUIDv7 in the `pi.provider` document, sent with
  every request. A reset, a compaction, a model change and a reopen keep it. [code]
  `src/harness/provider.ts:6-20`
- 2 live tests measure the cache: the system-order test of row 8, and a test on a ChatGPT plan model
  that expects 3 cached turns to each read at least 90% of the prompt from cache. [test]
  `test/provider-session-cache-e2e.test.ts:48-125`

nixie today:

- On the Agent SDK harness, nixie does it another way: the harness's own session holds the
  transcript, and the host sends only what is new. The session is a second record of the
  conversation, beside the log.
- On the Codex harness, nixie builds the history from the log at every step, with
  `readSessionOpening`. That builder reads only 6 record kinds, none of them a tool call or a tool
  result. [checked] `modules/sessions/src/turn/read-recent-turns.ts:54-61`. Its budget is
  `rebuildTokens`, 30,000 by default. [code]
- nixie's builder lacks 2 separate properties.
  - Equal input does not give equal bytes: each `<system-message>` block gets a random ID, and the
    timestamps come from the clock.
  - A longer transcript does not keep the earlier bytes as its prefix: the start line changes, the
    window slides, and the whole history sits in the first user message.
- The random ID is [checked], at `libs/wire/src/backup/mint-block-id.ts:1-5`, and the other 4 are
  [code].
- The block ID is random for a reason: text written before the block must not be able to guess the
  ID and close the block early. [checked] `libs/wire/src/backup/mint-block-id.ts:1-5`
- nixie has a cache lifetime setting for the Agent SDK harness, and nothing that addresses a prompt
  cache for a harness with no session.

### 2.9 State the provider package keeps in process memory

Both designs call models through the provider package, so each fact here holds for both.

- The Anthropic adapter keeps, for each session ID, where the next request can continue: a map at
  module level, capped at 10,000 sessions. When new messages follow a prefix that still hashes the
  same, the next request sends only the new messages and leaves out `system` and `tools`. The hash
  covers the prefix messages and the request settings: the provider, the base URL, the model,
  `system`, `tools`, the thinking setting, the output config, the tool choice, the betas and the
  fallbacks. Each reply can be continued once: the adapter deletes the stored state as it uses it.
  [checked] `packages/ai/src/api/anthropic-messages.ts:263-276,322-350,362-387`
- That map is in use only for a request that carries `options.sessionId` with caching on, and by
  default only when the base URL contains `api.anthropic.com`. A model's
  `compat.supportsMessageThreads` setting replaces the URL default. [checked]
  `packages/ai/src/api/anthropic-messages.ts:246-250,727-733`
- A new process starts with an empty map, so its first request sends everything. [guess]
- The adapter remembers in process memory, for each session ID, that Anthropic refused strict tools.
  [code] `packages/ai/src/api/anthropic-messages.ts:777,819`
- `max_tokens` is clamped against an estimate of the input, so it changes from call to call near the
  context window, and the thinking budget changes with it. A comment in the cache-warming module
  says Anthropic keys the message cache on the thinking budget. [code]
  `packages/ai/src/api/simple-options.ts:25-35`
- The 4 main adapters build their SDK clients with no retries, and the provider package's own retry
  count defaults to 0. [code] `packages/ai/src/utils/provider-retry.ts:119`

### 2.10 Inputs, queued inputs and steering

The library:

- A submission is a stored record behind a host's awaitable call. A `requestId` dedupes it within a
  conversation, among submissions of one type. The content is not compared: the same `requestId`
  with other content returns the first submission's ID. The same `requestId` with another type
  throws. [code] `src/harness/submissions.ts:229-237`; [test]
  `test/harness-submissions.test.ts:82-107`
- An input that arrives while a library run is busy queues in `pi.inbox`, as a steer or a follow-up,
  and nothing enters the transcript at that moment. A caller can ask for a refusal instead, with
  `whenBusy: "reject"`. [code] `src/harness/submissions.ts:253-297`
- A steer is placed only at a boundary, and never into a model call or a tool in flight. There are 2
  boundaries. After a tool round, the steer is placed once every tool of the round has ended, and it
  joins the library run. After a final answer, the library run settles with its answer, and the
  steer starts a new library run. A queued reset turns the boundary after a tool round into a final
  one: the library run ends `reset`, and the steer starts a new library run. [code]
  `src/harness/generation.ts:989-1001,1307-1320`, `src/harness/inbox.ts:74-95`
- A parked tool call keeps its library run busy, so new messages queue behind it. [docs]
  `docs/spec.md:7247-7248`

nixie today:

- nixie has an inbox: records on the task's thread, a read cursor that only the step commit moves,
  and rules for which record wakes a task.
- nixie has live messages on the Agent SDK harness: a `message` frame pushed into the turn in
  flight, and a message from the user that can interrupt the model call in flight. The Codex harness
  has neither.
- nixie lacks a dedupe key on an input like `requestId`. Triggers dedupe by key.

A message that interrupts the model call in flight has no match in the library's steering. The
[earlier spike](../pi-durable-guest/README.md) measured an interrupt that stopped a model answer in
56 ms. That interrupt is the library's abort, which ends the library run. A steer waits for a
boundary.

### 2.11 Parking, sleeps, signals and deadlines

The library:

- A task parks by committing `sleeping` with a deadline, a list of signal keys or both, or `waiting`
  on other tasks. A parked task holds no process. [code] `src/types.ts:686-736`
- A phase cannot sleep in memory. The reason is in the spec: a phase reruns from its top, so "a
  deadline computed inside the phase would move on every rerun". [docs] `docs/spec.md:2853-2856`
- A signal is a commit that stores a value under a key in the task's record. A signal that arrives
  early is kept. A key wakes one wait and no more. [code] `src/signals.ts:198-225,278-298`
- A signal that arrives after the deadline, before the scheduler woke the task, returns `closed`, so
  the sender never believes a late answer was taken. [code] `src/signals.ts:214-220`
- A tool call can park, on a deadline, on signals or on child tasks. A restart while it is parked
  interrupts nothing. [docs] `docs/spec.md:4174-4175`
- The host has to arm its own wakeup, from `Harness.wake()`, before any call that can start work.
  [docs] `docs/spec.md:2936-2940`

nixie today:

- nixie has 18 kinds of wait, each with its own storage and its own waker. They include message
  waits, proposal waits, action outcomes across steps, step timers, schedules, reminders, snoozes,
  wake rules for mail and texts, limit holds, tap holds, policy holds, a step's retry delay and an
  action's retry or reconcile time. 3 of the 18 live in memory only, and a crash drops them.
- No production runner sets a step timer. The timers projection, the timer pool and sweep stage 4
  have one producer, a test task. [code] `apps/server/src/test-utils/run-test-task-step.ts:27`
- nixie lacks a wait inside a tool call that survives a restart. A tool call that waits for an
  action's outcome polls in memory for 10,000 ms, and the outcome later arrives in the inbox.

### 2.12 Abort

The library:

- An abort is a stored mark. From the commit of the mark, every commit of the running invocation is
  refused, and the invocation's signal fires. [code] `src/harness/scheduler.ts:3124-3126`
- The abort handler runs only after the task's owned work has ended, bottom-up. [docs]
  `docs/spec.md:2818-2822`
- `abortTask()` waits for the running invocation to end, so a tool that ignores its signal keeps it
  waiting. The wait ends early when the Session fails, or when the caller's own context is
  cancelled. [code] `src/harness/scheduler.ts:668-672`
- Tests cover a crash at each step of the abort. [test]
  `test/harness-tasks-recovery.test.ts:293-428`

nixie today:

- nixie has an `interrupt` frame, declared by both harnesses, and stop and cancel controls on tasks
  and actions.
- nixie does a stale writer another way: `requireLease` refuses the write of a runner that lost its
  lease.

### 2.13 Overflow and compaction

The library:

- An overflow is identified from the provider's error text, and the retry policy never retries one.
  [code] `src/harness/generation.ts:873-900`
- An overflow starts one compaction for that model call when compaction is enabled, the attempt has
  not compacted already, and the history has an eligible cut. When the compaction completes with a
  summary entry, the request goes out again on the same attempt number. With no eligible cut, or
  when the compaction fails or returns no entry, the library run fails with a model error and
  nothing is sent again. [code] `src/harness/generation.ts:210-215,873-900`; [test]
  `test/harness-compaction.test.ts:1231-1259`
- A second overflow fails the library run with a model error: the attempt has compacted already, and
  an overflow never retries. [code] `src/harness/generation.ts:873-921`; [test]
  `test/harness-compaction.test.ts:1261-1276`
- A compaction appends a summary entry that marks where the active transcript now starts. It deletes
  nothing. [docs] `docs/spec.md:307-309`
- 2 thresholds start a compaction before an overflow: one in the background and one that blocks the
  model call. [code] `src/harness/generation.ts:252-277`
- The summary request leaves out thinking, after a session of 996,000 tokens produced a summary
  request of 1.38 million. [docs] `CHANGELOG.md:369`

nixie today:

- nixie has its own compaction, by decision 0015, with the harness's compaction off.
- nixie has an overflow outcome on the Agent SDK harness. On the Codex harness an overflow is a
  plain error, and the step fails.

### 2.14 Usage

The library:

- Every assistant entry is appended with its usage in the same commit, including failed attempts and
  partials turned into aborted entries. [code] `src/harness/generation.ts:1326-1337`
- A stream that crashes before its first stored partial leaves no entry, and that attempt's usage is
  lost. [docs] `docs/spec.md:5115-5118`

nixie today:

- nixie has no record of one model call's usage for a conversation turn or a task turn. `call`
  frames are priced in memory, and `model.turn_ended` holds the sum.
- A turn interrupted by a crash writes no `model.turn_ended`, so its usage is lost whole. [guess]

### 2.15 Limits on the work of one input

The library:

- `maxTurns` is optional, and unset means no limit. It bounds the tool rounds of a library run, and
  the check runs after a round's tools have run. [code] `src/harness/generation.ts:1273-1306`;
  [docs] `README.md:498-508`
- An `onYield` continuation starts the count over, and a follow-up that an after-run task submits
  starts a library run with a new count. [docs] `docs/spec.md:5155,7217-7219`
- The [earlier spike](../pi-durable-guest/README.md) says "The library has no limit on model calls".
  Read it with this qualifier: `maxTurns` can bound the tool rounds of one library run, and nothing
  bounds the total of model requests.

nixie today:

- nixie has `limits.modelCalls` on the wire, which the Agent SDK harness passes to the SDK and the
  Codex guest counts for itself.

### 2.16 Upgrades with work in flight

The library:

- A task record holds a version. A newer definition migrates the record when the task is next
  reserved, in the same commit that makes it `running`. A task with no fitting definition stays
  blocked and is never ended for that reason. [docs] `docs/spec.md:2579-2586,2642-2646`
- The SQLite schema is at version 3, and a database newer than the code is refused. [code]
  `src/storage/sqlite/migrations.ts:11-137`
- Version 1.5.0 migrated records that an earlier unreleased build wrote: a library run in flight had
  no `turns` field there, and without the migration it failed its next tool round. [docs]
  `CHANGELOG.md:225`

nixie today:

- nixie has numbered migrations, and a step in flight across an upgrade runs again whole on the new
  code, from the log. No checkpoint inside a step has to migrate.

### 2.17 Deleting what was said

The library:

- No storage path deletes or rewrites an entry. A compaction or a reset appends a marker, and "does
  not remove older entries from storage". [docs] `docs/spec.md:307-309`
- Only document revisions are deleted, for a document that keeps only its current content: when a
  newer base replaces them, and when the document is retired. [code]
  `src/storage/sqlite/commit.ts:322-325,396-411,465-469`

nixie today:

- nixie has erasable fields on log records, and an erasure that a crash left open is finished at the
  next start.

Under design (a), the library's file would hold a second copy of everything said, in records the
library never deletes. Erasure would need its own way into that file. This study found no library
API for it.

## 3. Failure case by failure case

Each row is one point where a process dies. "Whole step" means nixie runs the step again from its
start.

| Crash point                                                    | The library                                                                                                                                                                                                                                                                                                                                                                | nixie today                                                                                                                                              |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Input admitted, model-call task still `pending`                | No count: open leaves a `pending` record as it is, and `prepare` runs. [checked] `src/harness/scheduler.ts:479-517`                                                                                                                                                                                                                                                        | The inbox record is durable, and the next claim starts the step.                                                                                         |
| Rendering the prompt in `prepare`, before the `request` commit | `restarts` rises by one. Below the restart limit, `prepare` runs again from the top. At the limit, it ends the library run `restart_limit` before it renders. No attempt is charged. [code] `src/harness/generation.ts:202-203`                                                                                                                                            | Whole step.                                                                                                                                              |
| Request pinned, no partial stored yet                          | Below the restart limit, charged as a failed attempt, even when the request never went out. No aborted entry, and the attempt's usage is lost. [docs] `docs/spec.md:5115-5118`                                                                                                                                                                                             | Whole step. No reply was written, so nothing is voided.                                                                                                  |
| Mid-stream, a partial stored                                   | Charged, below the restart limit. The partial becomes an `aborted` entry. With a retry left, the task sleeps the retry delay, and the next request leaves the partial out. With none left, the library run ends `interrupted`. [test] `test/harness-restart-failure.test.ts:141-178`; [checked] `src/harness/generation.ts:572-613`                                        | Whole step. Live replies of the lost attempt are voided `attempt_lost`.                                                                                  |
| Stream done, classify commit not stored                        | Same as mid-stream: the answer is lost apart from the last stored partial. [code] `src/harness/generation.ts:324-326`                                                                                                                                                                                                                                                      | Whole step.                                                                                                                                              |
| Tool call validated, intent not stored                         | The `call` phase runs again from the top, hooks included, and the tool runs once. [test] `test/harness-tools-recovery.test.ts:277-314`                                                                                                                                                                                                                                     | Whole step. A direct tool the model calls again runs again.                                                                                              |
| Tool running, intent stored                                    | Runs again only when both sides say `safe`. Otherwise an error result says it may have partly run. [checked] `src/harness/tool.ts:236-243`                                                                                                                                                                                                                                 | Whole step. A direct tool runs again. An action with an open attempt becomes an unknown outcome.                                                         |
| Tool finished, result commit not stored                        | The same rule: an unsafe call ends `interrupted` though it finished. [docs] `docs/spec.md:4145-4148`                                                                                                                                                                                                                                                                       | Whole step. A direct tool that the model calls again runs again.                                                                                         |
| The result of one of several parallel tools committed          | The committed result stays. A sibling with its intent stored follows the rule for a tool with its intent stored. A sibling with a task and no stored intent runs its `call` phase again, hooks included. A later call of a sequential round has no task until the call before it ends. [code] `src/harness/tool.ts:156-185,225-234`, `src/harness/generation.ts:1184-1193` | Whole step. That call's `tool_result` record stays in the log, and nothing reads it for the rerun.                                                       |
| All results stored, next model call not started                | The model-call task wakes and starts the next call. No tool runs again. [test] `test/harness-tools-recovery.test.ts:316-351`                                                                                                                                                                                                                                               | Whole step.                                                                                                                                              |
| During a retry delay                                           | The task is `sleeping`, gains no restart, and wakes at its stored time. [test] `test/harness-restart-failure.test.ts:275-328`                                                                                                                                                                                                                                              | The retry delay is `claimable_at` on the task, which is stored.                                                                                          |
| Tool call parked on a deadline or a signal                     | Nothing runs at restart, and the wake runs the tool again with its stored checkpoint. [docs] `docs/spec.md:4159-4175`                                                                                                                                                                                                                                                      | nixie has no parked tool call. An approval wait is an action hold or a proposal wait across steps.                                                       |
| The same point 5 times in a row                                | With the default `restartLimit` of 5 and no changed state between the crashes, the task ends with a visible failure. A crash during a model request ends sooner, when the retries run out. [code] `src/harness/live.ts:250-263`                                                                                                                                            | No limit. The task meets the base conditions of a claim each time. [checked]                                                                             |
| During an abort                                                | The mark is stored, and the abort handler runs again after a restart. [test] `test/harness-tasks-recovery.test.ts:293-428`                                                                                                                                                                                                                                                 | The step is interrupted. Stop and cancel are projections over records.                                                                                   |
| During a compaction's summary request                          | After a clean close, the summary request is sent again once, and only the answered attempt's usage counts. [test] `test/harness-compaction.test.ts:1707-1728`. After a crash at the restart limit, the compaction fails into `compactionFailure`, and nothing is sent again. [test] `test/harness-restart-failure.test.ts:438-475`                                         | nixie's compaction is its own task. The summary path lacks the probes of a normal turn. [code] `guests/conversation/src/turn/run-summary.ts:41-47`       |
| A second process opens the same store                          | Nothing stops it. A colliding task ID overwrites without an error. [guess]                                                                                                                                                                                                                                                                                                 | The writer epoch refuses the older process's writes.                                                                                                     |
| The storage throws                                             | The Session fails, nothing retries, and the host reopens. A refused read and a cancelled read fail only their call. [docs] `docs/spec.md:6888-6894,6915-6920`                                                                                                                                                                                                              | A step error, or an exit of the server when the error is outside a step function.                                                                        |
| Power loss                                                     | The newest commit can be lost under `synchronous = NORMAL`. [code] `packages/chord/src/sqlite/node.ts:220-221`                                                                                                                                                                                                                                                             | Every commit syncs in full, under WAL and `synchronous = full`. [checked] `libs/db/src/sqlite/sqlite-worker.ts:69-72,83-85`. Nobody tested a power loss. |

The 2 designs exist for 4 of these rows: "tool running, intent stored", "tool finished, result
commit not stored", "the result of one of several parallel tools committed" and "all results stored,
next model call not started". The library keeps a tool call whose result committed, and applies its
replay rule to each other call whose intent is stored. A call with no stored intent starts from its
validation. nixie runs the step again, and the model may call each tool again.

## 4. How much of the library's reliability is rules, and how much is handled cases

### Handled cases counted, as one reader sorted them

One reader read every changelog entry, the message of all 294 commits that touched the library up to
`v1.8.0`, and all 1,631 test titles. The reader sorted each handled case as a rule, which covers a
class of cases, or a case, which handles one situation. That sorting is the reader's judgment.

| Set                                               | Total | Rule | Case | Unclear |
| ------------------------------------------------- | ----- | ---- | ---- | ------- |
| Fixes: a case the library met and then handled    | 127   | 14   | 111  | 2       |
| Edge cases that a test title names and no fix did | 312   | 112  | 197  | 3       |
| Fixes to the test suite itself, counted apart     | 13    | 1    | 12   | 0       |

Find each of the 127 fixes in the [fixes catalogue](fixes.md), with its source, its release, its
area, its tag and how the rows were found. This study recomputed each count of fixes in this section
from that table with a script. The 312 edge cases and the 13 test-suite fixes are one reader's
count, and no committed file lists them.

Read the row of edge cases with 3 cautions:

- The 312 are a judged selection of the 1,631 titles: those that name a crash point, a race, an odd
  input or an odd timing.
- The 197 is an upper bound. A row is a case there only because the reader found no written rule
  that covers it.
- 116 of the 312 share a commit with a fix, so some are another face of that fix.

The 112 edge cases tagged as rules fall under 10 written rules:

| Written rule                                                                    | Edge cases of the 112 |
| ------------------------------------------------------------------------------- | --------------------- |
| A storage error fails the Session, and a host callback that throws is contained | 33                    |
| A job waits only for an unpublished commit whose keys it touches                | 21                    |
| A task resumes from its last committed state                                    | 16                    |
| Code mode replays from its journal and ends when the replay differs             | 13                    |
| The JSONL store keeps only records that a marker confirmed                      | 13                    |
| A task interrupted `restartLimit` times ends where a person can see it          | 6                     |
| The compaction that cuts furthest wins                                          | 5                     |
| A gate is asked again on every wake                                             | 2                     |
| Only a changed state counts as progress                                         | 2                     |
| A wait that closes a cycle is refused                                           | 1                     |

The 127 fixes by area:

| Area                         | Fixes of the 127 |
| ---------------------------- | ---------------- |
| Other                        | 38               |
| Storage and commit           | 21               |
| Tool call and replay         | 14               |
| Streaming and partial output | 10               |
| Parking, sleep and wait      | 8                |
| Crash loops                  | 8                |
| Provider quirks              | 6                |
| Concurrency and ordering     | 5                |
| Submissions and inbox        | 4                |
| Model call and retry         | 4                |
| Steering and abort           | 3                |
| Restart and resume           | 3                |
| Compaction and overflow      | 3                |

The 38 "other" fixes are 11 of cost or memory that grew with input size, 12 of an operating system,
a runtime or file watching, 5 of image worker threads, 5 of host callbacks that threw, 3 of tool
search and 2 regressions.

The count of fixes in a release did not fall over time. By the date of each release commit, version
1.4.0 of 2026-10-22 holds 23, version 1.5.0 of 2026-11-02 holds 30, and version 1.8.0 of 2026-12-03
holds 16. The library's first release with its own changelog is dated 2026-10-01.

### The 127 fixes sorted for one deployment, by this study's judgment

This study sorted the 127 fixes by their row number in the [fixes catalogue](fixes.md), whose last
column holds the sort. The sort is this study's judgment for one deployment, and it rests on these
assumptions:

- nixie runs on Linux only, and never on a Cloudflare runtime.
- The library's store is SQLite on the host, through the Node driver.
- The guest runs in a sandbox.
- nixie uses its own tools, and none of the library's file tools, file watching, code mode, tool
  search or image processor.

A fix moves when an assumption changes. With the library's image processor in use, for example, the
6 image fixes would apply.

Under those assumptions, 45 fixes would not apply:

| Why the fix would not apply                                                                      | Rows                                                                          | Fixes of the 45 |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | --------------- |
| Windows or macOS                                                                                 | 10, 13, 14, 48, 109, 122                                                      | 6               |
| Cloudflare Workers or Durable Objects                                                            | 43, 46, 62, 127                                                               | 4               |
| A store nixie would not use: in memory, JSONL or the chord store                                 | 1, 99, 102, 116, 123, 125                                                     | 6               |
| A built-in tool or helper nixie would not use: file tools, file watching, code mode, tool search | 12, 15, 16, 17, 18, 19, 20, 39, 40, 59, 80, 81, 82, 83, 97, 98, 101, 110, 121 | 19              |
| Image processing and its worker threads                                                          | 111, 112, 113, 114, 115, 126                                                  | 6               |
| An example, the package's exports, a doc or a reverted change                                    | 6, 8, 45, 47                                                                  | 4               |

The other 82 fixes would or could apply. This study splits them in 2:

- 50 are faults of the library's own machinery: its scheduler, its group commit, its documents, its
  observers and its memory use. A host meets them only by running the library. Design (a) gets their
  fixes with the library, and design (b) never has that machinery.
- 32 are cases to consider under either design: this study judged that a harness of this kind can
  meet each one, whoever writes it. Design (a) gets the library's handling of them. Under design
  (b), nixie would check each one against its own design. Their rows are 2, 9, 11, 21, 23, 28, 29,
  37, 38, 41, 49, 50, 51, 52, 57, 64, 65, 66, 72, 73, 76, 77, 78, 79, 84, 85, 86, 92, 105, 106, 107
  and 124.

Not each of the 32 would arise under design (b). Row 84, for example, depends on a record that an
earlier build of the library wrote.

The 32 include these, each with its row:

- A host that died during a model request sent the request again on every open, forever (76).
- A summary request that included thinking was larger than the context it summarised (29).
- A failed compaction let the request go anyway, and at 996,000 of 1,000,000 tokens every answer
  came back empty with no error (28).
- The order of the system message decided whether Anthropic kept its prompt cache across a tool
  change (23).
- After a compaction that kept an assistant message, requests to 2 providers went out with no
  initial prompt and no tool set (41).
- One full-size phone photo made the provider refuse that request and every later request in the
  conversation (106).
- A streamed tool call whose arguments gained a `__proto__` member wrote into `Object.prototype`
  (73).
- A retry delay that waited inside a running phase kept a process from stopping (64).
- A provider WebSocket kept the process alive after the harness closed (105).

### The plain answer

By count, the library's reliability is mostly handled cases: 111 of 127 fixes, and at most 197 of
312 tested edge cases.

By what a design can copy, it is rules. The behaviour that this study compares in
[section 2](#2-the-library-mechanism-by-mechanism-beside-nixie) rests on 14 rules, and nixie could
adopt each one without the library. The 14 are this study's own list, drawn from section 2. They are
a different set from the 14 fixes that the reader tagged as rules.

1. Commit an intent, do the effect, commit the outcome. An intent found at restart means the effect
   may have happened.
2. At start, treat every record that says `running` as interrupted, and count it. Never count a
   clean stop.
3. Reset the count only on a changed state or an abort, and at the limit end the work where a person
   can see it.
4. Once a request is pinned, charge a restart below the restart limit as a failed attempt under the
   retry policy. Never send the same attempt again, and end the work when no retry is left or the
   restart limit is reached.
5. Store a retry delay as a sleep that holds no process.
6. Run a tool interrupted after its intent again only when its stored intent and its current
   declaration both say it is safe. Otherwise tell the model the tool may have partly run. Start a
   tool interrupted before its intent from its validation.
7. Build each model input from committed records only, and never from a stored message array.
8. Keep failed attempts out of every later request.
9. Put tool results after their call, in the order of the calls.
10. Lead with the system message when it is the baseline or only user messages precede it, and
    append a change of prompt or tools instead of rewriting the start. After a new head marker with
    no later system entry, write one complete baseline in place of the earlier system entries.
11. Pin a request's settings before sending it.
12. Bound the loss of partial output with a throttle and a deadline for storing it, and write each
    outcome at once.
13. Never retry an overflow. With compaction on and history to cut, compact once, and send again
    only when the compaction stored a summary. Otherwise fail, and fail on a second overflow.
14. End a phase that makes no durable progress.

A rule does not bring its cases with it. Rule 4 exists because a host that died during a model
request sent the request again on every open (row 76). Rule 10 exists because of 2 fixes: a cache
that missed with no wrong answer (row 23), and requests that went out with no initial prompt and no
tool set (row 41). The library's authors met each of the
[32 cases](#the-127-fixes-sorted-for-one-deployment-by-this-studys-judgment) while they built,
reviewed or ran the library, and a new harness has to check each one for itself.

Under the same assumptions, 45 of the 127 fixes would not apply to nixie. They come with the
library's wider reach: 3 operating systems, 5 stores, 4 runtimes and its own coding tools.

## 5. nixie's core machinery by the reason each part exists

The durability reader sorted each mechanism by its reason. A reason marked [guess] is the reader's
inference. The last 2 columns are this study's reading of each design, and each is a guess until a
spike or a design checks it.

| Mechanism                                                                                                   | Reason it exists                                 | Under design (a)                                                                                                                                                                                                 | Under design (b)                                                                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Task lease, renewal, `requireLease`                                                                         | A turn runs long, and a dead runner must free it | Stays, and does not cover the library's file: a guest that outlives its lease can still write that file. Design (a) has to exclude a stale writer at the store, or prove the old guest stopped, before `open()`. | Stays                                                                                                                                                                                                                      |
| Writer lock and writer epoch                                                                                | One writer for each database                     | Stays for `nixie.db`. The library's file has none, so it needs the exclusion of the lease row.                                                                                                                   | Stays                                                                                                                                                                                                                      |
| Step key, unique on commit                                                                                  | A rerun reuses the key so its effects dedupe     | Stays. The entry ID is a second key for the copy to the log.                                                                                                                                                     | Stays, with a step that is one model call and its tool calls                                                                                                                                                               |
| One-transaction step commit                                                                                 | A turn commits whole or not at all               | Stays. The library's commits are in another file, so the 2 cannot commit together.                                                                                                                               | Changes. A commit at the end of a step cannot keep a finished sibling when the process dies mid-round, so the assistant's call list, each tool's intent and each tool's outcome need commits of their own inside the step. |
| Sweep stage 1 and 2: free leases, mark interrupted steps                                                    | Writer, turn                                     | Stays. The library's own open then counts its `running` records.                                                                                                                                                 | Stays, and gains a job: the host recovers an open tool round and settles every call before the loop continues                                                                                                              |
| Sweep stage 3: unknown outcomes                                                                             | Actions                                          | Stays                                                                                                                                                                                                            | Stays                                                                                                                                                                                                                      |
| Sweep stage 4, timers projection, timer pool                                                                | Step timers, which only a test task sets         | No change                                                                                                                                                                                                        | No change                                                                                                                                                                                                                  |
| Sweep stage 5: stale sandboxes and secrets                                                                  | Sandbox lifecycle                                | Stays                                                                                                                                                                                                            | Stays                                                                                                                                                                                                                      |
| Session boundary on each step commit                                                                        | The session is a second record                   | Goes. The library's `cutoff` and entries take its place.                                                                                                                                                         | Goes                                                                                                                                                                                                                       |
| Fork on each turn, stale-session removal                                                                    | Session                                          | Goes                                                                                                                                                                                                             | Goes                                                                                                                                                                                                                       |
| Lost-session detection, the rerun-once rule, the `compact_boundary` probe                                   | The session can disagree with the log            | Goes in this form. A check that the library's file and the log agree takes its place.                                                                                                                            | Goes                                                                                                                                                                                                                       |
| Session copy to a replacement sandbox                                                                       | Session, sandbox                                 | Goes. The library's file is on the host.                                                                                                                                                                         | Goes                                                                                                                                                                                                                       |
| Purge frame, `model.session_invalidated`, session cleanup                                                   | Erasure of the second record                     | Changes. Erasure has to reach the library's file, whose entries the library never deletes.                                                                                                                       | Goes. The log's erasable fields are the only copy.                                                                                                                                                                         |
| `turn_dropped` voids                                                                                        | The SDK resumes at its last result               | Goes                                                                                                                                                                                                             | Goes                                                                                                                                                                                                                       |
| Live replies before commit, `attempt_lost` voids                                                            | Turn, session                                    | Changes. The library turns an interrupted partial into an `aborted` entry.                                                                                                                                       | Stays or shrinks: a step is shorter, so less is lost                                                                                                                                                                       |
| `task-state` message on a rerun                                                                             | Turn, session, actions, policy                   | Shrinks for an interrupted turn, because the turn resumes                                                                                                                                                        | Shrinks, for the same reason                                                                                                                                                                                               |
| The history builder, `readSessionOpening`                                                                   | A harness with no session                        | Goes for the harness. The library derives the input.                                                                                                                                                             | Is replaced by a builder that gives equal bytes for equal input, keeps the earlier bytes as a prefix, reads tool calls and results, and keeps each block ID unguessable                                                    |
| The capability table of 14, and the host code that branches on it                                           | 2 harnesses that differ                          | Collapses to one harness                                                                                                                                                                                         | Collapses to one harness                                                                                                                                                                                                   |
| The request rewriter, the copied context-window logic, the SDK contract suite, the merge rule for SDK bumps | The Agent SDK's own behaviour                    | Goes                                                                                                                                                                                                             | Goes                                                                                                                                                                                                                       |
| Step errors, retry delay, fail after 3                                                                      | Any runner's thrown error                        | Stays. The library's retry policy and restart limit sit inside a step and need a mapping to a step error.                                                                                                        | Stays                                                                                                                                                                                                                      |
| Own compaction, decision 0015                                                                               | Session, erasure                                 | Open: the library compacts for itself, and nixie's decision says nixie does. Which side compacts is a [question for the pi-durable spike](https://linear.app/zgeoff/issue/GEO-2967).                             | Stays, on the log                                                                                                                                                                                                          |
| Action queue, attempts, unknown outcome, reconcile, idempotency key                                         | Actions toward outside systems                   | Stays. The library's `replay` flag covers less.                                                                                                                                                                  | Stays                                                                                                                                                                                                                      |
| Policy at each tool call, holds, tap holds                                                                  | Policy                                           | Stays. A safe rerun skips the library's `beforeTool` hooks, so a hook there would not see the rerun.                                                                                                             | Stays                                                                                                                                                                                                                      |
| Inbox, wake rules, triggers, reminders, proposal and message waits                                          | What starts a step, and what a task waits on     | Stays. The library's inbox and parks would sit inside a step, beside them.                                                                                                                                       | Stays                                                                                                                                                                                                                      |
| Fault points, crash tests, the oracle                                                                       | Every mechanism in this table                    | Stays, and needs points inside the library's commits                                                                                                                                                             | Stays, and needs points at each commit inside a step                                                                                                                                                                       |

A reader counted 25 places in nixie that the code or the docs call awkward, a workaround or one
harness's behaviour. Either design removes both of today's harnesses, and with them each of the 25
that exists for one harness's behaviour. This study did not count how many of the 25 that is.

### What each design gains and costs

Design (a) gains:

- An interrupted turn resumes without rerunning a tool call whose result committed, by the library's
  own mechanism.
- A crash-loop limit, a leading prompt prefix that stays the same while the rendered context does,
  stored retry delays and parked tool calls, each with tests.
- The library's handling of the 82 fixes that this study judged would or could apply under its
  stated assumptions, and whatever later releases fix.

Design (a) costs:

- A second record of the conversation, in a second file. nixie has one today, the SDK session, and
  the session rows of the [machinery table](#5-nixies-core-machinery-by-the-reason-each-part-exists)
  exist because that record can disagree with the log.
- A file on which nothing refuses a stale writer. nixie's lease does not stop a guest that outlives
  it, so design (a) has to add the exclusion at the store, or prove the old guest stopped.
- No atomic commit across the 2 files. The [earlier spike](../pi-durable-guest/README.md) put the
  library's tables inside `nixie.db` and shared one transaction. With a separate file that result
  does not carry over, and the copy to the log has to be idempotent by entry ID.
- Erasure, backup and restore for a file whose entries are never deleted.
- A dependency with a high rate of fixes: 121 of its 127 fixes landed in the 9 weeks from its 1.0.0
  release to its 1.8.0 release. A reader also found 3 places where its docs disagree with its code.
- Rules that differ from nixie's: every task that was running at a crash is charged, and an unsafe
  tool that finished is reported as interrupted.

Design (b) gains:

- One transcript. Everything that exists because a second record can disagree with the log goes, and
  nothing takes its place.
- Erasure, backup, the writer epoch and atomic commit stay as they are.
- A step that is one model call and its tool calls. With the
  [commits inside a step](#commit-boundaries-inside-a-step), an interrupted turn loses one model
  call at most.

Design (b) costs:

- nixie writes and owns what [section 6](#6-what-design-b-needs-that-nixie-does-not-have) lists: the
  records, the builder, the key for a repeated tool call, the recovery of an open tool round, the
  commits inside a step for each model call, and a crash-loop limit.
- nixie checks each of the
  [32 cases](#the-127-fixes-sorted-for-one-deployment-by-this-studys-judgment) for itself.
- The library's authors did not build their durable harness on the loop package. The library has its
  own loop over the provider package. [checked]

## 6. What design (b) needs that nixie does not have

### Records for what the model wrote and read

The log cannot rebuild a model input today. It leaves out: [code]

- the system prompt text, because only hashes are stored;
- the tool list;
- the assistant's `tool_use` blocks as the model wrote them. The `assistant` frame carries
  `toolUses: [{id, name}]`, and the host never stores it. Its one reader is the worker, at
  `modules/sessions/src/worker/run-worker.ts:428`. [checked]
- the order of text and tool calls inside one assistant message;
- reasoning signatures. The guest drops them from what it sends the host, at
  `guests/conversation/src/turn/run-turn.ts:454-458`, so the event log cannot rebuild them. Whether
  the SDK's own saved session can replay them was not read.
- the exact text of a tool result as the model read it: the wrapper with its random ID, and the
  notices added at `modules/tools/src/run-tool-call.ts:327-340`;
- image bytes in a tool result;
- the tool's arguments as the model sent them. `tool_called.input` can differ, because `recordInput`
  may change what is recorded.

The only exact copy of a request is the turn-input log. It is off until the deployment configures
it. It removes a request after 7 days by default, or sooner at its byte cap. It never captures the
Codex harness. [docs] `docs/architecture/policy/turn-input-log.md:21-43`

Design (b) needs each assistant message stored as the model wrote it, with its blocks in order and
its signatures, and each tool result stored as the model read it or rendered the same way every
time.

### A builder with 2 properties

Design (b) needs a builder with 2 properties, and today's builder has neither:

- **Equal input gives equal bytes.** Today the block IDs are random, and the timestamps come from
  the clock. The random IDs are [checked], and the timestamps are [code].
- **A longer transcript keeps the earlier bytes as its prefix.** Today the start line changes, the
  window slides, and the whole history sits in the first user message. [code]

The first property must not cost the reason for the random ID: text written before a block must stay
unable to guess the block's ID and close the block early. [checked]
`libs/wire/src/backup/mint-block-id.ts:1-5`. How an ID stays unguessable and still renders the same
on every build is an open question of the
[thin-loop spike](https://linear.app/zgeoff/issue/GEO-2968).

See [section 2.8](#28-building-the-model-input-and-the-prompt-cache) for what the library's
derivation does. A wrong order cost the library 2 fixes. In row 23 the cache missed, and no answer
was wrong. In row 41 requests went out with no initial prompt and no tool set, which changed what
the model received.

### Identifying a repeated tool call

Design (b) needs a stored key for each of the model's tool calls, with an intent and an outcome, so
that a resumed step returns the stored result. The key is scoped to one stored assistant message and
one call in it.

Today's tool-use ID does not serve as it is. It is optional, and on a rerun the model writes the
call again. [code] `modules/tools/src/create-run-server.ts:128-136`. Once the assistant message is
stored, each call in it keeps its ID across a resume.

2 parallel calls must never share a key. The Codex app-server reports one `itemId` for the 2 calls
of a round and one `callId` for each call, and nixie's Codex descriptor reads `callId`. [code]
`modules/models/src/codex/codex-harness-definition.ts:39`; [docs]
`research/codex-app-server/results.md:188-190`

nixie also needs a rule for a tool interrupted after its intent. nixie has that rule for actions
only: the unknown outcome. The library's rule is the `replay` flag.

### Recovering an open tool round

The loop package runs only the tool calls of the assistant message it has just streamed, and never a
call from the stored list. Both of its entry points for continuing refuse a list that ends in an
assistant message. [checked] `packages/agent/src/agent-loop.ts:86-92,144-150,268-279`

A list that ends with the result of 1 call of 3 passes that check. The 2 other calls never run. An
adapter that converts messages with `transformMessages` fills each with an error result in its
request, and the `pi-messages` adapter sends the list to its backend with both results missing.
[code] `packages/ai/src/api/transform-messages.ts:188-207`,
`packages/ai/src/api/pi-messages.ts:2-9`; the combination is a [guess], because no test covers it.

So the host has to recover an open round before the loop continues. It finds each call of the stored
assistant message that has no stored outcome, runs the call or settles it by the rule for an
interrupted tool, and commits every outcome. Which side does that work is an open question of the
[thin-loop spike](https://linear.app/zgeoff/issue/GEO-2968).

### Commit boundaries inside a step

Today a step commits once, at its end, and the `tool_called` and `tool_result` records are written
apart from it, mid-turn. [code] `modules/tasks/src/step/write-step-commit.ts:41-213`,
`modules/tools/src/run-tool-call.ts:265-288,392`

A step for each model call does not change that by itself: a commit at the end of the step cannot
keep a finished sibling when the process dies mid-round. Design (b) needs 4 things durable in this
order:

1. The assistant message with its call list, before any tool runs.
2. Each tool's intent, before that tool runs.
3. Each tool's outcome when it settles, apart from its siblings.
4. The step commit, which moves the read cursor and the step key.

The library commits at the first 3 points. [code] `src/harness/generation.ts:1178-1205`,
`src/harness/tool.ts:360-382,1178-1225`. Where each lands in the log is an open question of the
[thin-loop spike](https://linear.app/zgeoff/issue/GEO-2968).

A step commit for each model call also means more write transactions for each turn. Nobody measured
how many, or what they cost.

### A crash-loop limit

Both designs need it, and design (a) gets one only for work inside the library. See
[section 8](#8-findings-that-stand-whichever-design-wins).

### The 32 cases to consider

Check each of the [32 cases](#the-127-fixes-sorted-for-one-deployment-by-this-studys-judgment)
against the design.

### What the loop package gives design (b)

- The loop: model call, tool round, steering poll, follow-ups and abort, in 952 lines. [code]
  `packages/agent/src/agent-loop.ts`
- An awaited write. Under `runAgentLoop()` or `Agent.subscribe()`, the loop waits for the caller's
  handler of each `message_end` before it goes on, so a host can commit a message first. [code]
  `packages/agent/src/agent-loop.ts:111-160`; [test] `packages/agent/test/agent.test.ts:400-433`
- A hook before every request, `prepareRequest`, which the package's README offers as the place to
  "install canonical persisted context". [docs] `packages/agent/README.md:126-131`
- A start from a stored list that is not empty and does not end in an assistant message. [checked]
  `packages/agent/src/agent-loop.ts:86-92`
- Message types that are plain JSON, with provider signatures as strings. [code]
  `packages/ai/src/types.ts:438-685`
- The provider package under it: adapters, the overflow check, the retry helpers, cache markers and
  OAuth refresh.

### What the loop package does not give

- Storage. The loop keeps everything in memory for one call of it.
- Retries. An error from the model ends the loop. [code] `packages/agent/src/agent-loop.ts:254-265`
- Overflow handling. An overflow is an error like any other.
- Replay. `AgentTool.replay` exists as a field, and nothing in the package reads it. [code]
  `packages/agent/src/types.ts:501-502`
- A way to supply a stored result for a call in a live round. `beforeToolCall` can only block, and
  `afterToolCall` runs only after `execute`. The tool's own `execute` has to look the result up.
  [code] `packages/agent/src/agent-loop.ts:754-764`
- A way to finish an open round. See
  [recovering an open tool round](#recovering-an-open-tool-round).

### Where the loop package would work against design (b)

- These adapters of the provider package convert messages with `transformMessages`, which fills a
  missing tool result: Anthropic, OpenAI Responses, Azure OpenAI Responses, Codex, OpenAI
  Completions, Google Generative AI, Google Vertex, Mistral and Bedrock. This study did not check
  the package's other adapters. When a list holds a tool call with no result, the conversion inserts
  an error result with the text "No result provided", only in the request, and tells nobody. A
  resumed step that left an interrupted call unanswered would tell the model that, and the log would
  not show it. The `pi-messages` adapter passes the context to its backend unchanged. [code]
  `packages/ai/src/api/transform-messages.ts:188-207`, `packages/ai/src/api/pi-messages.ts:2-9`,
  `packages/ai/src/api/openai-responses-shared.ts:253`,
  `packages/ai/src/api/azure-openai-responses.ts:181`
- The same conversion drops every assistant message whose stop reason is `error` or `aborted`, with
  its tool calls. [code] `packages/ai/src/api/transform-messages.ts:216-224`
- In a parallel round, the finished result message of a call does not exist until every call of the
  round has finished. A host that wants to keep a finished call of an interrupted round has to
  record it from `tool_execution_end`, which carries the result and no message. [code]
  `packages/agent/src/agent-loop.ts:646-654,933-947`
- The loop declares a tool change by itself whenever the tools in the stored list differ from the
  current tools. It amends a pending system message, or with none pending it inserts a system
  message of its own. [code] `packages/agent/src/agent-loop.ts:342-372`
- The `Agent` class forwards no `apiKey` and no `cacheRetention`. The low-level loop does. [code]
  `packages/agent/src/agent.ts:476-515`
- `agentLoop()` never waits for the caller, and a throw inside it leaves its stream open for ever.
  Only `runAgentLoop()` fits. [code] `packages/agent/src/agent-loop.ts:56-67`
- After an aborted tool round, the loop polls steering once more, so an aborted loop can consume a
  queued message. [guess]
- A step in a new process starts with an empty thread map in the Anthropic adapter. See
  [2.9](#29-state-the-provider-package-keeps-in-process-memory).

## 7. The 3 general engines

One reader read the docs of Restate in depth, and of Temporal and DBOS in brief. The fetch tool
returned an extract of each page, so a page that seems to leave a thing out may state it in a part
the extract dropped. Follow the links on each claim to the pages a reader read it on.

### Where the 3 agree

- Each resumes by replaying recorded results through the developer's code, and none restores memory.
  Each therefore needs deterministic orchestration code, and reports an error when a replay differs.
  Read on Restate's [durable steps](https://docs.restate.dev/develop/ts/durable-steps.md) and
  [error codes](https://docs.restate.dev/references/errors.md), Temporal's
  [Workflow Definition](https://docs.temporal.io/workflow-definition) and DBOS's
  [workflow tutorial](https://docs.dbos.dev/python/tutorials/workflow-tutorial.md).
- Each runs a step with a side effect at least once. Each says that a crash between the effect and
  its record repeats the effect, and each leaves idempotency at the outside system to the developer,
  with a stable ID to build the key from. Read on Restate's
  [human approval](https://docs.restate.dev/harness/human-approval.md), Temporal's
  [Activity Definition](https://docs.temporal.io/activity-definition) and DBOS's
  [workflow recovery](https://docs.dbos.dev/production/workflow-recovery.md).
- A stale worker can go on running, and causing effects, after the engine has moved the work, and no
  engine stops that code. Restate rejects the events of a superseded attempt, on its
  [architecture page](https://docs.restate.dev/references/architecture.md). Temporal says an
  Activity may execute more than once and is observed as completed once, on its
  [Activity Definition](https://docs.temporal.io/activity-definition) page. DBOS records each
  workflow's outcome once while its steps may execute more than once, on
  [workflow recovery](https://docs.dbos.dev/production/workflow-recovery.md).
- Each keeps timers and waits for a message in its store, and frees the worker while it waits. Read
  on Restate's [durable timers](https://docs.restate.dev/develop/ts/durable-timers.md), Temporal's
  [timers](https://docs.temporal.io/workflow-execution/timers-delays) and DBOS's
  [workflow communication](https://docs.dbos.dev/python/tutorials/workflow-communication.md).
- Each uses exponential backoff, and has a way to mark an error as never retried. Read on Restate's
  [error handling guide](https://docs.restate.dev/guides/error-handling.md), Temporal's
  [retry policies](https://docs.temporal.io/encyclopedia/retry-policies) and DBOS's
  [step tutorial](https://docs.dbos.dev/python/tutorials/step-tutorial.md).
- Each needs the old code kept, or a branch in the code, for work in flight across an upgrade. Read
  on Restate's [versioning](https://docs.restate.dev/services/versioning.md), Temporal's
  [Worker Versioning](https://docs.temporal.io/worker-versioning) and
  [patching](https://docs.temporal.io/patching), and DBOS's
  [upgrading workflows](https://docs.dbos.dev/python/tutorials/upgrading-workflows.md).
- Each has a way to delete the records of finished work. Read on Restate's
  [managing invocations](https://docs.restate.dev/services/invocation/managing-invocations.md),
  Temporal's [Namespaces](https://docs.temporal.io/namespaces) and DBOS's
  [retention](https://docs.dbos.dev/conductor/retention.md). The pages read did not describe
  redacting a record inside work that is still running. That does not show the engines lack it.
- Each advises one durable step for each model call and one for each tool call, and a durable wait
  for an approval. Read on Restate's
  [durable agents](https://docs.restate.dev/ai/patterns/durable-agents.md), Temporal's
  [AI page](https://docs.temporal.io/ai.md), and DBOS's
  [AI quickstart](https://docs.dbos.dev/ai/ai-quickstart.md) and
  [human in the loop](https://docs.dbos.dev/ai/hitl.md).
- Each treats streamed tokens apart from the step record, and in each a retried model call can send
  text twice. Read on Restate's
  [progress and streaming](https://docs.restate.dev/harness/progress-and-streaming.md), Temporal's
  [Workflow Streams](https://docs.temporal.io/develop/python/workflows/workflow-streams) and DBOS's
  [streaming](https://docs.dbos.dev/ai/streaming.md).

They differ on work that always fails:

- DBOS stops a workflow after 100 recovery attempts, on its
  [decorators reference](https://docs.dbos.dev/python/reference/decorators.md).
- Restate pauses an invocation at its attempt limit. Its
  [error handling guide](https://docs.restate.dev/guides/error-handling.md) says the default is
  unlimited, and its [configuration page](https://docs.restate.dev/services/configuration.md) gives
  a default of 70.
- Temporal retries a failing Workflow Task until a timeout that is unlimited by default, on
  [retry policies](https://docs.temporal.io/encyclopedia/retry-policies).

### Which of nixie's separate mechanisms are one idea in those engines

Each row is this study's mapping, and each is a guess.

| The engines' one idea                                | nixie's separate mechanisms                                                                                                                                                        |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A journal of step results                            | The step commit, `tool_called` and `tool_result`, live replies and their voids, the action attempt records                                                                         |
| A durable sleep                                      | The step's `claimable_at`, an action's `next_attempt_at` and `reconcile_at`, step timers, snoozes                                                                                  |
| A durable wait for a message                         | Message waits, proposal waits, action outcomes in the inbox, tap holds, policy holds, limit holds, `task.wake`                                                                     |
| One owner, by an epoch on the partition or the shard | The writer epoch, the lease generation, the step run ID check on the action queue                                                                                                  |
| An effect at least once, with a key from a stable ID | `buildAttemptKey`. nixie goes further than each engine: an unknown outcome, a reconcile check and a question to the user, by decision 0019.                                        |
| A retry policy with a terminal error                 | Step errors with a limit of 3, action retries, the model-call failures each harness maps                                                                                           |
| A limit on work that always fails                    | nixie has one for actions and none for a step that kills its process                                                                                                               |
| Old code pinned for work in flight                   | nixie needs none, because a step runs again whole from the log. The library migrates a stored task record when its definition has a newer version. [docs] `docs/spec.md:2579-2586` |

This study found no match, in the engine pages it read or in the library, for 2 things in nixie:
erasing a field of a record that work in flight may still read, and a decision that forbids a blind
retry of an effect that may have happened.

The library sits closer to these engines than nixie does in one way. Its task with a checkpoint, a
sleep, a wait and a signal is one primitive, and its model call, tool call and compaction are 3 uses
of it.

It differs from all 3 in how a task recovers: the library replays no journal through a task's code.
A phase runs again from its stored checkpoint, so a task has no determinism rule. The library does
replay in narrower places. A replay-safe tool that runs again reuses the committed result of a
nested call when it makes the call again with the same key, which it passes itself or gets by
calling in the same order. [docs] `docs/spec.md:4120-4126`. Code mode replays from its journal, by
one of the 10 written rules in
[section 4](#4-how-much-of-the-librarys-reliability-is-rules-and-how-much-is-handled-cases).

## 8. Findings that stand whichever design wins

None of these depends on the choice between the designs.

1. nixie has no limit on a step that kills its process. An interrupted step adds neither an error
   nor a retry delay, and its task meets the base conditions of a claim again. The pieces are read
   in code, and nobody reproduced the loop. [checked]
   `modules/tasks/src/task/projection/tasks-projection.ts:188-197`
2. A rerun of a step runs each direct tool again when the model calls it again. [checked]
   `modules/tools/src/run-tool-call.ts:78`. The readers found no doc that says so.
3. The log cannot rebuild a model input. [checked] The only exact copy of a request is optional, is
   kept 7 days by default or less at its byte cap, and is never made for the Codex harness. [docs]
   `docs/architecture/policy/turn-input-log.md:21-43`
4. The guest drops reasoning signatures from what it sends the host, so the event log cannot send a
   stored turn back to its model with its reasoning. [code]
   `guests/conversation/src/turn/run-turn.ts:454-458`
5. A conversation turn or a task turn has no record of one model call's usage, and a turn
   interrupted by a crash writes no usage at all. The second half is a guess.
6. A started task's turn limit counts `model.turn_ended` records, so a turn interrupted before that
   record would not count. Its dollar limit reads sandbox meter reads and worker dollars for a task
   run that has a meter or a saved meter read, and for any other task run it prices records that
   include failed-turn spend, summaries and worker charges. From either source it would miss the
   charges not yet written at a crash. Both crash outcomes are a [guess].
7. An error outside a step function stops its pool and exits the server. One that repeats for one
   task would exit the server at each start. [guess]
8. Step timers have machinery and no producer outside a test: the timers projection, the timer pool
   and sweep stage 4. [code] `apps/server/src/test-utils/run-test-task-step.ts:27`
9. 2 record kinds are read and never written outside tests: `model.compacted` and
   `model.session_rebuilt`. [code] `modules/sessions/src/session/read-session-deliveries.ts:166,193`
10. The `silent` reason of `model.reply_voided` has no writer outside tests, and
    `docs/architecture/core/conversation-turns.md:463` still lists it. [code]
11. `startSessionRunner` is exported, and a reader found no caller outside its own entry and its
    test. [guess] `modules/sessions/src/session/start-session-runner.ts:58`
12. The lease epoch column is read in one place, sweep stage 1. [code]
    `modules/tasks/src/lease/run-restart-sweep.ts:56`
13. The compaction summary path in the guest lacks the stale-session cleanup and the compaction
    probe of a normal turn, and a lost session there becomes a failed compaction. No doc describes
    it. [code] `guests/conversation/src/turn/run-summary.ts:41-47,116-126`
14. The Codex harness declares 6 capabilities, and the
    [Codex app-server spike](../codex-app-server/README.md) found it could support 6 more. [code]
    `libs/wire/src/host/harness-ids.ts:38`
15. `credential.refresh.token_saved` is armed by a test and missing from
    `apps/server/src/test-utils/test-build-ids.ts`. [code]

Docs that disagree with the code, with the code taken as true:

1. `docs/architecture/core/model-profiles.md:223-224` says the same log gives the same opening.
   Block IDs are random in production. [checked]
2. `docs/architecture/core/leases-and-restart-sweep.md:84-91` names only the sandbox cleanup in
   stage 5. Stage 5 also removes secrets that no holder needs. [code]
   `apps/server/src/part/run-restart-sweep-steps.ts:23-29`
3. `docs/architecture/core/started-tasks.md:268-271` says `reviveHeldTasks` revives a waiting task
   with unread input. It also revives one with no session boundary. [code]
   `modules/tasks/src/task/revive-held-tasks.ts:18-23`
4. `docs/architecture/core/tasks.md:94-96` says the `task-state` message covers proposals "since the
   interrupted attempt began". It covers them since the step's first start. [code]
   `modules/sessions/src/session/read-interrupted-start.ts:13-24`
5. `docs/architecture/core/tasks.md:170` lists a timer as a thing a task waits on. No runner outside
   a test sets one. [code]
6. `docs/architecture/core/conversation-turns.md:180-181` says a resumed session keeps its system
   prompt, and lines 68-69 of the same doc say each resumed turn runs on the newly rendered prompt.
   The code agrees with lines 68-69. [code] `guests/conversation/src/turn/build-query-options.ts:65`

## 9. What the 2 follow-up spikes now have to measure

2 spikes use the same kill scenarios. The
[pi-durable spike](https://linear.app/zgeoff/issue/GEO-2967) builds design (a), with the library's
own file and the guest in a sandbox. The [thin-loop spike](https://linear.app/zgeoff/issue/GEO-2968)
builds design (b). Find each design's open questions in its issue, through the link on each one
here.

### Both spikes, on the same scenarios

Kill the guest, and then the host, at each of these points:

1. before the model call is sent;
2. mid-stream, before any partial is stored;
3. mid-stream, after a partial is stored;
4. after the stream ends, before the answer is committed;
5. after the assistant's call list is stored, before any tool's intent is stored;
6. after a tool's intent is stored, while the tool runs;
7. after a tool finishes, before its result is stored;
8. after the result of 1 of 3 parallel tools is stored;
9. after every result is stored, before the next model call;
10. during a retry delay;
11. at the same point 6 times in a row.

At each point, measure:

- how many times each tool ran;
- how many model requests were sent a second time, and apart from that count, the tokens and the
  cost of the repeats;
- the effective prompt of each request, which is the system prompt, the tools and the messages as
  the provider receives them, and whether it starts with the effective prompt of the request before
  it;
- whether each request is a full request or a continuation request. The Anthropic adapter's
  continuation sends only the new messages and omits `system` and `tools`, so a comparison of
  serialized request bytes would misread one.
- the cache-read tokens of each request, on a live Anthropic model and a live OpenAI model, before
  and after the kill;
- what a client saw of the interrupted answer, and what the log holds of it;
- whether the usage recorded equals the usage paid.

### Design (a)

- Put the library's store in its own file. The earlier spike's shared transaction does not carry
  over.
- Kill the host between the library's commit and the copy to the log, and count entries missing from
  the log and entries copied twice.
- Open 2 owners on one file on purpose, and record what breaks.
- Leave the old guest alive past its lease, let a new holder take the task and open the file, and
  have the old guest write. Show that the store refuses the write, or that the new holder waits for
  proof that the old guest stopped. nixie's lease alone does neither
  ([open question](https://linear.app/zgeoff/issue/GEO-2967)).
- Erase one entry of a conversation, and show what the library's file still holds.
- Back up and restore the pair of files at different moments, and show what a turn does next.
- Upgrade the library with one task in flight and one parked.
- Run one long stream beside a tool that kills the process, and count what the crash charges to the
  stream.
- Start a new guest process for a conversation, and measure the cache on its first request.
- Map nixie's action declarations to the `replay` flag, and show which of nixie's tools would be
  reported as interrupted after they finished.
- Show where nixie's policy decision sits, given that a safe rerun skips `beforeTool`
  ([open question](https://linear.app/zgeoff/issue/GEO-2967)).
- Show what stands in for a message from the user that interrupts the model call in flight
  ([open question](https://linear.app/zgeoff/issue/GEO-2967)).
- Show which side compacts under design (a): the library, or nixie as decision 0015 says
  ([open question](https://linear.app/zgeoff/issue/GEO-2967)).
- Sign in with a ChatGPT plan through the library
  ([open question](https://linear.app/zgeoff/issue/GEO-2967)).

### Design (b)

- Store one assistant message with text, 2 tool calls and reasoning, send it back after a JSON round
  trip, and show that the model accepts its signatures.
- Build the same input twice from the same log, in 2 processes, and show that the bytes are equal.
  Then add one turn, and show that the earlier bytes are still the prefix. Do both again after an
  erasure in the middle of the history.
- Show that text written before a block still cannot guess the block's ID and close the block early
  ([open question](https://linear.app/zgeoff/issue/GEO-2968)).
- Measure the cache across steps when each step is a new process, with the Anthropic adapter's
  continuation on and off.
- Count the write transactions for one turn of 10 model calls, and measure the time they add.
- Kill at each commit boundary inside a step: after the call list, after an intent and after an
  outcome ([open question](https://linear.app/zgeoff/issue/GEO-2968)).
- Kill on each side of the final step commit: after the last outcome is stored and before the step
  commit, and after the step commit and before the next step starts. Each time, show that the read
  cursor and the step key agree with the outcomes the log holds, and that no tool runs again.
- Resume a step whose tool result committed, and show that the tool does not run again, by a key
  scoped to the stored assistant message and the call. Show that 2 parallel calls never share a key.
- Interrupt a round of 3 parallel tools twice: once with no result stored, and once with 1 stored.
  Each time, recover the open round, commit an outcome for every call, and only then continue the
  loop. Show that the stored result is kept
  ([open question](https://linear.app/zgeoff/issue/GEO-2968)).
- Show that the text "No result provided" never reaches a model, and that no request goes out with a
  tool call that has no result.
- Run the loop under `runAgentLoop()` with the write awaited in `message_end`, and kill between the
  write and the next request.
- Put a live message and an interrupting message through the loop.
- Compact on the log, and overflow once.
- Loop one of the 32 cases on purpose: kill during the model request 6 times.
- Run the same scenarios on nixie's own loop over the provider package when the loop package gets in
  the way ([open question](https://linear.app/zgeoff/issue/GEO-2968)).

## Untested

This study ran nothing. Every fact comes from reading.

- Nobody reproduced the crash loop in nixie.
- No two-writer case on the library's store was tested, and the library has no test of one. Each
  outcome given for it is a guess.
- The library's 2 live cache tests were read and never run.
- The rule or case tag on each handled case is one reader's judgment, and the sorting of the 127
  fixes by nixie's deployment is this study's.
- What a crash below the restart limit does to a compaction's summary request was not read.
- The library's spec was read in the sections a reader needed, and never in full.
  `docs/suspendable/index.html` was not read.
- The provider package's adapters other than Anthropic's were searched and not read.
- Tests of the loop package between lines 1158 and 2133 of `packages/agent/test/agent-loop.test.ts`
  were read by title only.
- The engines' facts come from extracts of doc pages. No engine was installed.
- nixie's turn-input repair at start was not read, and no e2e suite was run.
- nixie's power-loss setting was read, and nobody tested a power loss on either database.
- No other project that runs the library was studied.
- The column of each design in section 5 is a reading of the evidence. Nothing built either design.
