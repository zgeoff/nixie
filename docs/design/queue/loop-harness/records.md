# Records of the loop harness

- **Status:** draft
- **Work item:** [the design of the thin-loop harness](https://linear.app/zgeoff/issue/GEO-2978)
- **Decision records:** [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)

The harness stores every message it sends a model, and every message a model answers with, as a
record on the task's thread. The input builder reads only those records, so 2 builds from the same
records give the same bytes. A tool call keeps the 2 records it has today, and gains a key that
finds it again after a crash.

## Shape

The 5 kinds marked "new" are the transcript records. The other 3 exist today.

```mermaid
flowchart TD
  opened["new: model.transcript_opened<br>system prompt, tool list, opening messages"]
  input["new: model.input_added<br>messages as sent"]
  started["new: model.request_started<br>hash of the input"]
  message["new: model.message<br>the answer, with its calls"]
  ended["new: model.request_ended<br>interrupted, failed or aborted"]
  called["tool_called<br>the intent, with a call key"]
  result["tool_result<br>the outcome"]
  commit["task.step_committed"]
  opened --> input --> started
  started --> message
  started --> ended
  ended -->|"the next request"| started
  message --> called --> result
  result -->|"the result as input"| input
  result --> commit
  commit -->|"the next step"| input
```

## Contracts

```ts
const built = buildInput(records); // the thread's transcript records, from the newest opening on
// → { status: 'ready', input: { cacheKey, system, tools, messages } }
//   or { status: 'open_round', message: 4812 } when a call of that message has no input record
//   or { status: 'no_opening' } when the thread has none, or a record of the transcript lost its key

const bytes = serializeInput(input);
// → JSON text with each object's keys sorted, so equal inputs give equal bytes
```

```ts
// wire library. The guest and the host share these, and the records store them.
type InputBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mediaType: string; sha256: string }; // the digest of the image's bytes

type AnswerBlock =
  | { type: 'text'; text: string; signature?: string }
  | { type: 'reasoning'; text: string; signature?: string; isRedacted?: true }
  | { type: 'call'; id: string; name: string; input: JSONObject }; // id is the provider's own

// Block is InputBlock in a record and in buildInput, and FrameBlock in a request frame
type InputMessage<Block = InputBlock> =
  | { role: 'user'; content: Block[] }
  // call is the place of its call among the calls of the nearest assistant message before it
  | { role: 'result'; call: number; isError: boolean; content: Block[] };

interface AnswerMessage {
  role: 'assistant';
  content: AnswerBlock[]; // in the order the model gave them
}

interface ToolDeclaration {
  name: string;
  description: string;
  inputSchema: JSONObject;
}

interface ModelInput<Block = InputBlock> {
  cacheKey: string; // the opening record's. An adapter passes it as the package's session ID.
  system: string;
  tools: ToolDeclaration[];
  messages: (InputMessage<Block> | AnswerMessage)[];
}
```

```ts
// models module. Each kind's codec, payload first, then its erasable fields.
// …existing fields: every payload holds the model ID and the profile's ID

interface TranscriptOpened {
  kind: 'model.transcript_opened';
  payload: {
    reason: 'first' | 'compaction' | 'forget' | 'definitions' | 'profile' | 'images' | 'expiry';
    summary: number | null; // the sequence of the summary record it opens with
    // the time of the oldest tool result whose text the summary can hold, or null with no summary
    oldestSource: number | null;
    cacheKey: string; // a random UUID that the host makes for this transcript
  };
  erasable: { system: string; tools: ToolDeclaration[]; messages: InputMessage[] };
  // attachments: the bytes of each image in messages, in the order of the image blocks
}

interface InputAdded {
  kind: 'model.input_added';
  payload:
    | { source: 'inbox'; read: number[] } // the inbox records these messages render
    | { source: 'tool'; callKey: string; result: number } // the tool_result record
    | { source: 'notice' }; // such as an interruption's sentence
  erasable: { messages: InputMessage[] };
  // attachments: as on the opening record
}

interface RequestStarted {
  kind: 'model.request_started';
  payload: {
    purpose: 'turn' | 'compaction';
    stepKey: string;
    generation: number; // of the lease the step holds
    inputHash: string; // SHA-256 of serializeInput
    inputBytes: number;
  };
}

interface MessageStored {
  kind: 'model.message';
  payload: {
    request: number; // the sequence of its model.request_started
    stop: 'end' | 'calls' | 'output_cap' | 'refusal';
    calls: number; // how many calls the message holds
    usage: ModelCallUsage; // wire library
  };
  erasable: { message: AnswerMessage };
}

interface RequestEnded {
  kind: 'model.request_ended';
  payload: {
    request: number;
    outcome: 'interrupted' | 'failed' | 'aborted';
    error?: ModelAPIErrorKind | 'overflow' | 'auth' | 'guest'; // set when outcome is failed
    usage: ModelCallUsage;
    isEstimated?: true; // set when the guest reported no usage
  };
  erasable: { detail?: string };
}
```

```ts
// tools module
interface ToolCallRequest {
  // …existing fields
  callKey?: string; // `${sequence of the model.message}:${the call's place in it}`
}
// tool_called gains payload.callKey, and payload.actionHash for a call that the decision point
// allowed or asked about. tool_result is unchanged.

interface ToolCallOptions {
  // …existing fields
  // Runs in each transaction that writes a tool_result, after the result. The sessions module
  // passes it, and writes the result's model.input_added there.
  writeBesideResult?: (tx: Transaction<unknown>, written: WrittenResult) => Promise<void>;
}

interface WrittenResult {
  called: CalledRecord;
  result: number; // the sequence of the tool_result
  settled: Settled;
}

const rendered = toResultMessage(settled, 0); // the call's place
// → { message: { role: 'result', call: 0, isError: false, content: [...] }, images: [bytes] }
```

## Constraints

Building the input:

- `buildInput` reads the newest `model.transcript_opened` record on the thread, and each
  `model.input_added` and `model.message` record after it, in sequence order. It reads no other
  record, no clock, no config and no state in memory, and it makes no ID.
- Equal transcripts give equal bytes from `serializeInput`, in any 2 processes.
- A `model.message` joins the input only when every call in it has a `model.input_added` record with
  its call key. Otherwise `buildInput` answers `open_round`, and the step settles the round first,
  as [steps](steps.md#constraints) says.
- Results follow their message in the order of its calls, whatever order they were stored in.
- No `model.request_ended` record and no text of a request that ended that way reaches an input.
- The host renders each message once, when it writes the record that holds it, and that record holds
  the text as sent: the wrapper of outside text with its block ID, each notice, the events block and
  the time. Each renderer mints a block ID with `mintBlockID`, as today.
- The system prompt and the tool list of a transcript are those of its opening record. When either
  has changed, the first step of the next turn writes a new opening record before its request.

Opening records:

- A step builds every opening record, whatever its reason, with the builder that its role's new
  session opens with today, as [session opening](../../../architecture/core/session-opening.md)
  describes for the conversation. The record stores what the builder made.
- An opening record holds no inbox record's text. The step writes the inbox as a `model.input_added`
  record after it.
- An opening record with the reason `compaction` holds the summary, and no recent turns.

Images:

- An image that a model reads is an attachment of the record that holds its message, sealed under
  that record's key. Its block names it by the SHA-256 of its bytes, so the input hash covers the
  bytes.
- The step makes the request frame's input by putting each image's bytes, in base64, in place of its
  digest.
- When the request frame of an input would pass the host frame limit of 64 MiB, the step writes a
  new opening record with the reason `images` in place of the request, as a session rebuilds today
  when its images leave no room.

Tool calls:

- A call's `tool_called` record is its intent, and its `tool_result` record is its outcome. The
  harness writes no other record of either.
- The call recorder checks the step's lease first in both of its transactions: the one that writes
  `tool_called`, and the one that writes a `tool_result` after the tool ran. On this harness the
  check compares the lease's holder and generation.
- The call recorder calls `writeBesideResult` in both transactions that write a `tool_result`: the
  one that writes a result with its call, and the one that writes it after the tool ran.
- `toResultMessage` gives the text that `toCallToolResult` gives the 2 older harnesses. Where that
  function returns structured content with no text, `toResultMessage` gives the result as JSON text.
- 2 calls of one message never share a call key, even when the provider gives both one ID.

Strings the guest sends:

- A record's payload holds no string that a guest wrote. A call's ID, its name and its input, and
  the detail of a failure, sit in erasable fields only.
- On this harness `tool_called` holds null for `toolUseID`, and the call key links the call to its
  message.
- When a call names no tool in the transcript's tool list, `tool_called` holds `unknown` for `tool`.
- The host checks each enum and each number of a frame against its schema before it stores one.

Forgetting and expiry:

- The 4 transcript kinds with erasable fields join `ErasableRecordKinds` and the descriptor of the
  models module, in the list that a record forget never takes. They join the kinds that the expiry
  sweep takes, at the same age.
- A step removes the key of each transcript record with the log's `removeRecordKey`, as
  `removeSummaryKeys` removes a summary's key today.
- A step that writes an opening record removes the key of every earlier transcript record on the
  thread before it sends a request. A step that finds an earlier transcript record with its key does
  the same first.
- Where a task's end removes the task's summary keys today, it removes the key of every transcript
  record on the task's thread. A thread whose task ended therefore holds no transcript text.
- The session cleanup of a forget aborts the step in flight and waits for it to end, as it does
  today. In place of the purge frame, it removes the key of every transcript record on each thread
  it visits, beside the summary keys it removes today. The guest holds no file to purge.
- The next step after the cleanup's `model.session_invalidated` record writes an opening record with
  the reason `forget`.
- When `buildInput` answers `no_opening` because a record of the transcript lost its key, the step
  writes an opening record with the reason `expiry`.
- An opening that holds a summary takes the `oldestSource` of the opening before it. A compaction's
  opening takes the earlier of that time and the time of the oldest `tool_result` that the compacted
  transcript rendered.
- Before each request, when `oldestSource` plus the expiry age has passed, the step removes the
  summary's keys and writes an opening record with the reason `expiry`, which holds recent turns and
  no summary.
- A reset of the conversation shreds the transcript records with every other record on the thread.

## Designer's calls and assumptions

- **The transcript is its own records, apart from the records a client reads.** `tool_result` and
  the inbox records stay as they are, so moments and `log.read` change nothing. Building the input
  from those records was the other option. They lack the system prompt, the tool list, the calls,
  the reasoning signatures and the exact text of each result, as
  [the study](../../../../research/durable-harness-study/results.md) lists, so each would have
  needed new fields and a render that never changes.
- **A block ID stays random.** The record stores each text as sent, so nothing renders a text twice
  and no rebuild needs the same ID again. An ID from a keyed hash of the record's sequence was the
  other option, and it needed a key and a sequence that a renderer does not have.
- **`serializeInput` promises equal bytes, and no prefix.** The prompt cache reads the provider's
  request, which the adapter builds, so the check of the cache sits on that request.
- **A forget opens a new transcript.** A forgotten text can sit in a result, in a summary or in the
  model's own words, and nixie cannot tell which records hold it without reading each. This is the
  rule the session cleanup follows today. Erasing one record in place was the other option:
  [the spike](../../../../research/thin-loop-on-the-log/results.md) showed the bytes change once and
  the place holds, and it misses every copy outside that record.
- **An old transcript opens again in place of a gap.** A live transcript that loses a record to the
  expiry sweep opens from the log, where the same text is already gone. Rendering `[erased]` in the
  record's place was the other option, and it needed a rule for each kind of record and each pair of
  neighbours.
- **A superseded transcript is erased at once.** Nothing reads it again, and a forget then finds one
  copy of a thread's text and no copy on an ended task. Leaving it to the hourly sweep was the other
  option, and it left a forget waiting on a sweep that can fail.
- **No transcript record takes a short ID.** The rule on
  [short IDs](../../../architecture/core/database.md#short-ids) covers a record that the model names
  by an ID. The model reads a transcript record's text and never an ID of it, and it names a call by
  the provider's call ID inside one request.
- **Records hold nixie's own message shape.** An upgrade of the provider package then changes no
  stored byte. Storing the package's own messages, as the spike did, was less code.
- **The call key is the message's sequence and the call's place.** A provider can repeat a call ID,
  and a sequence never repeats. A random ID per call would not survive a crash between the message
  and the call.
- **The hook beside a result belongs to the tools module, and the sessions module passes it.** The
  models module depends on the tools module, so the recorder cannot import the codec of
  `model.input_added`. Moving that codec into a library was the other option.
- **Assumes the provider package sends equal bytes for an equal `ModelInput`.** The spike's request
  hashes matched across 7 rows on one version. Before building on it, the builder sends one input
  twice from 2 guest processes and compares the bodies. When they differ, the builder finds the
  field that varies and fixes it in the adapter.
- **The opening record holds a cache key.** The provider package sends its session ID to the OpenAI
  API as the prompt cache key, and sends none without one. A random UUID in the record keeps
  `buildInput` free of IDs of its own. A hash of the opening's sequence was the other option, and it
  needed a key.

## Accepted risks

- **A forget, or an expiry in a live transcript, costs the next request its prompt cache and the
  turn its exact history.** It reaches you as a slower, dearer next reply that works from the
  opening's recent turns. It is the cost of a forget today.
- **A message text is stored twice, in `model.reply` and in `model.message`.** It reaches the disk
  only. A forget of the reply runs the session cleanup, which deletes the other copy's key.
- **An image is stored twice, in the record that received it and in the transcript record.** It
  reaches the disk only, and the transcript's copy goes when its transcript is superseded.
- **A summary on a thread that takes no step outlives the tool results it read.** It reaches the
  disk only, as every summary does today, and the next step erases it before any request.

## Builder decides

- The codec file and the test layout of each record kind.
- Whether `buildInput` reads the thread once per step or keeps a cursor inside one step.
- How the step finds an image's bytes from its digest.

## Out of scope

- Folding `model.reply` into `model.message`. It is part of the swap.
- A record of each streamed part of an answer.

## Open questions

- **For a measurement: does a signed text block survive the trip through a record?** A signed
  reasoning block with 3 calls did, and no model has yet returned a signed text block. Until then
  the `signature` of a text block is stored and sent back as given.
  [GEO-2979](https://linear.app/zgeoff/issue/GEO-2979)
- **For a measurement: what does the prompt cache read after an opening record for a forget or a
  compaction?** Until then the harness assumes a full cache write on that request and reports its
  usage as it comes. [GEO-2979](https://linear.app/zgeoff/issue/GEO-2979)
