# Steps of the loop harness

- **Status:** agreed
- **Work item:** [the design of the thin-loop harness](https://linear.app/zgeoff/issue/GEO-2978)
- **Decision records:** [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)

This part is for the builder of a task step and its recovery, parts 2 and 4 of the
[build order](README.md#build-order). It also holds the forgets in flight of part 6, and `isKept`,
of part 7.

A task step on this harness sends at most one turn request that a model answers, and runs the tool
calls of that answer. It also sends at most one compaction request. The step stores each record as
it happens, under its lease. Its commit stores no part of the round: it moves the read cursor, and
it ends the turn when the turn is over. A step that starts after a kill reads the thread and goes on
from the last stored record, before it starts any guest.

## Shape

```mermaid
flowchart TD
  claim[the claim starts a step] --> read[read the thread since the last step commit]
  read --> state{pickStepState}
  state -->|"a round is open"| settle[settle each call with no result]
  state -->|"a request is open"| mark[store it as interrupted]
  state -->|"nothing is open"| add[store the unread inbox as input]
  mark --> add
  add --> request[send one request to a guest]
  request --> answer[store the answer]
  answer --> settle
  settle --> commit[step commit]
```

## Contracts

```ts
const state = pickStepState(records); // the thread's records after the last task.step_committed
// → { kind: 'open_round', message: 4812, calls: [{ callKey: '4812:0', intent: 4813, result: null }] }
//   or { kind: 'needs_request', openRequest: 4810 }
//   or { kind: 'needs_commit', message: 4812 }

const end = pickTurnEnd(state, records); // called before a step commits
// → null while the turn goes on, or what model.turn_ended holds for the end:
//   { outcome: 'finished' } for a message that calls no tool,
//   { outcome: 'finished', isSilent: true } for a result whose input record holds endsTurn,
//   { outcome: 'limit' } at the request limit, { outcome: 'interrupted' } for an interrupt of the step
```

```ts
// sessions module
type StepState =
  | { kind: 'open_round'; message: number; calls: CallState[] }
  | { kind: 'needs_commit'; message: number }
  | { kind: 'needs_request'; openRequest: number | null }; // a model.request_started with no end

interface CallState {
  callKey: string;
  intent: number | null; // the sequence of its tool_called
  result: number | null; // the sequence of its tool_result
}
```

```ts
// tools module. Stores the result of a call whose tool_called record exists and has no result.
// It prepares nothing, asks the decision point nothing, queues nothing and runs no tool.
function settleOpenCall(
  called: LogRecord,
  run: ToolRun,
  options: ToolCallOptions,
): Promise<WrittenResult>;

interface ToolRun {
  // …existing fields
  turnStepKeys?: string[]; // the key of each step of the turn so far, the running one included
}
```

```ts
// actions module. The lookup that queuing a call runs today, with no queuing after it.
const earlier = await queue.readRepeat({ taskID, actionHash, stepKeys: run.turnStepKeys });
// → the earlier action and its status, or null
```

```ts
// tasks module
interface StepFailure {
  // …existing fields
  // Fails a task that is not the conversation at this error, whatever its count of step errors.
  // The conversation never fails. There the existing isWaitingForOwner, set beside it, holds the
  // turn for you.
  isFinal?: true;
}
```

## Constraints

Records inside a step:

- A step commits each of these in a transaction of its own, which first checks the step's lease with
  `readLeasedStepHop`, as [records](records.md#constraints) describes: the input it adds, the start
  of a request, the end of a request, and each `tool_called`.
- These records share one transaction, and no others do:
  - a `tool_result` and its input record, which `writeBesideResult` writes;
  - the `tool_called` and the `tool_result` of a call that the recorder refuses, caps or denies, as
    today;
  - a `model.message` with text and its `model.reply`;
  - an `images` record and its notice;
  - an opening record and the `model.session_opened` that goes with it, as
    [records](records.md#constraints) says;
  - a compaction's `model.message`, its `model.session_summarized` and its opening record.
- The host stores `model.request_started` before it sends the request frame, and stores
  `model.message` before it runs any call of that message.
- The transaction that stores a `model.message` with text writes its `model.reply` too, with
  `isKept: true` in its payload, to mark that the reply stands whatever becomes of its step. A
  compaction's message is the one exception: it writes no reply.
- The server writes no void for a reply with `isKept`. A step on this harness never runs
  `voidLostReplies`, and `writeReplyVoids` drops the sequence of a reply whose payload holds
  `isKept`, so a history built from the thread keeps the reply after a crash.
- A reply in the published contract gains the optional `isKept: true`, which the API sets from that
  payload in a live record and in step lists whole or paged. The client marks no reply with `isKept`
  as voided, whatever became of its step.
- A message whose `stop` is `output_cap` or `refusal` holds no call. The adapter drops a call from
  such an answer, and the host drops one again before it stores the message, so the step and its
  recovery run none. The message ends the turn as an `end` message does, and its reply shows what
  the model wrote.

Where a step meets the records and results that exist:

- The loop step takes the place of `runInboxStep` inside `runConversationStep`. Everything that
  function does around it stays: the inbox records a reply already answered, the wait notices
  already told, an approved call that keeps the task ready, and the cut of a task's turn.
- The step returns the `StepResult` that `buildStepResult` returns today. Its `next` is `continue`
  while the turn goes on, and after an interrupt of a task that is not the conversation. Its `next`
  is `wait` for every other end that `pickTurnEnd` gives. Its `acknowledged` names the inbox
  sequences that the step's input records name. Its `sessionBoundary` is the constant string
  `{"harness":"loop"}`, which holds no session to resume. The step sets it only because the restart
  sweep revives a waiting started task whose boundary is null as one that never ran its brief.
- The commit's own check, `pickNextState`, makes the task `ready` after a `wait` when unread input
  waits. A message that arrives during a turn's last round therefore starts the next turn.
- `pickStepState` reads no further back than the last step commit, so it never ends a turn. A step
  learns whether its commit ends the turn from `pickTurnEnd` alone.
- When `pickTurnEnd` gives an end, the step's result holds one `model.turn_ended` record. No step
  writes that record in a transaction of its own. The record is filled as `buildStepResult` fills it
  today, with these values from the turn's records:

  | Field                                    | What it holds on this harness                                                             |
  | ---------------------------------------- | ----------------------------------------------------------------------------------------- |
  | `outcome`, `isSilent`                    | what `pickTurnEnd` gives                                                                  |
  | `stopReason`                             | the `stop` of the turn's last `model.message`, or null                                    |
  | `turns`                                  | the turn's `model.request_started` records, which the request limit counts                |
  | the 4 token sums, `dollars`              | the usage of each `model.message` and `model.request_ended` of the turn                   |
  | `contextSize`, `contextWindow`           | the context of the turn's last `model.message` that holds usage, and the profile's window |
  | `sessionImageBytes`, `sessionImageCount` | 0, because no session holds images                                                        |
  | the memory and notice marks              | the `marks` of the turn's inbox input records, under the inbox rules                      |

- A result that ends the turn, such as the one `turn.end_silently` returns, has `endsTurn` in its
  input record's payload, so a step that starts after a kill still ends the turn.

Before a request, a step does these in order:

1. It applies the restart rule.
2. It ends an open request as `interrupted`, or settles an open round, under the rules after a kill.
   A step that settles a round commits and sends no request, so a result never lands after an
   opening record that is newer than its message.
3. It reads the unread inbox. It throws `images_over_limit` and sends nothing, a compaction request
   included, when both of these hold. An unread inbox record, or a transcript record after the
   newest answer, holds images that alone pass the profile's limit. No `images_over_limit` step
   error names that record. Here, an inbox record is a message from you or the outcome of an
   approved call. The step counts a record's images from their stored sizes before it reads any
   bytes.
4. It throws the `invalid_request` step error when the input it would send matches a refused one,
   under the retry rules.
5. It writes an opening record when a case in [records](records.md#constraints) asks for one, and it
   compacts when the threshold asks for it. It then removes the keys of the transcript records
   before the newest opening.
6. It stores the inbox as input.
7. It writes an `images` record and its notice when the input's images pass the profile's limit, as
   in [records](records.md#constraints).
8. It builds the input and the request frame, checks the frame's size, stores
   `model.request_started` and sends the frame.

The step applies the request limits before every `model.request_started` it stores: a turn's, a
compaction's, and the request that follows one the step ended as `interrupted`. A request over the
limit is never sent.

The inbox:

- The runner reads the inbox before the session guard, and a forget can remove a record's key in
  between. A step therefore reads its inbox records again by sequence inside the guard before it
  uses one, so the input and the memory query hold no text that a forget took.
- The turn's cursor is the read cursor of the `task.step_committed` that the last `model.turn_ended`
  was written with. The step stores as one `model.input_added` record every inbox record that is
  past that cursor and that no input record of the transcript names. The record's `read` names each
  of them.
- The record stops before the first message whose images would take the record's images past the
  profile's limit, and that message goes in the next step's record. Each input record's images
  therefore fit one request. The step sizes each image from what the log stores before it reads any
  image's bytes, and reads the bytes of only the images the record holds.
- The inbox record holds none of the images of a message whose images alone pass the limit. It holds
  that message's text, a marker for each of its images, and a notice inside the same message that
  the model cannot see them. The record's `markers` field names only the images it holds. The step
  leaves a tool's result out another way, with an `images` record and a `notice` record, as
  [records](records.md#constraints) says.
- The step renders that record as the older step renders a turn's input: `readTurnContext` reads the
  turn's memory, `renderTurnPreamble` renders the preamble, and `pickWaitTelling` picks the wait
  notices to tell. The record's payload holds the result as `marks`: the memory the preamble named,
  how far recall and memory notes reached, and the wait notices told.
- A `model.turn_ended` takes `pinnedCore` from the turn's first inbox input, the highest of each
  mark, and every retrieved memory and told notice of the turn's inbox inputs.
- A step that runs again after a kill therefore adds no message twice, and a transcript that opens
  inside a turn gets the turn's messages once, word for word.
- A step builds an opening record as of that same cursor, so the opening's recent turns hold none of
  those messages.

One request at a time:

- The `request` number of a frame is the sequence of its `model.request_started`. A thread has at
  most one open request: a `model.request_started` that no `model.message` and no
  `model.request_ended` names.
- The host takes an `answer` or a `failed` frame only when its `request` is the request that the
  running step sent. It drops any other frame and writes a log line.
- The transaction that stores a request's end checks the running step's lease, then that the request
  is still open. A request therefore ends once, whichever step and lease generation started it.
- The host reads frames only from the guest process that the running step started, so a guest that
  outlives its step reaches no record.
- The host stops the guest as soon as its request ends, before it stores the answer or runs a call.
  A tool round therefore has no guest that could still be sending a request.

After a kill of the guest or the host:

- A step reads the thread and calls `pickStepState` before it starts a guest.
- When the guest's channel closes with no answer to a request, the step stores `model.request_ended`
  with the outcome `failed` and the error `guest`, and throws a step error.
- For `needs_commit`, the step commits. For `open_round`, it settles each call that has no result,
  in call order, and then commits. Neither sends a request.
- A call with no intent runs through the tool call steps as a new call. When its message has lost
  its key, as after a forget, the step drops the call, because nothing ran for it.
- A call with an intent and no result goes to `settleOpenCall`, which stores the first result that
  fits:

  | What `settleOpenCall` finds                                     | The result it stores                                                                                  |
  | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
  | `queue.readRepeat` gives an action for the intent's action hash | that action's status, as a repeated call gets today                                                   |
  | an open proposal holds the intent's action hash                 | the ask that names the proposal, as a repeated ask gets today                                         |
  | neither, or the intent holds no action hash                     | an error: "This call was interrupted, and nixie does not know whether it ran. Check before you call." |

- `settleOpenCall` settles the call and never the action. An action whose attempt a kill cut keeps
  the recovery that [actions](../../../architecture/core/actions.md#restart-sweep) describes, and
  the call's result holds the status that recovery gave the action.
- The host renders the "outcome unknown" result as it renders every message it writes: in a labelled
  block with an ID from `mintBlockID`, stored once in the record. A request that ended as
  `interrupted` or `aborted` adds no notice, because no part of it reached the transcript.
- For `needs_request` with an open request, the step stores `model.request_ended` with the outcome
  `interrupted` and no usage, then goes on to a new request.

Queued actions across a turn:

- The step passes `turnStepKeys` with every call: its own step key, and the step key of each
  `task.step_committed` of the open turn. The commit that ends a turn is written after that turn's
  `model.turn_ended`, in the same transaction, and belongs to the turn it ended. The step therefore
  leaves out the first commit after the last `model.turn_ended`, so a new turn never gets back an
  action of the turn before.
- The action queue returns an earlier action with an equal action hash when that action came from
  any step in `turnStepKeys`, as [actions](../../../architecture/core/actions.md#action-queue)
  describes. A call that passes no `turnStepKeys` matches its own step only.

The restart rule and the step-error limit:

- Every error a step throws on this harness is a step error, which
  [step endings](../../../architecture/core/tasks.md#step-endings) describes. A task fails at its
  third step error, the default limit of the tasks module, and the conversation never fails. A step
  error with `isFinal` is the one exception: it fails a task at once, under the retry rules.
- A step counts the `task.step_interrupted` records that name its step key. The first costs nothing.
  From the second on, when the newest of those records is newer than every `task.step_errored` of
  the step key, the step throws a step error with the reason `interrupted` before it does anything
  else. A step commit clears the count, because the next step has a new step key.
- A task therefore fails at the fourth interruption of one step when the step has no other error,
  and at the third death of its guest, because each death is a step error with the error `guest`.
- The conversation needs a stop of its own, because no step error fails it. When the last 3 requests
  of the conversation's turn each ended as `interrupted`, or as `failed` with the error `guest`, the
  step sends no request and throws a step error with the reason `requests_unanswered` that waits for
  you. A request that is still open when the step starts counts as unanswered, because the step can
  end it only as `interrupted`, and the step stores that end before it throws. The count starts
  again after that step error. The 3 is a default in the models config.

Request limits and spend:

- Every send has a `model.request_started` record, a compaction's and an aborted request's too.
- The limit is the task run's model call limit, which the sessions module holds as `modelCallLimit`.
  The conversation has none. The harness reads it without the `turn-limit` capability.
- A step whose turn already holds that many `model.request_started` records sends no request. It
  commits with `model.turn_ended` and the outcome `limit`, and its result names no limit, as on the
  Agent SDK harness. The task run's `turns` meter counts the turn once. No meter ends the task run
  on that turn.
- Without reported usage, the host records no usage on `model.message` or `model.request_ended` and
  adds nothing to the task's budget. The
  [model gateway](../../../architecture/policy/model-gateway.md#reply-charges) counts requests
  independently and can estimate a charge when a reply breaks off.
- nixie counts spend in 4 places, and the harness changes none of them:

  | Count                                | What it reads                                                            | On this harness                                                                   |
  | ------------------------------------ | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
  | the task run's budget, `onModelCall` | the usage of each model call, as it happens                              | the step calls it once when it stores a request's message or end that holds usage |
  | the task run's dollars meter         | `model.turn_ended`, `model.session_summarized`, `task.failed_turn_spent` | the same 3 records                                                                |
  | the spend page's count of turns      | each `model.turn_ended`                                                  | one for each turn, as today                                                       |
  | the model gateway                    | each request that passes it                                              | its own count, which the host never reads                                         |

- A step error carries one `task.failed_turn_spent` record, the record the dollars meter reads for a
  turn that failed, with the dollars of the turn's requests that no earlier such record counts. The
  turn's `model.turn_ended` then sums only the requests after the newest of those records, so the
  dollars meter counts each request once.

Retries, held by the host:

- The guest retries nothing. A request that the model API fails gives `model.request_ended` with the
  outcome `failed`, and the step throws a step error. The one exception is the error `overflow`,
  which the step answers with a compaction, under the overflow rules. The step error's delay is the
  only retry clock, whatever retry time the model API names, and it survives a restart.
- A refused credential, a quota, a billing or account refusal and a missing model are step errors
  that wait for you on the conversation, as
  [replies and the session point](../../../architecture/core/conversation-turns.md#replies-and-the-session-point)
  describes. On any other task the retry plan ignores that wait, so each counts toward the
  step-error limit, as it does today.
- A request that the model API refuses as the caller's fault ends with the error `invalid_request`,
  and its input is never sent again. The step throws a step error with `isFinal` and
  `isWaitingForOwner`. Its cause is the host's own sentence, and the provider's reason is erasable,
  as [records](records.md#constraints) says. `isFinal` fails a task that is not the conversation at
  once, and `isWaitingForOwner` makes the conversation wait for you.
- On every thread, a step whose input hashes to the `inputHash` of the thread's newest request that
  ended so throws the same step error and sends nothing. A host that dies between the refusal and
  the step error's commit therefore sends the refused input to no model again.
- A record whose images alone pass the profile's limit is the same kind of failure, found before any
  request: the first step that meets it throws a step error with the same 2 marks and the reason
  `images_over_limit`. Its cause tells you to send fewer or smaller images. The check runs before
  any compaction, because a summary cannot make those images fit.
- The step tells from the records alone that a record was refused: an `images_over_limit` step error
  names it. The step error's payload holds `refused`, the sequence of each record the step refused,
  as numbers the host writes outside the erasable fields. A later step then goes on with that
  record's images left out, each behind its marker, with a notice, so the thread never sticks on it.
  An inbox record holds such a message under the inbox rules above.
- An approved call's outcome whose images alone pass the limit takes the same refusal once, and a
  later step leaves its images out as it does a message's.
- Before it stores `model.request_started`, the step counts the request frame's bytes in UTF-8, with
  the widest request number in place of the one not stored yet. When they pass the 64 MiB the
  guest's decoder reads in one frame, the step sends nothing, stores no request and throws a step
  error with the same 2 marks and the reason `frame_over_limit`. Its cause is the host's own
  sentence, which names the frame's size and the limit and holds none of the input.

Messages that arrive while a step works:

- An inbox record that arrives during a step waits for the step's commit. The next step stores it as
  input before its request, so the model reads it between 2 rounds.
- An interrupt of the step aborts `StepInput.interrupt`, and the step keeps its lease. The host then
  sends the `abort` frame. The host waits up to 5 seconds for the frame that ends the request, then
  stores `model.request_ended` with the outcome `aborted`, with the usage that frame holds, or none.
  An `answer` frame that arrives after the abort ends the request the same way, and its message is
  dropped.
- When no frame ends the request within the 5 seconds, the host stops the guest, so no request of
  the old guest is still in flight.
- After the abort the step sends no request, and its result holds a `model.turn_ended` with the
  outcome `interrupted`. When an interrupt arrives during a tool round, the step finishes the round
  first. A turn whose stored message already ends it stays `finished`. On a task thread the step's
  result keeps the task ready with `isInterrupted` on the turn's record, as `buildCutResult` does
  today, so the next step sends a new request. On the conversation the task waits.
- A stop of the task aborts `StepInput.signal` and frees the step's lease in the transaction that
  writes `task.stopped`. The step sends the `abort` frame, stops its guest and stores nothing more.
  The step that runs after a restart recovers the turn under the rules after a kill.

A forget during a step:

- The `erasure.finished` record of a forget is the gate. Each write of a loop step, and each write
  of its calls with a call key, checks 2 things after its lease check, in its own transaction: an
  `erasure.finished` of a kind other than `expiry` newer than the step's claim, and a missing key on
  the thread's newest opening when the step read that opening with its text. An opening that a
  forget had shredded before the step read it passes, because the step opens a new transcript in its
  place.
- Once the gate trips, the step stores nothing more and ends held: one `task.step_interrupted` with
  `isHeld`, the task ready and the lease free, with no commit, no step error and no task run ending.
  The task runner and the conversation's runner check the gate again before each ending they write,
  so a step that fails after the gate trips stores no failure text, and a commit never hides an open
  request.
- A cleanup that the session guard runs for a forget aborts the step's signal, and the step ends
  held the same way.
- A held interruption counts nothing toward the restart rule.
- A transcript with a record that lost its key is not live. The next step opens a new transcript
  with the reason `forget`, writes the notice as [the records](./records.md#constraints) say, and
  stores the open request as `interrupted`.
- The step waits at most 5 seconds for a guest's stop, once for each guest, however many places stop
  it. The stop goes on after the wait, and the code that started the guest removes its sandbox. A
  guest that never stops then holds no cleanup and no later forget.
- A task has work while it has no opening, or no `model.turn_ended` after its newest opening. A step
  held after it wrote an opening therefore leaves the task with work.

Compaction and overflow:

- A step that starts a turn compacts first when the context of the newest `model.message` with usage
  after the transcript's opening record is at or past the threshold that
  [compaction](../../../architecture/core/conversation-turns.md#compaction) describes. Without
  reported usage since the opening, the step skips the threshold check. An overflow can still
  trigger compaction. The step first writes any opening record that
  [records](records.md#constraints) calls for, so it never compacts an invalidated transcript, and a
  summary always follows the opening of the transcript it sums up. The context is the count the
  model API gave for that request, so it holds the tokens of every image the request carried.
- To compact, the step sends one request with the purpose `compaction` and no tools. Its input is
  the transcript's system prompt and one user message that holds the transcript's messages as text
  inside blocks, then the compaction instruction.
- The step stores the compaction's `model.message`, its `model.session_summarized` and a
  `model.transcript_opened` with the reason `compaction` in one transaction.
- A step sends at most one compaction request, at the threshold or for an overflow.
- A request that fails with `overflow` is never sent again. A step that has not compacted compacts,
  inside the turn, and sends the request on the new transcript. That compaction's input holds the
  whole transcript, with each result of its newest assistant message cut to 2,000 characters.
- An overflow in a step that has already compacted, and an overflow of the compaction request
  itself, each throw a step error with the reason `overflow_after_compaction`, which waits for you.
- A compaction request that fails writes `model.compaction_failed`, as a failed compaction does
  today, and the client's notice reads that record.

## Designer's calls and assumptions

- **A task step is at most one answered turn request and its round.** The claim, the step key, the
  read cursor, the step error, the retry delay and the restart sweep then cover each round with no
  new machinery, and a message that arrives mid-turn reaches the model at the next round. One task
  step per turn was the other option, and it needed a second step key and retry clock inside the
  first.
- **A call reaches the tools in process.** The host holds the answer, so it calls the tool call
  steps itself, and the guest needs no tool route and no step token.
- **Recovery looks a call up and never runs it.** An intent with no result is a new ask, an allowed
  direct call or an allowed queued call, and the action hash on the intent finds the first and the
  third. Running a read-only tool again was the other option, and it needed the prepared facts of
  each call on the intent.
- **The first interruption of a step is free, and each later one is a step error.** A deploy that
  lands mid-turn then delays nothing, and the step-error limit stops a step that kills its process.
  A count of its own for interrupted requests was the other option.
- **A stop is a kill of the step.** A stop frees the step's lease in the transaction that writes
  `task.stopped`, so a step that ignores its abort still stores nothing, and the rules after a kill
  already settle what it left. Writing the request's end and the turn's end in the stop's
  transaction was one other option, and it puts model records in the tasks module. A stop that keeps
  the lease until the step commits was the other, and it lets a stopped step write.
- **Only the conversation stops at 3 unanswered requests.** Every other task already stops at the
  step-error limit, and in the spike the 2 rules met at a task's third request.
- **No spend count changes.** A turn's `model.turn_ended` holds its sum, and a step error holds what
  the turn spent so far, in the 2 records the dollars meter already reads. A mark on each request
  was the other option, and it changed 2 readers.
- **Assumes a step error can carry `task.failed_turn_spent` in its records.** `StepFailedError`
  holds records, and the step failure plan writes them with the `task.step_errored`. Before building
  the rule, the builder reads that path, and stops and reports when a step error drops its records.
- **The action queue's duplicate check matches every step of the turn.**
  [The spike](../../../../research/loop-harness-steps/results.md) kept a queued call to one action
  with that check, and queued a second 2 steps later with a check of one step, on a stand-in for the
  queue. A test on the real queue checks that one action exists after an equal call 2 steps later.
- **The kill points hold with the rounds walked by task steps.** The spike resumed at each of 11
  points, on a log table of its own and with no second holder. Before any role uses the harness, the
  builder runs the same points as crash tests on the real step, and one test with a stale holder.
  When one repeats a tool by nixie's own choice, the builder stops and reports it. A step runs the
  calls of one answer one at a time, so at most one call is running at 2 of the spike's
  [kill points](../../../../research/loop-harness-steps/results.md#kill-points): K6, where every
  intent is stored and no result is, and K8, where one result is stored and the other calls are not.
  The host has stopped the guest by K4, where the model's whole answer has arrived and no call has
  started, under the rules for one request at a time. K4 to K8 therefore kill only the host.
- **The host starts a guest for each request.** Outside a sandbox, the model read 0, 8,046 and 8,338
  cached tokens on successive requests in one turn during the spike. Check cache use again in a real
  sandbox.
- **A step compacts once.** A turn request that overflows on a transcript the step has just summed
  up holds an inbox too large for the window, which a second summary would not shrink. Compacting
  again was the other option.
- **An input record stops before a message whose images would pass the limit.** Each record's images
  then fit one request. One record for the whole unread batch was the other option, and it fails a
  batch of images that each fit.
- **An `images_over_limit` step error names each record it refused.** Dating the refusal by its
  step's start was the other option. A retried step keeps its key, so that rule read a message that
  arrived before the retry as refused, and sent it with no refusal of its own.
- **A refused request fails a task at once.** A step error with `isFinal` does that, as
  [tasks](../../../architecture/core/tasks.md#step-endings) describes. Without the mark, a task
  would run the same refusal to its step-error limit, because the retry plan honours a wait for you
  on the conversation only. A hold on the task for you was the other option, and it needed a new
  task state.

## Accepted risks

- **A direct tool finishes, the host dies before its result is stored, and the model reads that the
  outcome is unknown.** nixie never runs the call again by its own choice. The model may, and then
  writes a second note or searches again on a paid tool, as the scripted model did in the spike. You
  see 2 copies and can forget one, and the budget shows a second charge. The action queue's unknown
  outcome covers every tool with an effect outside nixie.
- **If a request ends without reported usage, the host adds nothing to the task's budget.** This can
  happen if the host stops mid-request. A task's budget can therefore run a little past its number.
  You see the request in the provider's own usage, and the provider's limit on the key, the plan or
  the card caps the overrun.
- **A frame past the guest's limit stops the thread until you forget the large input.** No later
  step leaves text out, so each step that meets it throws `frame_over_limit` again. It reaches you
  as a conversation that waits, or a task that fails, with a cause that names the size. You put it
  right by forgetting the message that holds the text, which opens a new transcript.
- **An opening record inside a turn makes the model start the turn's work again.** A forget, the
  expiry age or an overflow can trigger a new opening mid-turn. The model may ask for another direct
  write even though the host reuses each stored result. If you find two copies, you can forget one.

## Builder decides

- The wording of the interruption result and of each step error's cause.
- Where the fault points at each commit inside a step sit, and their names.
- The name of the config key for the limit of 3 unanswered requests.

## Out of scope

- The `call` role. The call runner answers the speech layer, collects replies and hangs up at the
  end of each task step, and a turn here spans steps. A call stays on an older harness until a
  design moves those 3 to the end of the turn, in
  [Linear](https://linear.app/zgeoff/issue/GEO-2986), and the swap waits for it.
- The swap, which removes `isKept` from the contract and the client's "not sent" marking with it.
  From then on, a harness never throws a reply away.
