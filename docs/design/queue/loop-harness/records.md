# Records of the loop harness

- **Status:** agreed
- **Work item:** [the design of the thin-loop harness](https://linear.app/zgeoff/issue/GEO-2978)
- **Decision records:** [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)

This part is for the builder of the records, part 1 of the [build order](README.md#readiness). It
also holds the image rules of part 4, the invalidation at a forget's finish of part 6, and the
notice and the log view's switch of part 7.

The harness stores every message of a turn request, sent or answered, as a record on the task's
thread. The input builder reads only those records, so 2 builds from the same records give the same
bytes. A tool call keeps the 2 records it has today, and gains a key that finds it again after a
crash. The input of a compaction request and of a check is built from other records and is never
stored, as [steps](steps.md#constraints) and [the guest](guest.md#constraints) say.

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

## What each kind adds and what it copies

3 of the 5 kinds hold text that a model read, and each of the 3 copies some text that another record
holds. A fourth, `model.request_ended`, holds only the detail of a failure. The copy is needed
because no record holds the text as the model read it.

| Kind                       | Holds that no other record holds                                                                                                               | Copies                                               |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `model.transcript_opened`  | the system prompt and the tool list as sent, and the opening as rendered, with its time, its status lines and the memory pinned then           | the summary, and the recent messages and replies     |
| `model.input_added`, inbox | the turn's preamble: the memory the turn retrieved, the time and a reminder's lateness, which the inbox renderer reads outside the record      | the text of each inbox record                        |
| `model.input_added`, tool  | the result as the model read it. `tool_result` stores what the tool chose to record, and a mail list or a phone read records less than it gave | the result's text, for a tool that records all of it |
| `model.request_started`    | all of it, and no text                                                                                                                         | nothing                                              |
| `model.message`            | the calls with their inputs as the model gave them, the reasoning, the signatures and the order of the blocks                                  | the reply's text, and what `tool_called` records     |
| `model.request_ended`      | all of it, and no text but a failure's detail                                                                                                  | nothing                                              |

## Contracts

```ts
const built = buildInput(records); // the thread's transcript records, from the newest opening on
// → { status: 'ready', input: { cacheKey, system, tools, messages },
//     images: [{ record: 4805, place: 0 }] } // each image the input sends, in block order
//   or { status: 'open_round', message: 4812 } when a call of that message has no input record
//   or { status: 'no_marker', record: 4790, image: 0 } when an images record cuts that image and
//     holds no marker for it
//   or { status: 'no_opening' } when the thread has no opening record

const bytes = serializeInput(input);
// → JSON text with each object's keys sorted, so equal inputs give equal bytes.
//   It writes each object itself, key by key, and writes null for a hole in an array.
```

```ts
// wire library. The guest and the host share these, and the records store them.
type InputBlock =
  | { type: 'text'; text: string }
  // sha256 is the digest of the image's bytes, and bytes their count before base64
  | { type: 'image'; mediaType: ImageMediaType; sha256: string; bytes: number };

// the only types an image block takes. A tool's image of any other type never reaches a record.
type ImageMediaType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';

type AnswerBlock =
  | { type: 'text'; text: string; signature?: string }
  | { type: 'reasoning'; text: string; signature?: string; isRedacted?: true }
  // id is the provider's own. signature is what some providers attach to a call.
  | { type: 'call'; id: string; name: string; input: JSONObject; signature?: string };

// Block is InputBlock in a record and in buildInput, and FrameBlock in a request frame
type InputMessage<Block = InputBlock> =
  | { role: 'user'; content: Block[] }
  // call is the place of its call among the calls of the nearest assistant message before it.
  // loads names the deferred tools that this result makes callable, on a search's result alone.
  | { role: 'result'; call: number; isError: boolean; content: Block[]; loads?: string[] };

interface AnswerMessage {
  role: 'assistant';
  content: AnswerBlock[]; // in the order the model gave them
  // What answered. The provider package sends a reasoning block back only to the same 3.
  source: { provider: string; api: string; model: string };
}

interface ToolDeclaration {
  name: string; // the name the model reads, as in the guest's tool search rules
  description: string;
  inputSchema: JSONObject;
  isDeferred?: true; // the model reads its definition only after a search loads it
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
    reason: 'first' | 'compaction' | 'forget' | 'definitions' | 'profile' | 'age';
    summary: number | null; // the sequence of the summary record it opens with
    cacheKey: string; // a random UUID that the host makes for this transcript
    systemHash: string; // SHA-256 of system
    // SHA-256 of the tool list with no tool's isDeferred, serialized as serializeInput does. A
    // compaction that loads a tool therefore keeps the hash.
    toolsHash: string;
  };
  erasable: { system: string; tools: ToolDeclaration[]; messages: InputMessage[] };
  // attachments: the bytes of each image in messages, in the order of the image blocks
}

interface InputAdded {
  kind: 'model.input_added';
  payload:
    // read: every inbox record that this one record renders. marks: the model.turn_ended fields
    // pinnedCore, retrieved, retrievedMessages, invalidatedThrough, recalledThrough,
    // memoryNotedThrough and waitNoticesTold, as rendering this input set them.
    | { source: 'inbox'; read: number[]; marks: TurnMarks }
    // result: the tool_result record. endsTurn: set when the settled result ends the turn. Its
    // result message holds `loads` when the tool is the search.
    | { source: 'tool'; callKey: string; result: number; endsTurn?: true }
    | { source: 'notice' } // the sentence that goes with an `images` record
    | { source: 'images'; from: number }; // the first record whose images still go to the model
  erasable: {
    messages: InputMessage[]; // empty on an `images` record
    // On an `images` record, one marker for each image it leaves out. record is the sequence of
    // the record that holds the image, and place is the image's place among that record's images.
    // On an `inbox` record, the host-made marker its text shows beside each image it holds, with
    // no record. buildInput reads this field, and never looks for a marker in the text.
    markers?: { record?: number; place: number; text: string }[];
  };
  // attachments: as on the opening record. A list in block order, never keyed by digest, so 2
  // equal images in one record stay 2.
}

interface RequestStarted {
  kind: 'model.request_started';
  payload: {
    purpose: 'turn' | 'compaction';
    stepKey: string;
    inputHash: string; // SHA-256 of serializeInput
  };
}

interface MessageStored {
  kind: 'model.message';
  payload: {
    request: number; // the sequence of its model.request_started
    stop: 'end' | 'calls' | 'output_cap' | 'refusal';
    calls: number; // how many calls the message holds
    usage?: ModelCallUsage; // wire library. Absent when the guest reported none.
  };
  erasable: { message: AnswerMessage };
}

interface RequestEnded {
  kind: 'model.request_ended';
  payload: {
    request: number;
    outcome: 'interrupted' | 'failed' | 'aborted';
    // set when outcome is failed
    error?: ModelAPIErrorKind | 'overflow' | 'invalid_request' | 'auth' | 'guest';
    usage?: ModelCallUsage; // absent when the guest reported none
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
// tool_called gains payload.callKey, which takes only `<digits>:<digits>`, and an erasable
// actionHash for a call that the decision point allowed or asked about. The hash is a plain SHA-256
// of the call's arguments, so it sits under the record's key beside them, and an erasure removes
// both. The log's action_hash column holds an approval's hash only. tool_result is unchanged.

interface ToolCallOptions {
  // …existing fields
  // Runs in every transaction that writes a tool_result, after the result. WrittenResult is the
  // recorder's own type: the result's sequence and what the record holds.
  writeBesideResult?: (
    tx: WriteTransaction,
    callKey: string,
    written: WrittenResult,
  ) => Promise<void>;
}

const rendered = toResultMessage(settled, 0, mintBlockID); // the call's place, the fence ID's mint
// → { message: { role: 'result', call: 0, isError: false, content: [...] }, images: [bytes] }
```

## Constraints

Building the input:

- `buildInput` reads the newest `model.transcript_opened` record on the thread, and each
  `model.input_added` and `model.message` record after it, in sequence order. It reads no other
  record, no clock, no config and no state in memory, and it makes no ID.
- A `model.message` joins the input only when every call in it has a `model.input_added` record with
  its call key. Otherwise `buildInput` answers `open_round`, and the step settles the round first,
  as in [steps](steps.md#constraints).
- Results follow their message in the order of its calls, whatever order they were stored in.
- No `model.request_ended` record and no text of a request that ended that way reaches an input.
- The host renders each message once, when it writes the record that holds it, and that record holds
  the text as sent. Each renderer mints a block ID with `mintBlockID`, as today.
- `buildInput` gives the opening record's `tools` as they are, deferred ones included, and each
  result message with its `loads`. Which tools the model can call at a point in the input therefore
  comes from the records alone, as [tool search](guest.md#constraints) needs.

Opening records:

- A step fills an opening record from the builders that a session uses today. `system` is the prompt
  that `renderSessionPrompt` gives. `messages` is one user message with one text block for each
  block that `readSessionOpening` returns. `tools` is the list that the `tools/list` handler in
  `create-run-server.ts` builds today, moved into a function that the handler and the step both
  call. On a profile with tool search on, a tool that `isToolDeferred` defers today holds
  `isDeferred`, and the first message ends with the block of deferred names that
  [tool search](guest.md#constraints) describes.
- `readSessionOpening` renders each opening as the start of the session its reason stands for:

  | Reason                                     | Session start                                                                     |
  | ------------------------------------------ | --------------------------------------------------------------------------------- |
  | `first`, on a thread no session has used   | a new session's                                                                   |
  | `first`, on a thread an older harness used | a rebuilt session's, so it opens with a summary that the older harness left there |
  | `forget`                                   | a session rebuilt after a forget                                                  |
  | `age`, `definitions`, `profile`            | a rebuilt session's                                                               |
  | `compaction`                               | a compaction's, which holds the new summary and no recent turns                   |

- An opening record holds no text of an unread inbox record. The step writes the inbox as a
  `model.input_added` record after it.
- A step writes an opening record before its request in each of these cases, and in no other:

  | Case                                                                                                                        | Reason        |
  | --------------------------------------------------------------------------------------------------------------------------- | ------------- |
  | the thread has no opening record                                                                                            | `first`       |
  | a `model.session_invalidated` record is newer than the opening, or a transcript record from the opening on has lost its key | `forget`      |
  | the opening is older than the expiry age                                                                                    | `age`         |
  | at a turn's first step, the prompt or the tool list hashes to a value the opening lacks                                     | `definitions` |
  | at a turn's first step, the profile or the model differs from the opening's                                                 | `profile`     |
  | a compaction ends, as in [steps](steps.md#constraints)                                                                      | `compaction`  |

Images:

- An image that a model reads is an attachment of the record that holds its message, sealed under
  that record's key. Its block names it by the SHA-256 of its bytes, so the input hash covers the
  bytes.
- The step makes the request frame's input by putting each image's bytes, in base64, in place of its
  block. It takes the bytes of each image by the record and the place that `buildInput` names, and
  never by digest across records. When the bytes it reads differ from the block's size or digest, it
  sends nothing and throws an error that names the record and the place, and never the digest.
- A profile's `images` limit is the most images, and the most base64 bytes of images, that one
  request to its model carries. The default is 100 images and 24 MiB, the caps a session has today.
  100 is what the Messages API takes for a model with a 200,000-token window. A profile on a model
  that takes more sets its own: [the spike](../../../../research/loop-harness-steps/results.md) had
  101 images accepted and 601 refused on one model.
- Before a request, when the input's images pass either limit, the step writes one
  `model.input_added` record with the source `images`. Its `from` is the sequence of the oldest
  record at which the images from that record on come to half of each limit or less. The record that
  holds the newest image always stays whole.
- A tool's result whose images alone pass the limit is the one exception. Once the step has refused
  that result, the `from` of a later `images` record passes it, even when it holds the newest image.
- The step decides the `images` record from the sizes the image blocks hold, and reads the bytes of
  only the images the request carries.
- The record holds one marker for each image it leaves out, as a rebuilt session shows an earlier
  image today: `<dropped-image id="…" n="1"/>` for an image you sent, and `<tool-image id="…"/>` for
  a tool's image. An image in an `inbox` record keeps the marker that record's `markers` field
  stores for its place. Your message shows that marker before each image, and an approved call's
  result shows it in its text. The step renders any other marker with a block ID from `mintBlockID`,
  and reads no marker from text that a tool or a sender wrote. The `images` record stores each
  marker with the record and the place of its image, so the host renders each one once and a result
  stored out of call order keeps its own marker.
- In the same transaction the step writes one `model.input_added` record with the source `notice`.
  Its labelled block tells the model how many older images were left out, and that it can no longer
  see them. In the spike a model that read only the markers said it could still see every image.
- `buildInput` reads the newest `images` record after the opening, and gives that record's marker in
  place of each image in a record before its `from`, unless that record's `markers` field shows the
  same marker at that place. It makes no other choice about an image and mints no ID, so equal
  records still give equal bytes.
- A later `images` record keeps the markers of the one before it and adds its own, so a marker the
  model has read never changes.
- When an `images` record cuts an image and holds no marker for it, `buildInput` answers `no_marker`
  and throws nothing. The step sends no request and throws a step error that waits for you.
- Old images therefore go in one batch, and the prompt cache misses once for each batch. No request
  drops one image at a time.
- When the images of one record alone pass a limit, the first step that meets that record sends no
  request and throws the step error `images_over_limit`, as in [steps](steps.md#constraints). It
  never compacts for it. A later step leaves that record's images out. For a tool's result, the step
  leaves them out with an `images` record and its notice. For a message, an inbox record holds it
  under the inbox rules in [steps](steps.md#constraints).
- On a thread of this harness, the image room that a tool reserves from never fills, and
  `toResultMessage` leaves `isShown` and `roomLeft` out of what the model reads. No step opens a new
  transcript for images.

Tool calls:

- A call's `tool_called` record is its intent, and its `tool_result` record is its outcome.
- When a call holds a `callKey`, the call recorder runs `requireStepHeld` first in each of its
  transactions. The check is the tasks module's `readLeasedStepHop`, which compares the task's
  started step key, the lease's generation and its expiry, and no holder. The step passes its
  `stepRunID` in the `ToolRun`, and on this harness the conversation's step passes one too.
- A check that fails after the tool ran stores no result. The next holder settles the call as in
  [steps](steps.md#constraints).
- The call recorder calls `writeBesideResult` from `writeResultInTransaction`, which every write of
  a result goes through: the result written with its call, the result written after the tool ran,
  and the error that replaces a result whose tool refused its own write, as a code run does when its
  session has ended. A result that the lease check refuses is not written at all. The sessions
  module passes the hook, and writes the result's `model.input_added` there.
- `toResultMessage` gives the text that `toCallToolResult` gives the 2 older harnesses, with these
  differences. Where that function returns structured content with no text, `toResultMessage` gives
  the result as JSON text. When every source of a text reply is untrusted, an error included,
  `toResultMessage` wraps the reply as untrusted text. `toCallToolResult` wraps a reply when it is
  marked as outside text.
- 2 calls of one message never share a call key, even when the provider gives both one ID.

Strings the guest sends:

- A record's payload holds no string that a guest wrote. A call's ID, its name as the model gave it
  and its input, and the detail of a failure, sit in erasable fields only.
- On this harness `tool_called` holds null for `toolUseID`, and the call key links the call to its
  message.
- The `tool` of a `tool_called` is the host's own name for the tool. The host finds it from the
  call's name, which must be in the transcript's tool list, as [tool search](guest.md#constraints)
  says. When a call with a call key names no tool in that list, `tool_called` holds `unknown` for
  `tool`, and the name the model gave sits in the erasable `requestedTool`.
- For a step error on a refused input, the payload's `cause` holds the host's own sentence. Only the
  step error's erasable `message` holds the reason the model API gave.
- An `images_over_limit` step error's payload holds `refused: number[]`, the sequence of each record
  whose images the step refused, as [steps](steps.md#constraints) says.
- The host checks each enum and each number of a frame against its schema before it stores one.

Forgetting and expiry:

- The 4 transcript kinds with erasable fields join the `unforgettable` list of
  `recordErasableDescriptor` in the API module, so no forget names one of them. They stay out of
  `expirableKinds`, the expiry sweep's list.
- A transcript record loses its key in 5 places only. Each deletes the keys in chunks:

  | Where                                                                                                             | Which records                                         |
  | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
  | a step, after it writes an opening record and before it sends a request                                           | those before the opening                              |
  | the session cleanup of a forget, where it sends the purge frame today                                             | all on each thread it visits                          |
  | the transcript invalidation at the finish of every erasure but an expiry, on every thread that holds a transcript | all on each such thread                               |
  | the removal of an ended task's keys, in the sandbox runner's sweep and at the server's start                      | those before the invalidation that the removal writes |
  | the conversation reset, before its finish                                                                         | all on the conversation's thread                      |

- The log's `removeRecordKey` costs a transaction and a checkpoint for each key, so none of these
  calls it.
- The removal of an ended task's keys checks in one write transaction that the task is still ended,
  and writes `model.session_invalidated` there, with `scope: 'task_end'`. It then removes the keys
  of the records before that invalidation. A definition that is withdrawn and restored keeps its
  task ID, so a task that is open again loses no key.
- The sweep removes an ended task's keys before its sandbox, because it finds ended tasks through
  their sandboxes. A restart can remove that sandbox first, so the server also runs the removal for
  every ended task at start, before its restart sweep removes sandboxes. A thread whose keys are
  gone costs a read of the thread and one of the key store, and no write.
- The session cleanup and the removal of an ended task's keys commit their invalidation before they
  remove a key. The transcript invalidation at a forget's finish removes the keys inside the
  transaction that writes its invalidations, and the key store is a database of its own, so that
  removal commits first. A finish that fails after the removal leaves the keys gone with no
  invalidation. A step that reads a transcript record with no key opens a new transcript with the
  reason `forget`, and writes the notice, because only a forget whose finish has not committed
  leaves that state.
- A thread's first step after the expiry age opens a new transcript, so no request sends the copy of
  a result that the sweep took.
- The finish of every erasure except an expiry invalidates every live transcript. A tool can copy a
  record's text into a transcript on a thread that the record never woke, and nixie keeps no list of
  which thread read which record.
- The finish of an expiry invalidates no transcript.
- The session cleanup runs for the same causes as today, and it alone removes a thread's summaries
  and web fetch links. The runner's `invalidateTranscripts` effect runs in the transaction that
  writes `erasure.finished`, for every erasure but an expiry, including the cause
  `sessions: 'none'`, a cause with no wake and each child of a tree. It waits for no step.
- The effect removes the key of every transcript record on every thread, ended tasks included, and
  writes `model.session_invalidated` with `scope: 'transcript'` and no cause field on each thread
  that held a key, or whose newest opening is newer than its newest invalidation. It removes nothing
  else. A second call writes nothing, and a repeat that finds `erasure.finished` written calls no
  effect.
- A thread that a forget's session cleanup visits gets only the cleanup's
  `model.session_invalidated`, with no scope. The cleanup removes that thread's transcript keys
  before the finish, and its invalidation is newer than the thread's newest opening, so the effect
  writes no `scope: 'transcript'` there. The thread's next step opens with the reason `forget`.
- That `erasure.finished` record is the gate for a loop step in flight, as [the steps](./steps.md)
  say.

What the client shows:

- The step writes `model.session_opened`, the notice, in the transaction of an opening record only
  when the opening's reason is `forget` and either the invalidation the opening answers has a scope
  other than `task_end`, or a transcript record lost its key and no invalidation follows the
  opening. The removal of an ended task's keys writes its invalidation with `scope: 'task_end'`, and
  no forget writes that scope. A task that opens again after that removal therefore gets a new
  transcript with the reason `forget` and no notice.
- That `model.session_opened` holds the kind `rebuild` and the reason `forget`, which the API's
  `toRebuild` turns into the client's notice. An opening for any other reason writes none.
- The API sets the optional `invalidation: { scope }` on a record of the published contract from the
  payload of a `model.session_invalidated` that holds a scope. It sets it in a live record and in a
  list of a thread's records, whole or paged.
- The client marks a summary as erased when a `model.session_invalidated` record is newer than the
  opening before that summary. It counts a `model.transcript_opened` record as an opening there, as
  it counts `model.session_opened`, and it skips an invalidation with a `scope`, which removes no
  summary.
- The client's notice of a failed compaction reads `model.compaction_failed`, which
  [steps](steps.md#constraints) writes.
- The log view is each step's list of records on the conversation and task pages. It leaves the 5
  transcript kinds out unless its one switch for them, "Show what the model was sent", is on. The
  owner chose that label, that the switch starts off, and that the client keeps its state on the
  device, never on the server. The API returns records of all 5 kinds whether the switch is on or
  off.

## Designer's calls and assumptions

- **The transcript copies text, and `buildInput` reads no source record.** Reading `tool_result`,
  the inbox records and `model.reply` in place was the other option. It fails for the reasons in the
  table above: the inbox renderer reads the clock, the config and the memory index, and a phone read
  records less than it returns, on purpose. Storing the missing text in the source records would
  have put a phone text in a `tool_result`, where a forget of that text does not reach.
  [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md) states the trade.
- **A forget opens a new transcript.** A forgotten text can sit in a result, in a summary or in the
  model's own words, and nixie cannot tell which records hold it without reading each. This is the
  rule the session cleanup follows today. Erasing one record in place was the other option:
  [the spike](../../../../research/thin-loop-on-the-log/results.md) showed the bytes change once and
  the place holds, but an erase in place misses every copy outside that record.
- **A transcript opens again at the expiry age, and the sweep takes no transcript record.** One
  check of the opening's age then covers every record after it. Adding the kinds to the sweep was
  the other option. It needed a rule for a transcript with a gap, and a time on each opening for the
  oldest text its summary holds.
- **The step decides on the notice from the invalidation's scope, and the opening keeps its 6
  reasons.** A forget's invalidation can hold an empty cause today, so only a mark on the ended
  task's own record tells the 2 apart. A seventh opening reason was the other option, and the step
  would still need that mark to pick it.
- **No transcript record takes a short ID.** The rule on
  [short IDs](../../../architecture/core/database.md#short-ids) covers a record that the model names
  by an ID, and the model names a call by the provider's call ID inside one request.
- **The call key is the message's sequence and the call's place.** A provider can repeat a call ID,
  and a sequence never repeats. A random ID per call would not survive a crash between the message
  and the call.
- **The hook beside a result belongs to the tools module, and the sessions module passes it.** The
  models module depends on the tools module, so the recorder cannot import the codec of
  `model.input_added`. `Settled.writeBeside` exists, and the recorder refuses it on a result written
  with its call.
- **Assumes the system prompt holds no value that changes from turn to turn.** The step compares the
  prompt's hash at each turn's first step. `SessionPromptValues` holds the persona, the skill
  catalog, the names and the open task run's report, so a task's transcript opens again at each task
  run. When the builder finds a value that changes by turn, the builder reports it before building
  the comparison.
- **A left-out tool's image reads `<tool-image id="…"/>`, and a left-out image keeps the marker its
  record shows.** A rebuilt session marks a tool's image so, and one marker for each image keeps the
  ID the model read beside it. One `<dropped-image>` form for every image was the other option, and
  it gave an image you sent 2 markers.
- **An image block holds its size.** The step then decides an `images` record without reading any
  image's bytes. Reading each record's attachments to count them was the other option, and it read
  the bytes of every image the record leaves out.
- **The provider package sends equal bytes for an equal `ModelInput`.**
  [The spike](../../../../research/loop-harness-steps/results.md) hashed the raw bytes of one input
  sent from 2 guest processes, and they matched on a scripted model and on a live one, on version
  1.8.0. The builder keeps that check as a test, so a new version of the package that breaks it
  fails the build.

## Accepted risks

- **A forget costs the next request on every open thread its prompt cache and its exact history, and
  so does a transcript that reaches the expiry age, on its own thread.** It reaches you as a slower,
  dearer next reply that works from the opening's recent turns. A forget today costs the same on the
  threads it cleans.
- **An image is stored twice, in the record that received it and in the transcript record.** It
  reaches the disk only, and the transcript's copy goes when its transcript is superseded.
- **A summary outlives the tool results it read, and a new opening can send it again.** It reaches
  the model and the disk, as every summary does on the 2 older harnesses today.
- **On a thread that takes no step, the transcript's copy of an expired result keeps its key.** It
  reaches the disk only, until the thread's next step, a forget or the task's end. A session file on
  an idle sandbox holds the same text today.

## Builder decides

- Whether the step reads the thread's records once and passes them to `buildInput`, or keeps a
  cursor inside one step.

## Out of scope

- Folding `model.reply` into `model.message`. It is part of the swap.
- A record of each streamed part of an answer.

## Open questions

- **For a measurement: does a signed text block survive the trip through a record, and what does the
  prompt cache read after a new opening record?** A signed reasoning block survived in 9 requests of
  the spike, and no model has yet returned a signed text block. Until then the harness stores a
  signature and sends it back as given, and assumes a full cache write on the first request of a
  transcript. [GEO-2979](https://linear.app/zgeoff/issue/GEO-2979)
