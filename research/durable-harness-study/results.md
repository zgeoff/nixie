# Spike results: pi-durable against nixie's durable core

This study reads `@earendil-works/pi-durable`, a durable agent harness, beside nixie's own durable
core, and beside 3 general durable execution engines. It ran no code. Each answer in the
[README](README.md) has its evidence below. The work it informs is the choice between 2 designs for
one harness ([GEO-2966](https://linear.app/zgeoff/issue/GEO-2966)).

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
  claim true. Only the 10 claims in [section 1](#1-claims-checked-in-source) carry it. Every other
  fact rests on one reading.

Read each path this way:

- A library path that starts with `src/`, `test/`, `docs/spec.md`, `docs/suspendable/`,
  `CHANGELOG.md` or `README.md` sits under `packages/durable/` in the library's repo. A path that
  starts with `packages/` is relative to that repo's root.
- A path that starts with `modules/`, `apps/`, `guests/`, `libs/` or `docs/architecture/` sits in
  this repo.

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

## 1. Claims checked in source

Each row is a claim that decides something below. This study opened the lines again and read them.

| #   | Claim                                                                                              | Lines opened                                                                                                                                                                                                                          | Result    |
| --- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| 1   | nixie has no limit on a step that crashes its process                                              | `modules/tasks/src/task/projection/tasks-projection.ts:188-197`, `modules/tasks/src/step/build-step-failure-plan.ts:32-67`, `modules/tasks/src/task/projection/claim-task.ts:192-202`, and a search for every writer of `step_errors` | Confirmed |
| 2   | The event log holds no tool calls or results in a form that rebuilds a model input                 | `modules/tools/src/tool-called-codec.ts:5-23`, `modules/tools/src/tool-result-codec.ts:7-18`, `modules/sessions/src/turn/read-recent-turns.ts:54-61`, and a search for every reader of `toolUses`                                     | Confirmed |
| 3   | The history builder that Codex uses is not byte-stable, because each block ID is random            | `libs/wire/src/backup/mint-block-id.ts:1-5`, `modules/sessions/src/session/read-session-opening.ts:146,231`, `modules/sessions/src/turn/run-planned-turn.ts:103-125`                                                                  | Confirmed |
| 4   | Nothing recognises a repeated direct tool call                                                     | `modules/tools/src/run-tool-call.ts:72-78`, `modules/actions/src/action/create-allowed-action.ts:116-139`                                                                                                                             | Confirmed |
| 5   | The library has no lease and refuses no stale writer, and requires the host to ensure one owner    | `src/types.ts:696-704`, `src/harness/scheduler.ts:506-511`, `README.md:1054`, `docs/spec.md:4957-4960`, and a search of `src/storage` and `src/session` for a lease or an epoch                                                       | Confirmed |
| 6   | The library charges a crash during a model request as a failed retry attempt                       | `src/harness/generation.ts:289-293,572-584`                                                                                                                                                                                           | Confirmed |
| 7   | A cut tool call runs again only when the stored intent and the current declaration both say `safe` | `src/harness/tool.ts:236-243`                                                                                                                                                                                                         | Confirmed |
| 8   | The library moves the first system message to the front, and a live test measures the cache        | `src/harness/context.ts:263-280`, `test/system-order-cache-e2e.test.ts:133-145`                                                                                                                                                       | Confirmed |
| 9   | The library does not import the loop package                                                       | `packages/durable/package.json:185-194`, `src/harness/generation.ts:811,839`, and a search of `packages/durable` for the package name                                                                                                 | Confirmed |
| 10  | The provider package's Anthropic adapter keeps thread state for each session in process memory     | `packages/ai/src/api/anthropic-messages.ts:263-276,362-387`                                                                                                                                                                           | Confirmed |

Notes on the rows:

- Row 1 is confirmed as read, and the loop itself was never reproduced. `task.step_interrupted` sets
  only `started_step_key` to null, and `task.lease_expired` sets only the state to `ready`. The
  error count rises only in `buildStepFailurePlan`, which runs after a step function throws in a
  live process. No other code writes `step_errors`. [checked]
- Row 2 needs its nuance. The log does hold a `tool_called` record and a `tool_result` record for
  each call, written mid-turn, with the input and the result as erasable fields. The history builder
  reads neither kind, and the records leave out what a model input needs.
  [Section 6](#6-what-design-b-needs-that-nixie-does-not-have) lists what they leave out.
- Row 3 has a doc that says the opposite. `docs/architecture/core/model-profiles.md:223-224` says a
  rebuild reads its block IDs from inputs of the step, "so the same log gives the same opening". The
  one caller outside tests passes no `mintBlockID`, so each block ID comes from
  `crypto.randomUUID()`. [checked]
- Row 4 has one exception that the row's lines show. A queued action whose hash matches an action of
  the same step key, or an open action of the same task, is recognised. A direct tool call gets
  `callID: crypto.randomUUID()` on each request and has no such check. [checked]
- Row 8 runs only with `PI_LIVE_E2E=1` and an Anthropic credential. It expects less than 0.2 of the
  prompt read from cache with the input first, and more than 0.8 with the system message first. This
  study did not run it. [checked]

## 2. The library mechanism by mechanism, beside nixie

Each subsection gives what the library does, then what nixie does today: nixie has it, lacks it, or
does it another way.

### 2.1 The unit of work and its record

The library:

- A task is a durable state machine. Its record holds a checkpoint that names a phase, and a phase
  handler runs again from its top after a restart. [docs] `README.md:162`
- Every commit of a task's state replaces the whole record. [docs] `docs/spec.md:2309-2310`
- 3 built-in task kinds do the work of a library run: `pi.generation` for one model call, `pi.tool`
  for one tool call and `pi.compaction` for one summary. [code] `src/harness/registry.ts:10`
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
- nixie lacks the progress rule. Nothing ends a step that is cut again and again. See
  [2.5](#25-crash-loops).

### 2.2 The commit and the store

The library:

- One commit stores entries, task records and document changes atomically. In SQLite, one SQL
  transaction covers every batch of a storage call. [code] `src/storage/sqlite/storage.ts:161-199`
- A writer groups the commits admitted while a storage call is in flight into the next call, and
  publishes them one by one in order. [code] `src/session/writer.ts:71-81`
- A commit marked deferred is seen by watchers before it is stored. The library defers 2 kinds:
  partial model output and running tool output. A crash loses up to `persistWithinMs`, 1,000 ms by
  default, of them. [docs] `docs/spec.md:2093-2095`; [code] `src/harness/agent.ts:37-41`
- Any error a storage method throws fails the Session, and nothing above the storage retries. A host
  reopens, and a call that threw may or may not have committed. [docs] `docs/spec.md:6888-6894`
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
- nixie lacks group commit and deferred commits. A live reply is its own lease-guarded transaction
  mid-turn. [code] `modules/sessions/src/turn/write-live-reply.ts:23-52`
- nixie does the failure another way. A step function that throws writes `task.step_errored`, and a
  task fails after 3 such errors. An error outside a step function stops its pool and exits the
  server. [code] `modules/tasks/src/step/default-max-step-errors.ts:1`,
  `modules/tasks/src/task/start-claim-pool.ts:43-46,97-99`
- Every key-store ID in nixie is random, by rule, so nixie has no counter that 2 writers could both
  advance.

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
- nixie checks the lease before every leased write. [code]
  `modules/tasks/src/lease/require-lease.ts:7-26`
- nixie has a writer epoch, checked in every write transaction, so one process writes the database.
  [code] `modules/log/src/record/with-write-transaction.ts:33`
- A guest can outlive its step's lease, so nixie also checks the step run ID, `stepKey@generation`,
  on a guest's calls. [code] `modules/actions/src/action/build-action-queue.ts:40-44`

Under design (a), the library treats every `running` record as cut off when it opens, so nixie's
lease has to be the thing that guarantees one owner of the library's file before `open()` runs. The
library gives no second line of defence.

### 2.4 Restart

The library:

- `Harness.open()` does the recovery. In one commit it scans every live task, and writes each
  `running` record back as `pending` with `restarts` one higher. [checked]
  `src/harness/scheduler.ts:506-511`
- A stored status is the whole distinction. `running` means in flight, and `waiting`, `sleeping` and
  `completing` mean parked. Open leaves parked tasks alone, and they gain no restart. [docs]
  `docs/spec.md:2595-2596`
- A clean `close()` is not a crash. It writes the tasks it stopped back as `pending` with no count.
  [code] `src/harness/scheduler.ts:621-636`
- A crash counts every task that was running, "not only the one that killed it, so a long stream
  next to the culprit can end too". [docs] `docs/spec.md:2621-2622`
- A reconcile pass then applies what a crash left unapplied: abort marks below a cancelled owner,
  and held outcomes whose children have ended. [code] `src/harness/scheduler.ts:1086-1124`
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
- nixie lacks the split between a crash and a clean close for a step: both cut the step, and the
  step runs again whole.

### 2.5 Crash loops

The library:

- `settings.restartLimit` is 5 by default. A value below 1 becomes 5. [code]
  `src/harness/agent.ts:60-66`
- Only a state that differs from the current one resets `restarts`. Committing the same checkpoint
  again does not. [code] `src/harness/scheduler.ts:3303-3307`
- At the limit a built-in task ends where a person can see it: a tool call ends with an error result
  that says it "was interrupted N times in a row", a model call ends its library run
  `restart_limit`, and a compaction records a failure. [code] `src/harness/tool.ts:384-401`,
  `src/harness/generation.ts:622-642`
- Past the limit the task skips its own cleanup, because "that cleanup may be what cut the task
  off". [code] `src/harness/live.ts:265-274`
- The README names the failure: "Work that deterministically crashes its process, by exhausting
  memory or CPU before its next checkpoint, would otherwise be resumed and crash again forever".
  [docs] `README.md:265`
- The library met this failure in stages. Version 1.4.0 added the count and parked the task. 5
  review commits in that release fixed ways the count was wrong. Version 1.5.0 replaced parking with
  a visible end, and made a crash during a model request a failed attempt, after a host that died
  mid-request resent the request on every open "forever". [docs] `CHANGELOG.md:209-210,274,288,299`

nixie today:

- nixie lacks a limit for a step that kills its process. `task.step_interrupted` and
  `task.lease_expired` touch neither the error count nor the time the task may next be claimed.
  [checked] `modules/tasks/src/task/projection/tasks-projection.ts:188,197`
- The step error count rises only when a step function throws in a live process. [checked]
  `modules/tasks/src/step/build-step-failure-plan.ts:37`
- So a step that exhausts memory, or that the container runtime kills, is marked interrupted and
  claimed again at once, with no delay and no count. Each piece is read in code. The loop is a
  guess, because nobody reproduced it. [guess]
- nixie has a bound for actions. The third unknown outcome in a row goes to the user. [code]
  `modules/actions/src/action/pick-reconcile-step.ts:5-6`
- nixie has a bound for model calls inside a turn, `limits.modelCalls`, and turn and dollar limits
  for a started task. A turn cut before its turn record is written would not count toward them.
  [guess]

### 2.6 The model call

The library:

- One model call is one `pi.generation` task with the phases `prepare`, `request`, `retry`, `poll`,
  `tools`, `finish`, `drain`, `afterTools` and `yield`. [code] `src/harness/generation.ts:72-158`
- `prepare` renders the prompt and commits the `request` checkpoint, which pins the model, the
  thinking level, the stream options and a `cutoff` entry ID. A resend after a clean close uses them
  unchanged. [code] `src/harness/generation.ts:270-287`; [test]
  `test/harness-generation-recovery.test.ts:75-123`
- While the answer streams, the partial message goes to `pi.live` in deferred commits, at most one
  every 100 ms. [code] `src/harness/generation.ts:761-826`
- One immediate commit classifies the answer: it appends the assistant entry with its usage, and
  sets the next state, which is an answer, a tool round, a retry sleep, a poll sleep or a compaction
  wait. [code] `src/harness/generation.ts:829-924`
- A crash mid-request is a failed attempt and never a resend. One commit turns the stored partial
  into an assistant entry with stop reason `aborted`, and the task sleeps the backoff. [checked]
  `src/harness/generation.ts:289-293,572-615`
- Later requests leave out every assistant message whose stop reason is `aborted`, `error` or
  `deferred`. [code] `src/harness/context.ts:10,283-289`
- The retry policy defaults to 3 retries with waits of 2, 4 and 8 seconds, and no jitter. The
  backoff is a stored sleep that holds no process. [code] `src/harness/agent.ts:23-28`,
  `packages/ai/src/utils/retry.ts:198-202`
- After a backoff the task goes back to `prepare`, so the prompt renders again and settings changed
  meanwhile apply. [code] `src/harness/generation.ts:345-346`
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

The library:

- The commit that classifies the answer also creates one `pi.tool` task for each call, in the same
  commit as the assistant entry. [code] `src/harness/generation.ts:1178-1205`
- A tool task commits its intent before it runs the tool: the checkpoint
  `{ phase: "execute", arguments, replay }`. [code] `src/harness/tool.ts:360-382`
- The spec names the pattern: commit an intent phase, perform the effect, commit the outcome.
  "Reopening in an intent phase means the effect may have happened." [docs] `docs/spec.md:2431-2440`
- A tool declares `replay: "safe"` or `"unsafe"`, and an omitted value is `unsafe`. A call cut after
  its intent runs again only when the stored intent and the tool's current declaration both say
  `safe`. [checked] `src/harness/tool.ts:236-243`
- Otherwise the call ends with an error result that the model reads: the partial output, then "Tool
  X was interrupted and may have partially run". [test]
  `test/harness-tools-recovery.test.ts:109-134`
- A call that finished but whose result commit was not stored is treated the same way. An unsafe
  call ends `interrupted` though it ran to its end. [docs] `docs/spec.md:4145-4148`
- A safe rerun gets the stored arguments and skips the `beforeTool` hooks. [code]
  `src/harness/tool.ts:244-257`
- The library's own `read`, `write`, `edit` and `bash` tools declare nothing, so they are unsafe.
  Only `codemode` and `tool_search` declare `safe`. [code] `src/codemode/codemode.ts:252`,
  `src/tool-search/tool-search.ts:75`
- Each result is its own commit, so a finished call of a round survives a crash that cuts a sibling.
  [code] `src/harness/tool.ts:1178-1225`
- The spec is plain that this is not exactly-once: "a replay-safe tool with external effects still
  needs its own idempotency". [docs] `docs/spec.md:4125-4128`

nixie today:

- nixie records each call mid-turn: `tool_called` before the tool runs and `tool_result` when it
  settles. [code] `modules/tools/src/run-tool-call.ts:265-288,392`
- nixie lacks a way to use those records on a rerun. Each request gets a new `callID`, and the
  model's tool-use ID is stored but is new on a rerun. [checked]
  `modules/tools/src/run-tool-call.ts:78`
- So when a step runs again and the model calls a direct tool again, the tool runs again. No doc
  that the readers opened says so.
- nixie does effects on outside systems another way, and further than the library. An action goes
  through a queue, with an attempt record, an idempotency key toward the outside system, an unknown
  outcome after a cut attempt, a reconcile check, and a question to the user after 3 unknowns.
  Decision 0019 forbids a blind retry of an action that may have been sent.
- nixie recognises a repeated action by its hash. [checked]
  `modules/actions/src/action/create-allowed-action.ts:116-139`
- nixie decides policy at each tool call, at one decision point. [code]
  `modules/tools/src/run-tool-call.ts:208`

### 2.8 Building the model input, and the prompt cache

The library:

- Each request is derived from committed entries, never from a stored message array. `request` reads
  the context as of the pinned `cutoff`. [code] `src/harness/generation.ts:310`
- The derivation puts each assistant message's tool results directly after it, in the order of the
  calls, whatever order they finished in. A missing result is made up as an error result, and a
  result with no call is dropped. [code] `src/harness/context.ts:344-382`
- The first system message moves to the front. A library run's input is committed before the prompt
  renders, so without the move a request would start with the user message. [checked]
  `src/harness/context.ts:263-280`
- A change of prompt or tools appends a `pi.system` entry that holds only the change. The earlier
  prefix stays as it was. [code] `src/harness/prompt.ts:54-93`
- The host's prompt renderers have to be deterministic: "any change in rendered text, such as an
  embedded timestamp, appends a system delta and invalidates provider prompt caches". [docs]
  `docs/spec.md:4875-4877`
- Images are fitted once, before storage, so no stored byte changes later. [docs]
  `docs/spec.md:4760-4778`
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
  result. Its budget is `rebuildTokens`, 30,000 by default. [checked]
  `modules/sessions/src/turn/read-recent-turns.ts:54-61`
- nixie lacks a byte-stable builder. Each `<system-message>` block gets a random ID, the timestamps
  come from the clock, the start line changes, the window slides, and the whole history sits in the
  first user message. [checked] `libs/wire/src/backup/mint-block-id.ts:1-5`
- nixie has a cache lifetime setting for the Agent SDK harness, and nothing that addresses a prompt
  cache for a harness with no session.

### 2.9 State the provider package keeps in process memory

Both designs call models through the provider package, so each fact here holds for both.

- The Anthropic adapter keeps, for each session ID, where the next request can continue: a map at
  module level, capped at 10,000 sessions. When the prefix still hashes the same, the next request
  sends only the new messages and leaves out `system` and `tools`. [checked]
  `packages/ai/src/api/anthropic-messages.ts:263-276,362-387`
- That map is on by default only when the base URL contains `api.anthropic.com` and caching is on.
  [code] `packages/ai/src/api/anthropic-messages.ts:250,729-733`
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
  conversation. The content is not compared: the same `requestId` with other content returns the
  first submission's ID. [code] `src/harness/submissions.ts:229-237`; [test]
  `test/harness-submissions.test.ts:82-107`
- An input that arrives while a library run is busy queues in `pi.inbox`, as a steer or a follow-up.
  Nothing enters the transcript at that moment. [code] `src/harness/submissions.ts:253-297`
- A steer is placed only at a boundary: after every tool of the round has ended. Nothing is injected
  into a model call or a tool in flight. [code] `src/harness/generation.ts:1307-1320`
- A parked tool call keeps its library run busy, so new messages queue behind it. [docs]
  `docs/spec.md:7247-7248`

nixie today:

- nixie has an inbox: records on the task's thread, a read cursor that only the step commit moves,
  and rules for which record wakes a task.
- nixie has live messages on the Agent SDK harness: a `message` frame pushed into the turn in
  flight, and a message from the user that can cut the model call in flight. The Codex harness has
  neither.
- nixie lacks a dedupe key on an input like `requestId`. Triggers dedupe by key.

A message that cuts the model call in flight has no match in the library's steering. The
[earlier spike](../pi-durable-guest/README.md) measured an interrupt that cut a model answer in 56
ms. That interrupt is the library's abort, which ends the library run. A steer joins it.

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
  wake rules for mail and texts, limit holds, tap holds, policy holds, a step's retry backoff and an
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
- `abortTask()` resolves only when the running invocation has ended. A tool that ignores its signal
  keeps it waiting. [code] `src/harness/scheduler.ts:668-672`
- Tests cover a crash at each step of the abort. [test]
  `test/harness-tasks-recovery.test.ts:293-428`

nixie today:

- nixie has an `interrupt` frame, declared by both harnesses, and stop and cancel controls on tasks
  and actions.
- nixie does a stale writer another way: `requireLease` refuses the write of a runner that lost its
  lease.

### 2.13 Overflow and compaction

The library:

- An overflow is recognised from the provider's error text, and the retry policy never retries one.
  [code] `src/harness/generation.ts:873-900`
- An overflow starts one compaction for that model call, and the request then goes out again on the
  same attempt number. A second overflow fails the library run. [test]
  `test/harness-compaction.test.ts:1231-1276`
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
- A turn cut by a crash writes no `model.turn_ended`, so its usage is lost whole. [guess]

### 2.15 Limits on the work of one input

The library:

- `maxTurns` bounds the tool rounds of a library run. The check runs after a round's tools have run.
  [code] `src/harness/generation.ts:1273-1306`
- The [earlier spike](../pi-durable-guest/README.md) says "The library has no limit on model calls".
  `maxTurns` is a limit on tool rounds, which bounds the model calls of one input. The 2 statements
  disagree.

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
- One upgrade defect reached a release: a library run in flight across an upgrade had no `turns`
  field, counted `NaN` and failed its next tool round. [docs] `CHANGELOG.md:225`

nixie today:

- nixie has numbered migrations, and a step in flight across an upgrade runs again whole on the new
  code, from the log. No checkpoint inside a step has to migrate.

### 2.17 Deleting what was said

The library:

- No storage path deletes or rewrites an entry. A compaction or a reset appends a marker, and "does
  not remove older entries from storage". [docs] `docs/spec.md:307-309`
- Only document revisions are deleted, when a newer base makes them unneeded. [code]
  `src/storage/sqlite/commit.ts:465-469`

nixie today:

- nixie has erasable fields on log records, and an erasure that a crash left open is finished at the
  next start.

Under design (a), the library's file would hold a second copy of everything said, in records the
library never deletes. Erasure would need its own way into that file. This study found no library
API for it.

## 3. Failure case by failure case

Each row is one point where a process dies. "Whole step" means nixie runs the step again from its
start.

| Crash point                                     | The library                                                                                                                                                                      | nixie today                                                                                                                                        |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Input admitted, model call not started          | Runs `prepare`, with no count. [code] `src/harness/scheduler.ts:508-511`                                                                                                         | The inbox record is durable, and the next claim starts the step.                                                                                   |
| Rendering the prompt, before its commit         | Runs `prepare` again from the top. Not charged as an attempt. [code] `src/harness/generation.ts:202-203`                                                                         | Whole step.                                                                                                                                        |
| Request pinned, no partial stored yet           | Charged as a failed attempt. No aborted entry, and the attempt's usage is lost. [docs] `docs/spec.md:5115-5118`                                                                  | Whole step. No reply was written, so nothing is voided.                                                                                            |
| Mid-stream, a partial stored                    | Charged. The partial becomes an `aborted` entry, the task sleeps the backoff, and the next request leaves the partial out. [test] `test/harness-restart-failure.test.ts:141-178` | Whole step. Live replies of the lost attempt are voided `attempt_lost`.                                                                            |
| Stream done, classify commit not stored         | Same as mid-stream: the answer is lost apart from the last stored partial. [code] `src/harness/generation.ts:324-326`                                                            | Whole step.                                                                                                                                        |
| Tool call validated, intent not stored          | The `call` phase runs again from the top, hooks included, and the tool runs once. [test] `test/harness-tools-recovery.test.ts:277-314`                                           | Whole step. A direct tool the model calls again runs again.                                                                                        |
| Tool running, intent stored                     | Runs again only when both sides say `safe`. Otherwise an error result says it may have partly run. [checked] `src/harness/tool.ts:236-267`                                       | Whole step. A direct tool runs again. An action with an open attempt becomes an unknown outcome.                                                   |
| Tool finished, result commit not stored         | The same rule: an unsafe call ends `interrupted` though it finished. [docs] `docs/spec.md:4145-4148`                                                                             | Whole step, as in the row above.                                                                                                                   |
| One of several parallel tools finished          | The finished call's result is its own commit and stays. Only the cut calls follow the rule above.                                                                                | Whole step. The finished call's `tool_result` record stays in the log, and nothing reads it for the rerun.                                         |
| All results stored, next model call not started | The model-call task wakes and starts the next call. No tool runs again. [test] `test/harness-tools-recovery.test.ts:316-351`                                                     | Whole step.                                                                                                                                        |
| During a retry backoff                          | The task is `sleeping`, gains no restart, and wakes at its stored time. [test] `test/harness-restart-failure.test.ts:275-328`                                                    | The backoff is `claimable_at` on the task, which is stored.                                                                                        |
| Tool call parked on a deadline or a signal      | Nothing runs at restart, and the wake runs the tool again with its stored checkpoint. [docs] `docs/spec.md:4159-4175`                                                            | nixie has no parked tool call. An approval wait is an action hold or a proposal wait across steps.                                                 |
| The same point 5 times in a row                 | The task ends with a visible failure at `restartLimit`. [code] `src/harness/live.ts:250-263`                                                                                     | No limit. The step is claimed again each time. [checked]                                                                                           |
| During an abort                                 | The mark is stored, and the abort handler runs again after a restart. [test] `test/harness-tasks-recovery.test.ts:293-428`                                                       | The step is cut. Stop and cancel are projections over records.                                                                                     |
| During a compaction's summary request           | The summary request is resent once, and only the answered attempt's usage counts. [test], title only                                                                             | nixie's compaction is its own task. The summary path lacks the probes of a normal turn. [code] `guests/conversation/src/turn/run-summary.ts:41-47` |
| A second process opens the same store           | Nothing stops it. A colliding task ID overwrites without an error. [guess]                                                                                                       | The writer epoch refuses the older process's writes.                                                                                               |
| The storage throws                              | The Session fails, nothing retries, and the host reopens. [docs] `docs/spec.md:6888-6894`                                                                                        | A step error, or an exit of the server when the error is outside a step function.                                                                  |
| Power loss                                      | The newest commit can be lost under `synchronous = NORMAL`. [code] `packages/chord/src/sqlite/node.ts:220-221`                                                                   | Not read by this study.                                                                                                                            |

The 2 designs exist for 4 of these rows: the 3 tool rows and "all results stored, next model call
not started". The library keeps a finished tool call. nixie runs the step again, and the model may
call each tool again.

## 4. How much of the library's reliability is rules, and how much is handled cases

### The counts

One reader read every changelog entry, the message of all 294 commits that touched the library up to
`v1.8.0`, and all 1,631 test titles. The reader sorted each handled case as a rule, which covers a
class of cases, or a case, which handles one situation. That sorting is the reader's judgment.

| Set                                               | Total | Rule | Case | Unclear |
| ------------------------------------------------- | ----- | ---- | ---- | ------- |
| Fixes: a case the library met and then handled    | 127   | 14   | 111  | 2       |
| Edge cases that a test title names and no fix did | 312   | 112  | 197  | 3       |
| Fixes to the test suite itself, counted apart     | 13    | 1    | 12   | 0       |

Read the second row with 3 cautions:

- The 312 are a judged selection of the 1,631 titles: those that name a crash point, a race, an odd
  input or an odd timing.
- The 197 is an upper bound. A row is a case there only because the reader found no written rule
  that covers it.
- 116 of the 312 share a commit with a fix, so some are another face of that fix.

The 112 rule rows fall under 10 written rules. The number after each rule is its rows:

- A storage error fails the Session, and a host callback that throws is contained (33).
- A job waits only for an unpublished commit whose keys it touches (21).
- A task resumes from its last committed state (16).
- Code mode replays from its journal and ends when the replay differs (13).
- The JSONL store keeps only records that a marker confirmed (13).
- A task cut off `restartLimit` times ends where a person can see it (6).
- The compaction that cuts furthest wins (5).
- A gate is asked again on every wake (2).
- Only a changed state counts as progress (2).
- A wait that closes a cycle is refused (1).

The 127 fixes by area:

| Area                         | Fixes |
| ---------------------------- | ----- |
| Other                        | 38    |
| Storage and commit           | 21    |
| Tool call and replay         | 14    |
| Streaming and partial output | 10    |
| Parking, sleep and wait      | 8     |
| Crash loops                  | 8     |
| Provider quirks              | 6     |
| Concurrency and ordering     | 5     |
| Submissions and inbox        | 4     |
| Model call and retry         | 4     |
| Steering and abort           | 3     |
| Restart and resume           | 3     |
| Compaction and overflow      | 3     |

The 38 "other" fixes are 11 of cost or memory that grew with input size, 12 of an operating system,
a runtime or file watching, 5 of image worker threads, 5 of host callbacks that threw, 3 of tool
search and 2 regressions.

The fixes did not slow down. By the date of each release commit, version 1.4.0 of 2026-10-22 holds
23, version 1.5.0 of 2026-11-02 holds 30, and version 1.8.0 of 2026-12-03 holds 16. The library's
first release with its own changelog is dated 2026-10-01.

### Which fixes would touch nixie's deployment

nixie's deployment is Linux, SQLite on the host, a guest in a sandbox, and nixie's own tools. This
study sorted the 127 fixes by row number in the reader's catalogue. The sorting is this study's
judgment.

45 fixes would not apply:

| Why it would not apply                                                                           | Rows                                                                          | Count |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | ----- |
| Windows or macOS                                                                                 | 10, 13, 14, 48, 109, 122                                                      | 6     |
| Cloudflare Workers or Durable Objects                                                            | 43, 46, 62, 127                                                               | 4     |
| A store nixie would not use: in memory, JSONL or the chord store                                 | 1, 99, 102, 116, 123, 125                                                     | 6     |
| A built-in tool or helper nixie would not use: file tools, file watching, code mode, tool search | 12, 15, 16, 17, 18, 19, 20, 39, 40, 59, 80, 81, 82, 83, 97, 98, 101, 110, 121 | 19    |
| The image worker threads                                                                         | 111, 112, 113, 114, 115, 126                                                  | 6     |
| An example, the package's exports, a doc or a reverted change                                    | 6, 8, 45, 47                                                                  | 4     |

82 fixes would or could apply. This study splits them in 2:

- 50 are faults of the library's own machinery: its scheduler, its group commit, its documents, its
  observers and its memory use. A host meets them only by running the library, and design (a) gets
  their fixes for nothing.
- 32 are cases that any harness of this kind meets, whoever writes it. Design (a) gets these fixes
  too. Under design (b), nixie would meet each one for itself. Their rows are 2, 9, 11, 21, 23, 28,
  29, 37, 38, 41, 49, 50, 51, 52, 57, 64, 65, 66, 72, 73, 76, 77, 78, 79, 84, 85, 86, 92, 105, 106,
  107 and 124.

The 32 include these, each with its row:

- A host that died during a model request resent the request on every open, forever (76).
- A summary request that included thinking was larger than the context it summarised (29).
- A failed compaction let the request go anyway, and at 996,000 of 1,000,000 tokens every answer
  came back empty with no error (28).
- The order of the system message decided whether Anthropic kept its prompt cache across a tool
  change (23), and after some compactions a request went out with no initial prompt (41).
- One full-size phone photo made the provider refuse that request and every later request in the
  conversation (106).
- A streamed tool call whose arguments gained a `__proto__` member wrote into `Object.prototype`
  (73).
- A backoff that waited inside a running phase kept a process from stopping (64).
- A provider WebSocket kept the process alive after the harness closed (105).

### The plain answer

By count, the library's reliability is mostly handled cases: 111 of 127 fixes, and at most 197 of
312 tested edge cases.

By what a design can copy, it is rules. The behaviour that this study compares in section 2 rests on
14 rules, and nixie could adopt each one without the library. The 14 are this study's own list,
drawn from section 2. They are a different set from the 14 fixes that the reader tagged as rules.

1. Commit an intent, do the effect, commit the outcome. An intent found at restart means the effect
   may have happened.
2. At start, treat every record that says `running` as cut off, and count it. Never count a clean
   stop.
3. Reset the count only on a changed state, and at the limit end the work where a person can see it.
4. Charge a crash during a model request as a failed attempt under the retry policy. Never resend
   without a count.
5. Store a backoff as a sleep that holds no process.
6. Run a cut tool again only when its stored intent and its current declaration both say it is safe.
   Otherwise tell the model the tool may have partly run.
7. Build each model input from committed records only, and never from a stored message array.
8. Keep failed attempts out of every later request.
9. Put tool results after their call, in the order of the calls.
10. Lead with the system message, and append a change of prompt or tools instead of rewriting the
    start.
11. Pin a request's settings before sending it.
12. Write partial output with a bounded loss window, and write each outcome at once.
13. Never retry an overflow. Compact once, then send again.
14. End a phase that makes no durable progress.

The rules do not carry the cases. Rule 4 is a rule today because a production host looped first.
Rule 10 came from a cache that failed without a wrong answer. The 32 rows above are the price of
writing a harness of this kind, and the library has paid it once.

45 of the 127 fixes would never touch nixie. They are the cost of the library's wider reach: 3
operating systems, 5 stores, 4 runtimes and its own coding tools.

## 5. nixie's core machinery by the reason each part exists

The durability reader sorted each mechanism by its reason. A reason marked [guess] is the reader's
inference. The last 2 columns are this study's reading of each design, and each is a guess until a
spike or a design checks it.

| Mechanism                                                                                                   | Reason it exists                                 | Under design (a)                                                                                          | Under design (b)                                                        |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Task lease, renewal, `requireLease`                                                                         | A turn runs long, and a dead runner must free it | Stays, and gains a job: it is the only thing that keeps 2 owners off the library's file                   | Stays                                                                   |
| Writer lock and writer epoch                                                                                | One writer for each database                     | Stays for `nixie.db`. The library's file has none.                                                        | Stays                                                                   |
| Step key, unique on commit                                                                                  | A rerun reuses the key so its effects dedupe     | Stays. The entry ID is a second key for the copy to the log.                                              | Stays, with a step that is one model call and its tool calls            |
| One-transaction step commit                                                                                 | A turn commits whole or not at all               | Stays. The library's commits are in another file, so the 2 cannot commit together.                        | Stays, and runs once for each model call in place of once for each turn |
| Sweep stage 1 and 2: free leases, mark interrupted steps                                                    | Writer, turn                                     | Stays. The library's own open then counts its `running` records.                                          | Stays                                                                   |
| Sweep stage 3: unknown outcomes                                                                             | Actions                                          | Stays                                                                                                     | Stays                                                                   |
| Sweep stage 4, timers projection, timer pool                                                                | Step timers, which only a test task sets         | No change                                                                                                 | No change                                                               |
| Sweep stage 5: stale sandboxes and secrets                                                                  | Sandbox lifecycle                                | Stays                                                                                                     | Stays                                                                   |
| Session boundary on each step commit                                                                        | The session is a second record                   | Goes. The library's `cutoff` and entries take its place.                                                  | Goes                                                                    |
| Fork on each turn, stale-session removal                                                                    | Session                                          | Goes                                                                                                      | Goes                                                                    |
| Lost-session detection, the rerun-once rule, the `compact_boundary` probe                                   | The session can disagree with the log            | Goes in this form. A check that the library's file and the log agree takes its place.                     | Goes                                                                    |
| Session copy to a replacement sandbox                                                                       | Session, sandbox                                 | Goes. The library's file is on the host.                                                                  | Goes                                                                    |
| Purge frame, `model.session_invalidated`, session cleanup                                                   | Erasure of the second record                     | Changes. Erasure has to reach the library's file, whose entries the library never deletes.                | Goes. The log's erasable fields are the only copy.                      |
| `turn_dropped` voids                                                                                        | The SDK resumes at its last result               | Goes                                                                                                      | Goes                                                                    |
| Live replies before commit, `attempt_lost` voids                                                            | Turn, session                                    | Changes. The library turns a cut partial into an `aborted` entry.                                         | Stays or shrinks: a step is shorter, so less is lost                    |
| `task-state` message on a rerun                                                                             | Turn, session, actions, policy                   | Mostly goes for a cut turn, because the turn resumes                                                      | Mostly goes, for the same reason                                        |
| The history builder, `readSessionOpening`                                                                   | A harness with no session                        | Goes for the harness. The library derives the input.                                                      | Is replaced by a byte-stable builder that reads tool calls and results  |
| The capability table of 14, and the host code that branches on it                                           | 2 harnesses that differ                          | Collapses to one harness                                                                                  | Collapses to one harness                                                |
| The request rewriter, the copied context-window logic, the SDK contract suite, the merge rule for SDK bumps | The Agent SDK's own behaviour                    | Goes                                                                                                      | Goes                                                                    |
| Step errors, retry delay, fail after 3                                                                      | Any runner's thrown error                        | Stays. The library's retry policy and restart limit sit inside a step and need a mapping to a step error. | Stays                                                                   |
| Own compaction, decision 0015                                                                               | Session, erasure                                 | Open: the library compacts for itself, and nixie's decision says nixie does                               | Stays, on the log                                                       |
| Action queue, attempts, unknown outcome, reconcile, idempotency key                                         | Actions toward outside systems                   | Stays. The library's `replay` flag covers less.                                                           | Stays                                                                   |
| Policy at each tool call, holds, tap holds                                                                  | Policy                                           | Stays. A safe rerun skips the library's `beforeTool` hooks, so a hook there would not see the rerun.      | Stays                                                                   |
| Inbox, wake rules, triggers, reminders, proposal and message waits                                          | What starts a step, and what a task waits on     | Stays. The library's inbox and parks would sit inside a step, beside them.                                | Stays                                                                   |
| Fault points, crash tests, the oracle                                                                       | All of the above                                 | Stays, and needs points inside the library's commits                                                      | Stays, and needs points between a tool result and the next model call   |

A reader counted 25 places in nixie that the code or the docs call awkward, a workaround or one
harness's behaviour. Either design removes most of them, because either design removes both of
today's harnesses.

### What each design gains and costs

Design (a) gains:

- A cut turn resumes without rerunning a finished tool call, by the library's own mechanism.
- A crash-loop limit, a cache-stable input, stored backoffs and parked tool calls, each with tests.
- The 82 fixes that apply, and whatever later releases fix.

Design (a) costs:

- A second record of the conversation, in a second file. nixie has one today, the SDK session, and
  the rows of the table above that go under both designs exist because that record can disagree with
  the log.
- A file on which nothing refuses a stale writer.
- No atomic commit across the 2 files. The [earlier spike](../pi-durable-guest/README.md) put the
  library's tables inside `nixie.db` and shared one transaction. With a separate file that result
  does not carry over, and the copy to the log has to be idempotent by entry ID.
- Erasure, backup and restore for a file whose entries are never deleted.
- A dependency that changed fast: 121 fixes in the 9 weeks from its 1.0.0 release, and docs that
  disagree with its code in 3 places a reader found.
- Rules that differ from nixie's: every task that was running at a crash is charged, and an unsafe
  tool that finished is reported as interrupted.

Design (b) gains:

- One transcript. Everything that exists because a second record can disagree with the log goes, and
  nothing takes its place.
- Erasure, backup, the writer epoch and atomic commit stay as they are.
- A step that is one model call and its tool calls, so a cut turn loses one model call at most.

Design (b) costs:

- nixie writes and owns the 6 things in
  [section 6](#6-what-design-b-needs-that-nixie-does-not-have).
- nixie meets the 32 cases of [section 4](#which-fixes-would-touch-nixies-deployment) for itself.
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
- reasoning signatures, which the guest drops at `guests/conversation/src/turn/run-turn.ts:454-458`;
- the exact text of a tool result as the model read it: the wrapper with its random ID, and the
  notices added at `modules/tools/src/run-tool-call.ts:327-340`;
- image bytes in a tool result;
- the tool's arguments as the model sent them. `tool_called.input` can differ, because `recordInput`
  may change what is recorded.

The only exact copy of a request is the turn-input log. It is optional, keeps 7 days by default and
never captures the Codex harness.

Design (b) needs each assistant message stored as the model wrote it, with its blocks in order and
its signatures, and each tool result stored as the model read it or rendered the same way every
time.

### A byte-stable builder

Today's builder fails this in 5 ways: random block IDs, timestamps from the clock, a start line that
changes, a window that slides, and the whole history in the first user message. [checked]

The library shows what a stable builder does: section 2.8 lists it. The costs of getting it wrong
are in rows 23 and 41 of the fixes, where every answer stayed correct and only the cache broke.

### Recognising a repeated tool call

Design (b) needs a stored key for each of the model's tool calls, with an intent and an outcome, so
that a resumed step returns the stored result. Today the key that would serve, the model's tool-use
ID, is stored on `tool_called` and is new on every rerun, because the model writes the call again.
Once the assistant message is stored, the ID stays the same across a resume.

nixie also needs a rule for a tool cut after its intent. nixie has that rule for actions only: the
unknown outcome. The library's rule is the `replay` flag.

### A step for each model call

A step commit for each model call means more write transactions for each turn. Nobody measured how
many, or what they cost.

### A crash-loop limit

Both designs need it, and design (a) gets one only for work inside the library. See
[section 8](#8-findings-that-stand-whichever-design-wins).

### The 32 cases

See [section 4](#which-fixes-would-touch-nixies-deployment).

### What the loop package gives design (b)

- The loop: model call, tool round, steering poll, follow-ups and abort, in 952 lines. [code]
  `packages/agent/src/agent-loop.ts`
- An awaited write. Under `runAgentLoop()` or `Agent.subscribe()`, the loop waits for the caller's
  handler of each `message_end` before it goes on, so a host can commit a message first. [code]
  `packages/agent/src/agent-loop.ts:111-160`; [test] `packages/agent/test/agent.test.ts:400-433`
- A hook before every request, `prepareRequest`, which the package's README offers as the place to
  "install canonical persisted context". [docs] `packages/agent/README.md:126-131`
- A start from a stored list. `agentLoopContinue` accepts a list that ends in a tool result, and the
  loop never runs a tool call that is already in the list. [code]
  `packages/agent/src/agent-loop.ts:90,268`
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

### Where the loop package would work against design (b)

- The provider package fills a missing tool result. When a list holds a tool call with no result,
  the adapter inserts an error result with the text "No result provided", only in the request, and
  tells nobody. A resumed step that left a cut call unanswered would tell the model that, and the
  log would not show it. [code] `packages/ai/src/api/transform-messages.ts:188-207`
- The adapter drops every assistant message whose stop reason is `error` or `aborted`, with its tool
  calls. [code] `packages/ai/src/api/transform-messages.ts:216-224`
- In a parallel round, the finished result message of a call does not exist until every call of the
  round has finished. A host that wants to keep a finished call of a cut round has to record it from
  `tool_execution_end`, which carries the result and no message. [code]
  `packages/agent/src/agent-loop.ts:646-654,933-947`
- The loop inserts a system message of its own whenever the tools in the stored list differ from the
  current tools. [code] `packages/agent/src/agent-loop.ts:342-372`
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
returned an extract of each page, so "no page says" may mean the extract left it out.

### Where the 3 agree

- Each resumes by replaying recorded results through the developer's code, and none restores memory.
  Each therefore needs deterministic orchestration code, and reports an error when a replay differs.
- Each runs a step with a side effect at least once. Each says that a crash between the effect and
  its record repeats the effect, and each leaves idempotency at the outside system to the developer,
  with a stable ID to build the key from.
- A stale worker goes on running, and causing effects, after the engine has moved the work. The
  engine ignores the stale result, and does not stop the code.
- Each keeps timers and waits for a message in its store, and frees the worker while it waits.
- Each uses exponential backoff, and has a way to mark an error as never retried.
- Each needs the old code kept, or a branch in the code, for work in flight across an upgrade.
- Each deletes records of finished work. No page read describes redacting a record inside work that
  is still running.
- Each advises one durable step for each model call and one for each tool call, and a durable wait
  for an approval.
- Each treats streamed tokens apart from the step record, and in each a retried model call can send
  text twice.

They differ on work that always fails. DBOS stops a workflow after 100 recovery attempts. Restate
pauses an invocation at its attempt limit, and 2 of its pages disagree on whether the default is
unlimited or 70. Temporal retries a failing Workflow Task until a timeout that is unlimited by
default.

### Which of nixie's separate mechanisms are one idea in those engines

Each row is this study's mapping, and each is a guess.

| The engines' one idea                                | nixie's separate mechanisms                                                                                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| A journal of step results                            | The step commit, `tool_called` and `tool_result`, live replies and their voids, the action attempt records                                  |
| A durable sleep                                      | The step's `claimable_at`, an action's `next_attempt_at` and `reconcile_at`, step timers, snoozes                                           |
| A durable wait for a message                         | Message waits, proposal waits, action outcomes in the inbox, tap holds, policy holds, limit holds, `task.wake`                              |
| One owner, by an epoch on the partition or the shard | The writer epoch, the lease generation, the step run ID check on a guest's calls                                                            |
| An effect at least once, with a key from a stable ID | `buildAttemptKey`. nixie goes further than each engine: an unknown outcome, a reconcile check and a question to the user, by decision 0019. |
| A retry policy with a terminal error                 | Step errors with a limit of 3, action retries, the model-call failures each harness maps                                                    |
| A limit on work that always fails                    | nixie has one for actions and none for a step that kills its process                                                                        |
| Old code pinned for work in flight                   | nixie needs none, because a step runs again whole from the log. The library needs a migration for each task version.                        |

2 things in nixie have no match in any of the 3 engines or in the library: erasing a field of a
record that work in flight may still read, and a decision that forbids a blind retry of an effect
that may have happened.

The library sits closer to these engines than nixie does in one way. Its task with a checkpoint, a
sleep, a wait and a signal is one primitive, and its model call, tool call and compaction are 3 uses
of it. It differs from all 3 in one way: it replays nothing. A phase runs again from its stored
checkpoint, so it has no determinism rule.

## 8. Findings that stand whichever design wins

Each item is for the person who owns nixie's core. None depends on the choice between the designs.

1. nixie has no limit on a step that kills its process. The step is marked interrupted and claimed
   again at once, with no delay and no count. The pieces are read in code, and the loop was never
   reproduced. [checked] `modules/tasks/src/task/projection/tasks-projection.ts:188,197`
2. A rerun of a step runs each direct tool again when the model calls it again, and no doc that the
   readers opened says so. [checked] `modules/tools/src/run-tool-call.ts:78`
3. The log cannot rebuild a model input, and the only exact copy of a request is kept 7 days and
   never for the Codex harness. [checked]
4. The guest drops reasoning signatures, so no stored turn can be sent back to its model with its
   reasoning. [code] `guests/conversation/src/turn/run-turn.ts:454-458`
5. A conversation turn or a task turn has no record of one model call's usage, and a turn cut by a
   crash writes no usage at all. The second half is a guess.
6. A started task's turn and dollar limits count `model.turn_ended` records, so a turn cut before
   that record would not count. [guess]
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
7. `docs/architecture/core/sdk-contract-suite.md:31` quotes the lost-session text with a colon. The
   code's prefix has none, and matches by prefix. [code]
   `guests/conversation/src/turn/is-lost-session-result.ts:1`
8. The [earlier spike](../pi-durable-guest/README.md) says the library has no limit on model calls.
   The library's `maxTurns` bounds tool rounds. [code]

## 9. What the 2 follow-up spikes now have to measure

The plan is 2 spikes on the same kill scenarios: design (b) on the loop package, and design (a) with
the library's own file and the guest in a sandbox. This study changes what each has to measure
([GEO-2966](https://linear.app/zgeoff/issue/GEO-2966)).

### Both spikes, on the same scenarios

Kill the guest, and then the host, at each of these points:

1. before the model call is sent;
2. mid-stream, before any partial is stored;
3. mid-stream, after a partial is stored;
4. after the stream ends, before the answer is committed;
5. after a tool's intent is stored, while the tool runs;
6. after a tool finishes, before its result is stored;
7. after one of 3 parallel tools finishes;
8. after every result is stored, before the next model call;
9. during a backoff;
10. at the same point 6 times in a row.

At each point, measure:

- how many times each tool ran;
- how many model calls were paid for twice, in tokens;
- whether the next request's bytes start with the previous request's bytes;
- the share of the prompt read from cache on a live Anthropic model and a live OpenAI model, before
  and after the kill;
- what a client saw of the cut answer, and what the log holds of it;
- whether the usage recorded equals the usage paid.

### Design (a)

- Put the library's store in its own file. The earlier spike's shared transaction does not carry
  over.
- Kill the host between the library's commit and the copy to the log, and count entries missing from
  the log and entries copied twice.
- Open 2 owners on one file on purpose, and record what breaks. Then show that nixie's lease stops
  the second owner before `open()`.
- Erase one entry of a conversation, and show what the library's file still holds.
- Back up and restore the pair of files at different moments, and show what a turn does next.
- Upgrade the library with one task in flight and one parked.
- Run one long stream beside a tool that kills the process, and count what the crash charges to the
  stream.
- Start a new guest process for a conversation, and measure the cache on its first request.
- Map nixie's action declarations to the `replay` flag, and show which of nixie's tools would be
  reported as interrupted after they finished.
- Show where nixie's policy decision sits, given that a safe rerun skips `beforeTool`.
- Show what stands in for a message from the user that cuts the model call in flight.

### Design (b)

- Store one assistant message with text, 2 tool calls and reasoning, send it back after a JSON round
  trip, and show that the model accepts its signatures.
- Build the same input twice from the same log, in 2 processes, and compare the bytes. Do it again
  after an erasure in the middle of the history.
- Measure the cache across steps when each step is a new process, with the Anthropic adapter's
  continuation on and off.
- Count the write transactions for one turn of 10 model calls, and measure the time they add.
- Resume a step whose tool finished, and show that the tool does not run again, keyed by the
  tool-use ID.
- Cut a parallel round after 1 of 3 tools, and show that the finished result is kept.
- Show that the text "No result provided" never reaches a model.
- Run the loop under `runAgentLoop()` with the write awaited in `message_end`, and kill between the
  write and the next request.
- Put a live message and a cutting message through the loop.
- Compact on the log, and overflow once.
- Loop one of the 32 cases on purpose: kill during the model request 6 times.

## Untested

This study ran nothing. Every fact comes from reading.

- The crash loop in nixie was never reproduced.
- No two-writer case on the library's store was tested, and the library has no test of one. Each
  outcome given for it is a guess.
- The library's 2 live cache tests were read and never run.
- The rule or case tag on each handled case is one reader's judgment, and the sorting of the 127
  fixes by nixie's deployment is this study's.
- Some library tests are cited by title only, and their bodies were not read. The row for a cut
  compaction in section 3 is one.
- The library's spec was read in the sections a reader needed, and never in full.
  `docs/suspendable/index.html` was not read.
- The provider package's adapters other than Anthropic's were searched and not read.
- Tests of the loop package between lines 1158 and 2133 of `packages/agent/test/agent-loop.test.ts`
  were read by title only.
- The engines' facts come from extracts of doc pages. No engine was installed.
- nixie's turn-input repair at start was not read, and no e2e suite was run.
- Power loss on nixie's own database was not read.
- No other project that runs the library was studied.
- The column of each design in section 5 is a reading of the evidence. Nothing built either design.
