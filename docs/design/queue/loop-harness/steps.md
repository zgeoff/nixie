# Steps of the loop harness

- **Status:** draft
- **Work item:** [the design of the thin-loop harness](https://linear.app/zgeoff/issue/GEO-2978)
- **Decision records:** [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)

This part is for the builder of a task step and its recovery, parts 2 and 4 of the
[build order](README.md#readiness), and for the owner, who settles its 2 open questions.

A task step on this harness sends at most one turn request that a model answers, and runs the tool
calls of that answer. Before it, the step sends at most one compaction request. The step stores each
record as it happens, under its lease. Its commit stores no part of the round: it moves the read
cursor, and it ends the turn when the turn is over. A step that starts after a kill reads the thread
and goes on from the last stored record, before it starts any guest.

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
//   { outcome: 'limit' } at the request limit, { outcome: 'interrupted' } for a stop of the task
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
function settleOpenCall(called: CalledRecord, run: ToolRun): Promise<void>;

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
  of a request, the end of a request, each `tool_called`, and each `tool_result` with its input
  record. A call that the recorder refuses, caps or denies is the one exception: its `tool_called`
  and its `tool_result` share one transaction, as today.
- The host stores `model.request_started` before it sends the request frame, and stores
  `model.message` before it runs any call of that message.
- The transaction that stores a `model.message` with text writes its `model.reply` too, with
  `isKept: true` in its payload, to mark that the reply stands whatever becomes of its step. A
  compaction's message is the one exception: it writes no reply.
- A message whose `stop` is `output_cap` or `refusal` holds no call, because the adapter drops a
  call from such an answer. The message ends the turn as an `end` message does, and its reply shows
  what the model wrote.

Where a step meets the records and results that exist:

- The loop step takes the place of `runInboxStep` inside `runConversationStep`. Everything that
  function does around it stays: the inbox records a reply already answered, the wait notices
  already told, an approved call that keeps the task ready, and the cut of a task's turn.
- The step returns the `StepResult` that `buildStepResult` returns today. Its `next` is `continue`
  while the turn goes on, and `wait` when `pickTurnEnd` gives an end. Its `acknowledged` names the
  inbox sequences that the step's input records name, and its `sessionBoundary` is null.
- The commit's own check, `pickNextState`, makes the task `ready` after a `wait` when unread input
  waits. A message that arrives during a turn's last round therefore starts the next turn.
- `pickStepState` reads no further back than the last step commit, so it never says a turn is over.
  `pickTurnEnd` alone says whether a commit ends the turn.
- When `pickTurnEnd` gives an end, a stop of the task included, the step's result holds one
  `model.turn_ended` record. No step writes that record in a transaction of its own. The record is
  filled as `buildStepResult` fills it today, with these values from the turn's records:

  | Field                                    | What it holds on this harness                                              |
  | ---------------------------------------- | -------------------------------------------------------------------------- |
  | `outcome`, `isSilent`                    | what `pickTurnEnd` gives                                                   |
  | `stopReason`                             | the `stop` of the turn's last `model.message`, or null                     |
  | `turns`                                  | the turn's `model.request_started` records, which the request limit counts |
  | the 4 token sums, `dollars`              | the usage of each `model.message` and `model.request_ended` of the turn    |
  | `contextSize`, `contextWindow`           | the context of the turn's last `model.message`, and the profile's window   |
  | `sessionImageBytes`, `sessionImageCount` | 0, because no session holds images                                         |
  | the memory and notice marks              | the `marks` of the turn's inbox input records, as the inbox rules say      |

- A result that ends the turn, such as the one `turn.end_silently` returns, has `endsTurn` in its
  input record's payload, so a step that starts after a kill still ends the turn.

Before a request, a step does these in order:

1. It applies the restart rule.
2. It ends an open request as `interrupted`, or settles an open round, as the rules after a kill
   say. A step that settles a round commits and sends no request, so a result never lands after an
   opening record that is newer than its message.
3. It reads the unread inbox. When the images of its newest record alone pass the profile's limit,
   it throws `images_over_limit` and sends nothing, a compaction request included.
4. It throws the `invalid_request` step error when the input it would send matches a refused one, as
   the retry rules say.
5. It writes an opening record when a case in [records](records.md#constraints) asks for one, and it
   compacts when the threshold asks for it. It then removes the keys of the transcript records
   before the newest opening.
6. It stores the inbox as input.
7. It writes an `images` record and its notice when the input's images pass the profile's limit, as
   [records](records.md#constraints) says.
8. It builds the input, stores `model.request_started` and sends the request frame.

The step applies the request limits before every `model.request_started` it stores: a turn's, a
compaction's, and the replacement of an aborted request. A request over the limit is never sent.

The inbox:

- The turn's cursor is the read cursor of the `task.step_committed` that the last `model.turn_ended`
  was written with. The step stores as one `model.input_added` record every inbox record that is
  past that cursor and that no input record of the transcript names. The record's `read` names each
  of them.
- The step renders that record as the older step renders a turn's input: `readTurnContext` reads the
  turn's memory, `renderTurnPreamble` renders the preamble, and `pickWaitTelling` picks the wait
  notices to tell. The record's payload holds the result as `marks`: the memory the preamble named,
  how far recall and memory notes reached, and the wait notices told.
- A `model.turn_ended` takes `pinnedCore` from the turn's first inbox input, the highest of each
  mark, and every retrieved memory and told notice of the turn's inbox inputs.
- A step that runs again after a kill therefore adds no message twice. A transcript that opens
  inside a turn gets the turn's messages once, word for word, whether or not a step commit has moved
  the cursor past them.
- A step builds an opening record as of that same cursor, so the opening's recent turns hold none of
  those messages.

One request at a time:

- The `request` number of a frame is the sequence of its `model.request_started`. A thread has at
  most one open request: a `model.request_started` that no `model.message` and no
  `model.request_ended` names.
- The host takes an `answer` or a `failed` frame only when its `request` is the request that the
  running step sent. It drops any other frame and writes a log line.
- The transaction that stores a request's end checks the running step's lease, then that the request
  is still open. A request therefore ends once. The request's own step key and generation play no
  part, because a reclaim raises the lease's generation and the new holder has to end the old
  request.
- The host reads frames only from the guest process that the running step started, so a guest that
  outlives its step reaches no record.

After a kill of the guest or the host:

- A step reads the thread and calls `pickStepState` before it starts a guest.
- When the guest's channel closes with no answer to a request, the step stores `model.request_ended`
  with the outcome `failed` and the error `guest`, and throws a step error.
- For `needs_commit`, the step commits and sends no request.
- For `open_round`, the step settles each call that has no result, in call order, and then commits.
  It sends no request.
- A call with no intent runs through the tool call steps as a new call. When its message has lost
  its key, as after a forget, the step drops the call, because nothing ran for it.
- A call with an intent and no result goes to `settleOpenCall`, which stores the first result that
  fits:

  | What `settleOpenCall` finds                                     | The result it stores                                                                                  |
  | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
  | `queue.readRepeat` gives an action for the intent's action hash | that action's status, as a repeated call gets today                                                   |
  | an open proposal holds the intent's action hash                 | the ask that names the proposal, as a repeated ask gets today                                         |
  | neither, or the intent holds no action hash                     | an error: "This call was interrupted, and nixie does not know whether it ran. Check before you call." |

- The host renders the "outcome unknown" result as it renders every message it writes: in a labelled
  block with an ID from `mintBlockID`, stored once in the record. A request that ended as
  `interrupted` or `aborted` adds no notice, because no part of it reached the transcript.
- nixie therefore never runs a call again by its own choice.
- For `needs_request` with an open request, the step stores `model.request_ended` with the outcome
  `interrupted` and an estimate of its usage, then goes on to a new request. It does so whichever
  step, holder and lease generation started the request, so a reclaimed step never waits on a
  request that no guest will answer.

Queued actions across a turn:

- The step passes `turnStepKeys` with every call: the step key of each `task.step_committed` since
  the last `model.turn_ended`, and its own.
- The action queue returns an earlier action with an equal action hash when that action came from
  any step in `turnStepKeys`, where today it asks for the same step. An equal call in a later round
  of one turn therefore queues nothing, as it does today inside one step.

The restart rule and the step-error limit:

- Every error a step throws on this harness is a step error, which
  [step endings](../../../architecture/core/tasks.md#step-endings) describes. A task fails at its
  third step error, the default limit of the tasks module, and the conversation never fails.
- A step counts the `task.step_interrupted` records that name its step key. The first costs nothing:
  the step goes on at once.
- From the second on, when the newest of those records is newer than every `task.step_errored` of
  the step key, the step throws a step error with the reason `interrupted` before it does anything
  else.
- A task therefore fails at the fourth interruption of one step when the step has no other error,
  and at the third death of its guest, because each death is a step error with the error `guest`.
- A step commit clears the count, because the next step has a new step key.
- The conversation needs a stop of its own, because no step error fails it. When the last 3 requests
  of the conversation's turn each ended as `interrupted`, or as `failed` with the error `guest`, the
  step sends no request. It throws a step error with the reason `requests_unanswered` that waits for
  you, so a conversation stops paying for requests that never answer. The count starts again after
  that step error. The 3 is a default in the models config. No other task has this rule.

Request limits and spend:

- Every send has a `model.request_started` record, a compaction's and an aborted request's too.
- The limit is the task run's model call limit, which the sessions module holds as `modelCallLimit`.
  The conversation has none. The harness reads it without the `turn-limit` capability that gates it
  on the 2 older harnesses.
- A step whose turn already holds that many `model.request_started` records sends no request. It
  commits with `model.turn_ended` and the outcome `limit`, so every stored call keeps its result,
  and its result's `run.limit` names the `turns` meter, as today.
- A `model.request_ended` whose guest reported no usage holds an estimate, marked `isEstimated`: the
  input tokens of the transcript's last answered request, or 2 tokens for each 5 of `inputBytes`
  when it has none, and no output tokens. The provider package adds text and tools of its own, so 1
  token for each 4 bytes read 36% low on both of the spike's samples. A request whose frame never
  left holds the estimate too, because the host cannot tell it from one that a kill cut.
- nixie counts spend in 4 places, and the harness changes none of them:

  | Count                                | What it reads                                                            | On this harness                                                  |
  | ------------------------------------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------- |
  | the task run's budget, `onModelCall` | the usage of each model call, as it happens                              | the step calls it once when it stores a request's message or end |
  | the task run's dollars meter         | `model.turn_ended`, `model.session_summarized`, `task.failed_turn_spent` | the same 3 records                                               |
  | the spend page's count of turns      | each `model.turn_ended`                                                  | one for each turn, as today                                      |
  | the model gateway                    | each request that passes it                                              | its own count, which the host never reads                        |

- A step error carries one `task.failed_turn_spent` record, the record the dollars meter reads for a
  turn that failed, with the dollars of the turn's requests that no earlier such record counts. The
  turn's `model.turn_ended` then sums only the requests after the newest of those records, so the
  dollars meter counts each request once.

Retries, held by the host:

- The guest retries nothing. A request that the model API fails gives `model.request_ended` with the
  outcome `failed`, and the step throws a step error. The one exception is the error `overflow`,
  which the step answers with a compaction, as the overflow rules say. The step error's retry time
  is the only retry clock, and it survives a restart.
- The step error waits its own delay, whatever retry time the model API names.
- A refused credential, a quota, a billing or account refusal and a missing model are step errors
  that wait for you on the conversation, as
  [replies and the session point](../../../architecture/core/conversation-turns.md#replies-and-the-session-point)
  describes. On any other task the retry plan ignores that wait, so each counts toward the
  step-error limit, as it does today.
- A request that the model API refuses as the caller's fault ends with the error `invalid_request`,
  and its input is never sent again. The step throws a step error with `isFinal` and
  `isWaitingForOwner`, whose cause is the provider's reason. `isFinal` fails a task that is not the
  conversation at once, and `isWaitingForOwner` makes the conversation wait for you.
- On every thread, a step whose input hashes to the `inputHash` of the thread's newest request that
  ended so throws the same step error and sends nothing. A host that dies between the refusal and
  the step error's commit therefore sends the refused input to no model again.
- An inbox record whose images alone pass the profile's limit is the same kind of failure, found
  before any request: the step throws a step error with the same 2 marks and the reason
  `images_over_limit`. Its cause tells you to send fewer or smaller images. The check runs before
  any compaction, because a summary cannot make those images fit.

Messages that arrive while a step works:

- An inbox record that arrives during a step waits for the step's commit, which sets the task
  `ready`. The next step stores it as input before its request, so the model reads it between 2
  rounds.
- A record that today cuts a model call aborts `StepInput.interrupt`, under the rule in
  `isStepTurnCut`, and the host then sends the `abort` frame. The host waits up to 5 seconds for the
  frame that ends the request, then stores `model.request_ended` with the outcome `aborted`, with
  the usage that frame holds or an estimate. An `answer` frame that arrives after the abort ends the
  request the same way, and its message is dropped.
- When no frame ends the request within the 5 seconds, the host stops the guest and starts a new one
  for the next request, so no request of the old guest is still in flight.
- After the abort, the step stores the record as input, applies the request limits, and sends a new
  request in the same step.
- A stop of the task aborts `StepInput.signal`. The step aborts the request the same way, and
  returns a result whose `model.turn_ended` holds the outcome `interrupted`.

Compaction and overflow:

- A step that starts a turn compacts first when the newest `model.message` after the transcript's
  opening record holds a context at or past the threshold that
  [compaction](../../../architecture/core/conversation-turns.md#compaction) describes. A transcript
  with no answer since its opening never compacts. The context is the count the model API gave for
  that request, so it holds the tokens of every image the request carried.
- To compact, the step sends one request with the purpose `compaction` and no tools. Its input is
  the transcript's system prompt and one user message that holds the transcript's messages as text
  inside blocks, then the compaction instruction.
- The step stores the compaction's `model.message`, its `model.session_summarized` and a
  `model.transcript_opened` with the reason `compaction` in one transaction.
- A request that fails with `overflow` is never sent again. The step compacts once, inside the turn,
  and sends the request on the new transcript.
- The input of a compaction after an overflow holds the whole transcript, with each result of its
  newest assistant message cut to 2,000 characters. The input up to that message fitted the window,
  so the compaction's input stays near it.
- A second overflow in one step, the compaction's own included, throws a step error with the reason
  `overflow_after_compaction`, which waits for you.

## Designer's calls and assumptions

- **A task step is at most one answered turn request and its round.** The claim, the step key, the
  read cursor, the step error, the retry delay and the restart sweep then cover each round with no
  new machinery, and a message that arrives mid-turn reaches the model at the next round. One task
  step per turn, with a commit of its own for each round, was the other option. It needed a second
  step key and a second retry clock inside the first.
- **A call reaches the tools in process.** The host holds the answer, so it calls the tool call
  steps itself, and the guest needs no tool route and no step token.
- **Recovery looks a call up and never runs it.** The call recorder stores a refused, capped or
  denied call's result with its intent, so an intent with no result is a new ask, an allowed direct
  call or an allowed queued call. The action hash on the intent finds the first and the third.
  Running a read-only tool again from a stored decision was the other option, and it needed the
  prepared facts of each call on the intent.
- **The first interruption of a step is free, and each later one is a step error.** A deploy that
  lands mid-turn then delays nothing, and the step-error limit stops a step that kills its process.
  A count of its own for interrupted requests was the other option.
- **Only the conversation stops at 3 unanswered requests.** Every other task already stops at the
  step-error limit, and in the spike the 2 rules met at a task's third request.
- **No spend count changes.** A turn's `model.turn_ended` holds its sum, and a step error holds what
  the turn spent so far, in the 2 records the dollars meter already reads. A mark on each request
  was the other option, and it changed 2 readers.
- **Assumes a step error can carry `task.failed_turn_spent` in its records, and that a stop's commit
  takes the records of the step's result.** Before building either rule, the builder reads where
  that record is written today and how `runTaskStep` commits after a stop. When a stop's commit
  drops the result's records, the builder stops and reports it.
- **The action queue's duplicate check has to match every step of the turn.**
  [The spike](../../../../research/loop-harness-steps/results.md) kept a queued call to one action
  with that check, and queued a second 2 steps later with the check of one step that
  [actions](../../../architecture/core/actions.md#action-queue) describes, on a stand-in for the
  queue. Before building `settleOpenCall`, the builder kills a step between a queued call's
  `tool_called` and its `tool_result` on the real queue, and checks that one action exists after an
  equal call 2 steps later. When a second action appears, the builder stops and reports it.
- **The kill points hold with the rounds walked by task steps.** The spike resumed after a kill of
  the guest or the host at each of 11 points, with a new guest process for each step, on a log table
  of its own and with no second holder. Before any role uses the harness, the builder runs the same
  points as crash tests on the real step, and one test with a stale holder. When one repeats a tool
  by nixie's own choice, the builder stops and reports it.
- **A new guest process per step keeps the prompt cache.** The spike read 0, 8,046 and 8,338 cached
  tokens on the 3 requests of one turn, outside a sandbox. The builder checks the same on the first
  turn in a real sandbox. When the cache misses, the builder keeps one guest for the steps of a
  turn.
- **A refused request fails a task at once.** The retry plan honours a wait for you on the
  conversation only, so a task would run the same refusal to its step-error limit. A hold on the
  task for you was the other option, and it needed a new task state.

## Accepted risks

- **A direct tool finishes, the host dies before its result is stored, and the model reads that the
  outcome is unknown.** It reaches the model, which may write a second note or memory, or search
  again on a paid tool, as the scripted model did in the spike. You see 2 copies and can forget one,
  and the budget shows a second charge. The action queue's unknown outcome covers every tool with an
  effect outside nixie.
- **A request that a kill cuts is counted by an estimate, and so is one whose frame never left.** It
  reaches the spend count of a deployment with no gateway, which can read above the bill by one
  request, or below it by part of one. With a gateway, the gateway counts it.
- **An opening record inside a turn makes the model start the turn's work again.** A forget, the
  expiry age or an overflow in the middle of a turn does it. It reaches the model, which may repeat
  a direct write, and you see 2 copies. A turn that runs again does the same today.

## Builder decides

- Whether one guest process serves several steps of a turn.
- The wording of the interruption result and of each step error's cause.
- Where the fault points at each commit inside a step sit, and their names.
- The name of the config key for the limit of 3 unanswered requests.

## Out of scope

- The `call` role. The call runner answers the speech layer, collects replies and hangs up at the
  end of each task step, and a turn here spans steps. Those 3 move to the end of the turn in a
  design of their own, and a call stays on an older harness until then. The swap waits for it.
  [GEO-2978](https://linear.app/zgeoff/issue/GEO-2978)
- A change to the compaction instruction, the threshold or the summary record.

## Open questions

- **For the owner: does the published contract gain `isKept`?** The client marks a reply in a failed
  step as voided, and on this harness the next step goes on from that reply. The field joins the API
  contract that each release publishes. Having the server leave such a reply out of its failed step,
  with no contract change, is the other option. The lean is the field. Until then the reply's
  payload holds `isKept`, the API and the client ignore it, and such a reply shows as voided, which
  no release build may ship. [GEO-2978](https://linear.app/zgeoff/issue/GEO-2978)
- **For the owner: how do deferred tools reach this harness?** The older harnesses let the model
  load a group of tools with a search. The lean is to send every tool of the task run's tool list in
  each request at first, inside the cached prefix, and to design a search when a measurement shows
  the list costs too much. Until then the harness sends every tool.
  [GEO-2978](https://linear.app/zgeoff/issue/GEO-2978)
