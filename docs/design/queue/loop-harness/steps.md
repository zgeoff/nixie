# Steps of the loop harness

- **Status:** draft
- **Work item:** [the design of the thin-loop harness](https://linear.app/zgeoff/issue/GEO-2978)
- **Decision records:** [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)

A task step on this harness sends at most one model request that gets an answer, and runs the tool
calls of that answer. The step stores each record as it happens, under its lease. Its commit stores
no part of the round: it moves the read cursor, and it ends the turn when the turn is over. A step
that starts after a kill reads the thread and goes on from the last stored record, before it starts
any guest.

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

## Constraints

Records inside a step:

- A step commits each of these in a transaction of its own, which first checks the step's lease with
  `readLeasedStepHop`, as [records](records.md#constraints) describes: the input it adds, the start
  of a request, the end of a request, each `tool_called`, and each `tool_result` with its input
  record.
- The host stores `model.request_started` before it sends the request frame, and stores
  `model.message` before it runs any call of that message.
- The transaction that stores a `model.message` with text writes its `model.reply` too, with
  `isKept: true` in its payload, to mark that the reply stands whatever becomes of its step. A
  compaction's message is the one exception: it writes no reply.
- The step commit writes `task.step_committed` with the read cursor past each inbox record that an
  input record of the step names, and nothing else of the round. The step key makes a second commit
  of the step fail, as it does today.
- The next state is `ready` when the message calls a tool or unread input waits, and `waiting`
  otherwise.
- The commit of a step whose message calls no tool also writes `model.turn_ended`, with the sum of
  the turn's usage, so the task run limits read what they read today. On this harness the record
  holds `isCountedByRequest: true` in its payload.
- A result that ends the turn, such as the one `turn.end_silently` returns, makes the step commit
  with `model.turn_ended` and the next state `waiting`, and the step sends no further request.
- A message whose `stop` is `output_cap` or `refusal` holds no call, because the adapter drops a
  call from such an answer. The message ends the turn as an `end` message does, and its reply shows
  what the model wrote.

Before a request, a step does these in order:

1. It applies the restart rule.
2. It ends an open request as `interrupted`, or settles an open round, as the rules after a kill
   say. A step that settles a round commits and sends no request, so a result never lands after an
   opening record that is newer than its message.
3. It writes an opening record when a case in [records](records.md#constraints) asks for one, and it
   compacts when the threshold asks for it. It then removes the keys of the transcript records
   before the newest opening.
4. It stores the inbox as input.
5. It writes an `images` record when the input's images pass the profile's limit, as
   [records](records.md#constraints) says.
6. It builds the input, stores `model.request_started` and sends the request frame.

The step applies the request limits before every `model.request_started` it stores: a turn's, a
compaction's, and the replacement of an aborted request. A request over the limit is never sent.

The inbox:

- The step stores as one `model.input_added` record every inbox record that is past the read cursor
  of the last `model.turn_ended` and that no input record of the transcript names. The record's
  `read` names each of them.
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

- nixie therefore never runs a call again by its own choice. A call that finished before the host
  stored its result reads to the model as outcome unknown, and the model decides whether to call
  again.
- For `needs_request` with an open request, the step stores `model.request_ended` with the outcome
  `interrupted` and an estimate of its usage, then goes on to a new request. It does so whichever
  step, holder and lease generation started the request, so a reclaimed step never waits on a
  request that no guest will answer.
- A step never sends a request while a call of a stored message has no result.

Queued actions across a turn:

- The step passes `turnStepKeys` with every call: the step key of each `task.step_committed` since
  the last `model.turn_ended`, and its own.
- The action queue returns an earlier action with an equal action hash when that action came from
  any step in `turnStepKeys`, where today it asks for the same step. An equal call in a later round
  of one turn therefore queues nothing, as it does today inside one step.

The restart rule:

- A step counts the `task.step_interrupted` records that name its step key. The first costs nothing:
  the step goes on at once.
- From the second on, when the newest of those records is newer than every `task.step_errored` of
  the step key, the step throws a step error with the reason `interrupted` before it does anything
  else. The task then waits its retry delay and counts the error, as
  [step endings](../../../architecture/core/tasks.md#step-endings) describes for every step error.
- A task therefore fails at the fourth interruption of one step.
- A step commit clears the count, because the next step has a new step key.

Request limits and the spend count:

- Every send has a `model.request_started` record, a compaction's and an aborted request's too.
- The limit is the task run's model call limit, which the sessions module holds as `modelCallLimit`.
  The conversation has none. The harness reads it without the `turn-limit` capability that gates it
  on the 2 older harnesses.
- A step whose turn already holds that many `model.request_started` records sends no request. It
  commits with `model.turn_ended` and the outcome `limit`, so every stored call keeps its result.
- When the turn's last 3 requests each ended as `interrupted`, or as `failed` with the error
  `guest`, the step sends no request. It throws a step error with the reason `requests_unanswered`
  that waits for you, so a conversation stops paying for requests that never answer. The count
  starts again after a step error with that reason. The 3 is a default in the models config.
- A `model.request_ended` whose guest reported no usage holds an estimate: the input tokens of the
  transcript's last answered request, or 1 token for each 4 of `inputBytes` when it has none, and no
  output tokens.
- The spend count adds the usage of each `model.message` and each `model.request_ended` when the
  record is stored. It skips the sum on a `model.turn_ended` that holds `isCountedByRequest`, so it
  counts each request once, whatever becomes of its turn.

Retries, held by the host:

- The guest retries nothing. A request that the model API fails gives `model.request_ended` with the
  outcome `failed`, and the step throws a step error. The one exception is the error `overflow`,
  which the step answers with a compaction, as the overflow rules say. The step error's retry time
  is the only retry clock, and it survives a restart.
- The step error waits its own delay, whatever retry time the model API names.
- A refused credential, a quota, a billing or account refusal and a missing model wait for you, as
  [replies and the session point](../../../architecture/core/conversation-turns.md#replies-and-the-session-point)
  describes.

Messages that arrive while a step works:

- An inbox record that arrives during a step waits for the step's commit, which sets the task
  `ready`. The next step stores it as input before its request, so the model reads it between 2
  rounds.
- A record that today cuts a model call makes the host send the `abort` frame. The host waits up to
  5 seconds for the frame that ends the request, then stores `model.request_ended` with the outcome
  `aborted`, with the usage that frame holds or an estimate. An `answer` frame that arrives after
  the abort ends the request the same way, and its message is dropped.
- When no frame ends the request within the 5 seconds, the host stops the guest and starts a new one
  for the next request, so no request of the old guest is still in flight.
- After the abort, the step stores the record as input, applies the request limits, and sends a new
  request in the same step.
- A stop of the task aborts the request the same way, and the step commits with `model.turn_ended`
  and the outcome `interrupted`.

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

- **A task step is at most one answered request and its round.** The claim, the step key, the read
  cursor, the step error, the retry delay and the restart sweep then cover each round with no new
  machinery, and a message that arrives mid-turn reaches the model at the next round. One task step
  per turn, with a commit of its own for each round, was the other option. It needed a second step
  key and a second retry clock inside the first.
- **A call reaches the tools in process.** The host holds the answer, so it calls the tool call
  steps itself, and the guest needs no tool route and no step token. A guest that calls the tool
  endpoint, as today, would store the intent after a frame crossed back.
- **Recovery looks a call up and never runs it.** The call recorder stores a refused, capped or
  denied call's result with its intent, so an intent with no result is a new ask, an allowed direct
  call or an allowed queued call. The action hash on the intent finds the first and the third.
  Running a read-only tool again from a stored decision was the other option, and it needed the
  prepared facts of each call on the intent.
- **The first interruption of a step is free, and each later one is a step error.** A deploy that
  lands mid-turn then delays nothing, and a step that kills its process stops after 4 tries. The
  spike failed the turn at 5 interrupted requests on a count of its own. Reusing the step error
  keeps one count and one delay.
- **The spend count reads each request.** A turn that fails never writes `model.turn_ended`, so a
  count that reads only that record misses what the turn paid for.
- **Assumes the action queue returns the earlier action for an equal action hash from a step it is
  asked about.** [Actions](../../../architecture/core/actions.md#action-queue) says so for one step.
  No spike ran a queued tool twice. Before building `settleOpenCall`, the builder kills a step
  between a queued call's `tool_called` and its `tool_result`, and checks that one action exists
  after the step runs again and after an equal call in the turn's next round. When a second action
  appears, the builder stops and reports it, because the fix belongs to the queue.
- **Assumes the spike's kill results hold with the rounds walked by task steps.** The spike kept the
  rounds in the guest and committed each on a table of its own, so its 11 kill points carry over by
  argument: the same records commit in the same order before the same effects. Before any role uses
  the harness, the builder runs the 11 kill points as crash tests on the real step. When one repeats
  a tool, the builder stops and reports it.
- **Assumes a new guest process per step keeps the prompt cache.** The spike read 8,047 and 8,406
  cached tokens on the second and third requests of one turn with a process per step, in one sample.
  The builder checks the same on the first turn in a real sandbox, before building anything else on
  the step. When the cache misses, the builder keeps one guest for the steps of a turn.

## Accepted risks

- **A direct tool finishes, the host dies before its result is stored, and the model reads that the
  outcome is unknown.** It reaches the model, which may write a second note or memory, or search
  again on a paid tool. You see 2 copies and can forget one, and the budget shows a second charge.
  The action queue's unknown outcome covers every tool with an effect outside nixie.
- **A request that a kill cuts is counted by an estimate.** It reaches the spend count of a
  deployment with no gateway, which can read above or below the bill by part of one request. With a
  gateway, the gateway counts it.
- **An opening record inside a turn makes the model start the turn's work again.** A forget, the
  expiry age or an overflow in the middle of a turn does it. It reaches the model, which may repeat
  a direct write, and you see 2 copies. A turn that runs again does the same today.

## Builder decides

- Whether one guest process serves several steps of a turn.
- The wording of the interruption result and of each step error's cause.
- Where the fault points at each commit inside a step sit, and their names.
- The name of the config key for the limit of 3 unanswered requests.

## Out of scope

- A limit on a step of the 2 older harnesses that kills its process. Their gap stays until the swap.
- A change to the compaction instruction, the threshold or the summary record.

## Open questions

- **For the owner: does the published contract gain `isKept`?** The client marks a reply in a failed
  step as voided, and on this harness the model's transcript keeps that reply. The field joins the
  API contract that each release publishes, and it matters only while 3 harnesses stand. Having the
  server leave such a reply out of its failed step, with no contract change, is the other option.
  The lean is the field. Today a step that fails runs its turn again and writes a new reply, so the
  voided mark is true. On this harness the next step goes on from the kept reply, and the mark would
  stay on a reply that the turn still stands on. Until then the reply's payload holds `isKept`, the
  API and the client ignore it, and such a reply shows as voided, which no release build may ship.
  [GEO-2978](https://linear.app/zgeoff/issue/GEO-2978)
- **For the owner: how do deferred tools reach this harness?** The older harnesses let the model
  load a group of tools with a search. The lean is to send every tool of the task run's tool list in
  each request at first, inside the cached prefix, and to design a search when a measurement shows
  the list costs too much. Until then the harness sends every tool.
  [GEO-2978](https://linear.app/zgeoff/issue/GEO-2978)
- **For a measurement: how many tokens does a cut request cost against the gateway's count?** Until
  then a cut request with no usage holds the estimate above.
  [GEO-2979](https://linear.app/zgeoff/issue/GEO-2979)
