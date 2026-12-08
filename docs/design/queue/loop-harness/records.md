# Records of the loop harness

- **Status:** draft
- **Work item:** [the design of the thin-loop harness](https://linear.app/zgeoff/issue/GEO-2978)
- **Decision records:** [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)

The harness stores every message it sends a model, and every message a model answers with, as a
record on the task's thread. The input builder reads only those records, so 2 builds from the same
records give the same bytes. A tool call keeps the 2 records it has today, and gains a key that
finds it again after a crash.

## Shape

```mermaid
flowchart TD
  opened["model.transcript_opened<br>system prompt, tool list, opening messages"]
  input["model.input_added<br>messages as sent"]
  started["model.request_started<br>hash of the input"]
  message["model.message<br>the answer, with its calls"]
  ended["model.request_ended<br>interrupted, failed or aborted"]
  called["tool_called<br>the intent, with a call key"]
  result["tool_result<br>the outcome"]
  commit["task.step_committed"]
  opened --> input --> started
  started --> message
  started --> ended
  message --> called --> result --> input
  result --> commit
```

## Contracts

```ts
const input = buildInput(transcript);
// → { system, tools, messages, cacheKey }, or throws when a call of a stored message has no result

const bytes = serializeInput(input);
// → JSON text with each object's keys sorted, so equal inputs give equal bytes
```

```ts
// wire library. The guest and the host share these, and the records store them.
type InputBlock = { type: 'text'; text: string } | { type: 'image'; attachment: number }; // the position in the record's attachments

type AnswerBlock =
  | { type: 'text'; text: string; signature?: string }
  | { type: 'reasoning'; text: string; signature?: string; isRedacted?: true }
  | { type: 'call'; id: string; name: string; input: JSONObject }; // id is the provider's own

type InputMessage =
  | { role: 'user'; content: InputBlock[] }
  | { role: 'result'; callID: string; isError: boolean; content: InputBlock[] };

interface AnswerMessage {
  role: 'assistant';
  content: AnswerBlock[]; // in the order the model gave them
}

interface ToolDeclaration {
  name: string;
  description: string;
  inputSchema: JSONObject;
}

interface ModelInput {
  system: string;
  tools: ToolDeclaration[];
  messages: (InputMessage | AnswerMessage)[];
  cacheKey: string; // a keyed hash of the opening record's sequence
}
```

```ts
// models module. Each kind's codec, payload first, then its erasable fields.
// …existing fields: every payload holds the model ID and the profile's ID

interface TranscriptOpened {
  kind: 'model.transcript_opened';
  payload: {
    reason: 'first' | 'compaction' | 'forget' | 'definitions' | 'profile';
    summary: number | null; // the sequence of the summary record it opens with
  };
  erasable: { system: string; tools: ToolDeclaration[]; messages: InputMessage[] };
}

interface InputAdded {
  kind: 'model.input_added';
  payload:
    | { source: 'inbox'; read: number[] } // the inbox records these messages render
    | { source: 'tool'; callKey: string; result: number } // the tool_result record
    | { source: 'notice' }; // such as an interruption's sentence
  erasable: { messages: InputMessage[] };
}

interface RequestStarted {
  kind: 'model.request_started';
  payload: { inputHash: string; inputBytes: number }; // SHA-256 of serializeInput
}

interface MessageStored {
  kind: 'model.message';
  payload: {
    request: number; // the sequence of its model.request_started
    stop: 'end' | 'calls' | 'output_cap' | 'refusal';
    calls: { id: string; name: string }[];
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
    usage?: ModelCallUsage; // set when the guest reported one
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
// tool_called gains payload.callKey, and tool_result is unchanged
```

```ts
// models module. The host derives blockKey from the deployment key under a label of its own.
function mintKeyedBlockID(blockKey: Uint8Array, sequence: number, part: number): string;
// → the first 24 hex characters of HMAC-SHA-256(blockKey, `block:${sequence}:${part}`)
```

## Constraints

Building the input:

- `buildInput` reads the newest `model.transcript_opened` record on the thread, and each
  `model.input_added` and `model.message` record after it, in sequence order. It reads no other
  record, no clock, no config and no state in memory, and it makes no ID.
- Equal transcripts give equal bytes from `serializeInput`, in any 2 processes.
- When records join a transcript, the bytes of the earlier transcript, less its closing brackets,
  are the start of the new bytes.
- A `model.message` joins the input only when every call in it has a `model.input_added` record with
  its call key. `buildInput` throws on a stored message with a call that has none, and the step
  settles the round first, as [steps](steps.md#constraints) says.
- Results follow their message in the order of its calls, whatever order they were stored in.
- No `model.request_ended` record and no text of a request that ended that way reaches an input.
- The host renders each message once, when it writes the `model.input_added` record, and that record
  holds the text as sent: the wrapper of outside text with its block ID, each notice, the events
  block and the time.
- A block ID comes from `mintKeyedBlockID`, with the sequence of the record that the text renders,
  such as the inbox record or the `tool_result`. The block key never enters a frame, a record, a log
  line or a model input.
- An image a model reads is an attachment of its `model.input_added` record, sealed under that
  record's key.
- The session opening's builder makes the opening record's messages, as
  [session opening](../../../architecture/core/session-opening.md) describes, and the record stores
  what it made.
- The system prompt and the tool list of a transcript are those of its opening record. When either
  would change, the step writes a new opening record first.

Tool calls:

- A call's `tool_called` record is its intent, and its `tool_result` record is its outcome. The
  harness writes no other record of either.
- The tool call steps write `tool_called` with the call key before the tool runs, each in a
  transaction of its own that checks the step's lease.
- The `model.input_added` record of a result commits in the transaction of its `tool_result`.
- 2 calls of one message never share a call key, even when the provider gives both one ID.

Forgetting:

- The 4 transcript kinds with erasable fields join `ErasableRecordKinds` and the descriptor of the
  models module, in the list that a record forget never takes.
- The session cleanup of a forget aborts the step in flight and waits for it to end, as it does
  today. In place of the purge frame, it names the key of every transcript record on each thread it
  visits in the forget's erasure. The guest holds no file to purge.
- The next step after the cleanup's `model.session_invalidated` record writes an opening record with
  the reason `forget`.
- A transcript record that sits before its thread's newest opening record, or on the thread of a
  task that is done or closed, is no longer read. The hourly expiry sweep takes each such record
  whatever its age, so a text that a later forget names outlives its transcript by 1 hour at most.
- A transcript record whose key is gone keeps its place. A message or a result reads as the one text
  block `[erased]`, and an assistant message with its round reads as one user message `[erased]`.
- The expiry sweep takes a `model.input_added` record whose source is `tool` at the age it takes a
  `tool_result`.
- A reset of the conversation shreds the transcript records with every other record on the thread.

Short IDs and the schema:

- No transcript record takes a short ID, because a model reads none of them by ID. A model names a
  call by the provider's own call ID.
- The harness adds no table, no column and no migration. A step finds its own records by reading the
  thread after the last `task.step_committed`.

## Designer's calls and assumptions

- **The transcript is its own records, apart from the records a client reads.** `model.reply`,
  `tool_result` and the inbox records stay as they are, so the API, the client, moments and
  `log.read` change nothing. Building the input from those records was the other option. They lack
  the system prompt, the tool list, the calls, the reasoning signatures and the exact text of each
  result, as [the study](../../../../research/durable-harness-study/results.md) lists, so each would
  have needed new fields and a render that never changes.
- **A forget opens a new transcript.** A forgotten text can sit in a result, in a summary or in the
  model's own words, and nixie cannot tell which records hold it without reading each. This is the
  rule the session cleanup follows today. Erasing one record in place was the other option:
  [the spike](../../../../research/thin-loop-on-the-log/results.md) showed the bytes change once and
  the place holds, and it misses every copy outside that record.
- **Records hold nixie's own message shape.** An upgrade of the provider package then changes no
  stored byte. Storing the package's own messages, as the spike did, was less code.
- **The call key is the message's sequence and the call's place.** A provider can repeat a call ID,
  and a sequence never repeats. A random ID per call would not survive a crash between the message
  and the call.
- **Assumes the provider package sends equal bytes for an equal `ModelInput`.** The spike's raw
  request hashes matched across 7 rows on one version. Before building on it, the builder sends one
  input twice from 2 guest processes and compares the bodies. When they differ, the builder finds
  the field that varies and fixes it in the adapter.
- **Assumes a host frame can carry a whole input.** No doc states the limit of a host frame against
  a full context window with images. The builder reads the limit before building the request frame.
  When an input can pass it, the builder sends the input in parts and writes in the PR what changed.

## Accepted risks

- **A forget costs the next request its prompt cache and the turn its exact history.** It reaches
  you as a slower, dearer next reply that works from the opening's recent turns. It is the cost of a
  forget today.
- **A message text is stored twice, in `model.reply` and in `model.message`.** It reaches the disk
  only. A forget of the reply runs the session cleanup, which deletes the other copy's key.

## Builder decides

- The label and the function that derive the block key from the deployment key.
- The codec file and the test layout of each record kind.
- Whether `buildInput` reads the thread once per step or keeps a cursor inside one step.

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
