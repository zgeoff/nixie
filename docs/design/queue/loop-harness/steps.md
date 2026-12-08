# Steps of the loop harness

- **Status:** draft
- **Work item:** [the design of the thin-loop harness](https://linear.app/zgeoff/issue/GEO-2978)
- **Decision records:** [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)

A task step on this harness is one answered model request and the tool calls of its answer. The step
stores each record as it happens, under its lease, and its commit only marks the round as finished.
A step that starts after a kill reads the thread and goes on from the last stored record, before it
starts any guest.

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
//   or { kind: 'needs_request', openRequest: 4810 | null, interruptions: 1 }
//   or { kind: 'needs_commit', message: 4812 }
```

```ts
// sessions module
type StepState =
  | { kind: 'open_round'; message: number; calls: CallState[] }
  | { kind: 'needs_commit'; message: number }
  | { kind: 'needs_request'; openRequest: number | null; interruptions: number };

interface CallState {
  callKey: string;
  intent: number | null; // the sequence of its tool_called
  result: number | null; // the sequence of its tool_result
}

// what a step does with a call that has an intent and no result
type Repeat = 'run_again' | 'ask_the_queue' | 'report_interrupted';

function pickRepeat(tool: ToolDefinition): Repeat; // tools module owns ToolDefinition
```

```ts
// tools module. Settles a call whose tool_called record exists: it writes no second call record
// and decides policy from the stored decision.
function settleToolCall(called: CalledRecord, repeat: Repeat): Promise<CallToolResult>;
```

## Constraints

Records inside a step:

- A step commits each of these in a transaction of its own, which checks the step's lease first: the
  input it adds, the start of a request, the answer, each `tool_called`, and each `tool_result` with
  its input record.
- The host stores `model.request_started` before it sends the request frame, and stores
  `model.message` before it runs any call of that message.
- The transaction that stores a `model.message` with text writes its `model.reply` too, so a reply
  is never voided for a lost attempt on this harness.
- The step commit writes `task.step_committed` with the read cursor past each inbox record that an
  input record of the step names, and nothing else of the round. The step key makes a second commit
  of the step fail, as it does today.
- The next state is `ready` when the message calls a tool or unread input waits, and `waiting`
  otherwise.
- The commit of a step whose message calls no tool also writes `model.turn_ended`, with the sum of
  the turn's usage, so the task run limits and the compaction threshold read what they read today.
- A step whose turn already holds `limits.modelCalls` answered requests sends no request. It commits
  with `model.turn_ended` and the outcome `limit`, so every stored call keeps its result.
- A result that ends the turn, such as the one `turn.end_silently` returns, makes the step commit
  with `model.turn_ended` and the next state `waiting`, and the step sends no further request.
- The API reports a reply of this harness as sent whatever errors or interruptions its step had,
  because the step keeps the reply when it goes on. The client's "Not sent" label then marks only a
  voided reply.

After a kill of the guest or the host:

- A step reads the thread and calls `pickStepState` before it starts a guest.
- When the guest's channel closes with no answer to a request, the step stores `model.request_ended`
  with the outcome `failed` and the error `guest`, and throws a step error. A guest that dies on
  every request therefore meets the step error's delay and its limit of 3.
- For `needs_commit`, the step commits and sends no request.
- For `open_round`, the step settles each call that has no result, in call order, and then commits.
  It sends no request.
- A call with no intent runs through the tool call steps as a new call.
- A call with an intent and no result follows `pickRepeat`:

  | The tool                                    | `pickRepeat`         | What the step does                                                                             |
  | ------------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------- |
  | queued as an action                         | `ask_the_queue`      | asks the action queue with the stored action hash, which queues the call when it holds none    |
  | direct, unpaid, with only `read` or `fetch` | `run_again`          | runs the tool again under the stored decision                                                  |
  | every other direct tool                     | `report_interrupted` | stores an error result: "This call was interrupted, and nixie does not know whether it ended." |

- For `needs_request` with an open request, the step stores `model.request_ended` with the outcome
  `interrupted`, then goes on to a new request.
- A step never sends a request while a call of a stored message has no result.

The restart rule:

- A step counts the `task.step_interrupted` records that name its step key. The first costs nothing:
  the step goes on at once.
- From the second on, when the newest of those records is newer than every `task.step_errored` of
  the step key, the step throws a step error with the reason `interrupted` before it does anything
  else. The task then waits its retry delay and counts the error, as
  [steps](../../../architecture/core/tasks.md#steps) describes for every step error.
- A task therefore fails at the fourth interruption of one step. The conversation never fails: its
  delay doubles, and the readiness report says that its turns are failing.
- A step commit clears the count, because the next step has a new step key.

Retries, held by the host:

- The guest retries nothing. A request that the model API fails gives `model.request_ended` with the
  outcome `failed`, and the step throws a step error. The step error's retry time is the only retry
  clock, and it survives a restart.
- When the model API names a retry time, the step error waits until that time, up to the cap of the
  conversation's backoff.
- A refused credential, a quota, a billing or account refusal and a missing model wait for you, as
  [a call the model API refuses](../../../architecture/core/conversation-turns.md#a-call-the-model-api-refuses)
  describes.

Messages that arrive while a step works:

- An inbox record that arrives during a step waits for the step's commit, which sets the task
  `ready`. The next step stores it as input before its request, so the model reads it between 2
  rounds.
- A record that today cuts a model call makes the host send the `abort` frame. The step stores
  `model.request_ended` with the outcome `aborted` and the usage the guest reports, stores the
  record as input, and sends a new request in the same step.
- A stop of the task aborts the request the same way, and the step commits with `model.turn_ended`
  and the outcome `interrupted`.

Compaction and overflow:

- A step whose last `model.turn_ended` holds a context at or past the threshold compacts before it
  adds input, as [compaction](../../../architecture/core/compaction.md) describes.
- To compact, the step sends one request with no tools. Its input is the transcript's system prompt
  and one user message that holds the transcript's messages as text inside blocks, then the
  compaction instruction.
- The step stores the answer as `model.session_summarized` and writes `model.transcript_opened` with
  the reason `compaction` in one transaction.
- A request that fails with `overflow` is never sent again. The step compacts once and sends the
  request on the new transcript.
- A second overflow in one step throws a step error with the reason `overflow_after_compaction`,
  which waits for you.

Stale writers:

- Every write of a step checks the lease's holder and generation. A runner that lost its lease
  stores no answer and no result.
- The host reads frames only from the guest process that the running step started, so a guest that
  outlives its step reaches no record.

## Designer's calls and assumptions

- **A task step is one request and its round.** The claim, the step key, the read cursor, the step
  error, the retry delay and the restart sweep then cover each round with no new machinery, and a
  message that arrives mid-turn reaches the model at the next round. One task step per turn, with a
  commit of its own for each round, was the other option. It needed a second step key and a second
  retry clock inside the first.
- **The host walks the rounds, and the guest holds no loop.** With one request per step, nothing is
  left for a loop in the guest to decide. [0003](../../../decisions/0003-sdk-placement.md) says
  every model loop runs in an imp. Here the model request and the credential stay in the imp, and
  the host reads only an answer frame that passes its schema. The open question on the loop covers
  the other option.
- **A call reaches the tools in process.** The host holds the answer, so it calls the tool call
  steps itself, and the guest needs no tool route and no step token. A guest that calls the tool
  endpoint, as today, would store the intent after a frame crossed back.
- **`pickRepeat` reads the tool's declared effects, and no tool gains a field.** The registry
  already knows which tools queue, which are paid and which only read. A `replay` field on every
  tool was the other option.
- **The first interruption of a step is free, and each later one is a step error.** A deploy that
  lands mid-turn then delays nothing, and a step that kills its process stops after 4 tries. The
  spike failed the turn at 5 interrupted requests on a count of its own. Reusing the step error
  keeps one count and one delay.
- **Assumes the action queue returns the earlier action for a call from the same step with an equal
  action hash.** [Actions](../../../architecture/core/actions.md#queuing-a-call) says so, and the
  step key does not change until the step commits. No spike ran a queued tool twice. Before building
  `ask_the_queue`, the builder kills a step between a queued call's `tool_called` and its
  `tool_result` and checks that one action exists after the step runs again. When a second action
  appears, the builder stops and reports it, because the fix belongs to the queue.
- **Assumes the spike's kill results hold with the rounds walked by task steps.** The spike kept the
  rounds in the guest and committed each on a table of its own, so its 11 kill points carry over by
  argument: the same records commit in the same order before the same effects. Before any role uses
  the harness, the builder runs the 11 kill points as crash tests on the real step. When one repeats
  an unsafe tool, the builder stops and reports it.
- **Assumes a new guest process per step keeps the prompt cache.** The spike read 8,047 and 8,406
  cached tokens on the second and third requests of a turn with a process per step. The builder
  checks the same on the first turn in a real sandbox. When the cache misses, the builder keeps one
  guest for the steps of a turn.

## Accepted risks

- **A direct tool that writes inside nixie finishes, the host dies before its result is stored, and
  the model reads that the call was interrupted.** It reaches the model, which may write a second
  note or memory. You see 2 copies and can forget one. A tool that commits its write in the
  transaction of its result never meets the case, and the action queue's unknown outcome covers
  every tool with an effect outside nixie.
- **A request that a kill cuts is paid for and has no usage record.** It reaches the spending count
  of a deployment with no gateway, which reads low by that request. With a gateway, the gateway
  counts it.
- **An interrupted paid search is reported as interrupted, and the model searches again.** It
  reaches your budget as a second charge that the budget shows.
- **A model that repeats an equal queued call in a later round of one turn queues a second action.**
  The queue returns a finished action only to a call from the same step, and a turn was one step
  before. It reaches whoever the action sends to, as a second send. The decision point decides the
  second call like any other, and the thread shows both.

## Builder decides

- Whether one guest process serves several steps of a turn.
- The wording of the interruption result and of each step error's cause.
- Where the fault points at each commit inside a step sit, and their names.

## Out of scope

- Tool search. The harness sends every tool of the task run's tool list in each request, inside the
  cached prefix. The owner settles how deferred tools reach this harness before the conversation
  moves to it, in [Linear](https://linear.app/zgeoff/issue/GEO-2978).
- A limit on a step of the 2 older harnesses that kills its process. Their gap stays until the swap.
- A change to the compaction instruction, the threshold or the summary record.

## Open questions

- **For the owner: does nixie write the loop, or take the provider package's loop package?** With
  nixie's own code the loop is the task steps above, and the guest only sends requests. The loop
  package would keep the rounds in the guest, stamps its messages with its own clock, and adds a
  system message when the tool list changes. The spike ran all 11 kill points on the loop package
  and 7 rows on nixie's own loop, with the same results. The lean is nixie's own, and it changes the
  first sentence of [0003](../../../decisions/0003-sdk-placement.md) at the swap. Until then the
  code is nixie's own. [GEO-2978](https://linear.app/zgeoff/issue/GEO-2978)
- **For a measurement: how many tokens does a cut request cost against the gateway's count?** Until
  then a cut request stores no usage. [GEO-2979](https://linear.app/zgeoff/issue/GEO-2979)
