# The agent

- **Decision records:** [0015](../../decisions/0015-own-compaction.md),
  [0060](../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md),
  [0071](../../decisions/0071-a-narrow-agent-layer.md)
- **Read with:** [outside access](outside-access.md),
  [events and forgetting](events-and-forgetting.md), [files](files.md),
  [asks and reads](agent-asks-and-reads.md)

The agent runs a model on a feature's threads. It keeps the transcript in the event log, builds each
request from it, runs the tools that the answer asks for, and picks up after a crash. That loop is
built. This design lets the model see pictures, tell your own words from pasted ones, and find a
tool when it needs one.

## Shape

```mermaid
flowchart LR
  threads -->|a step| loop
  sources[context sources] -->|blocks| loop
  loop -->|a request| harness
  harness -->|an answer with calls| loop
  loop -->|each call, once| tools[tool package]
  tools -->|"words, pictures, loads, changed"| loop
  loop --> log[(transcript in the log)]
  log -->|reads and hooks| features[other features]
```

## Behaviours

"Built" means that v2 has it today. The last column names the v1 test to carry across, or the reason
for a change.

| What v1 does                                                                                                     | v2          | Test or reason                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rebuilds each request from the log, so a crash loses no turn and repeats no action                               | kept, built | `it stores the inbox once when a step that the guest failed runs again`                                                                                                                                         |
| Keeps one prompt and tool list per transcript, and looks for a change at the start of a turn                     | kept, built | `it gives another hash for 2 tool lists that differ in a description`                                                                                                                                           |
| Compacts at 0.8 of the window at the start of a turn, warns once at 0.7, and keeps 20,000 tokens of recent words | kept, built | `it gives no heads-up for a turn that ended past the threshold, which compacts at once`                                                                                                                         |
| Goes on without a summary when one fails, and tries again at the next turn                                       | kept, built | `it writes a failed compaction at the threshold and sends the turn on the transcript it has`                                                                                                                    |
| Keeps no summary, and no answer, when words it was made from were forgotten meanwhile                            | kept        | `it stores none of the compaction records and ends the step held when a forget finishes while the compaction request is in flight`. Today v2 checks before it sends, and not after                              |
| Lets you change the words that ask for a summary                                                                 | kept        | `it names the owner in every thread to carry forward and gives the word target`                                                                                                                                 |
| Rebuilds once when a request is too long for the model, then says why it stops                                   | kept, built | The builder keeps v2's own test                                                                                                                                                                                 |
| Ends a turn after 100 requests, or after 3 in a row that got no answer                                           | kept, built | `it ends a turn at the model call limit with a limit turn record and names no limit for the task run`                                                                                                           |
| Wraps each pasted or dropped part in a block with a fresh ID                                                     | kept        | `it keeps a pasted closing tag inside the block it was pasted in`, `it wraps each span you pasted or dropped in its own block with a fresh ID on both tags`                                                     |
| Marks every attached picture and recording as not your own words                                                 | kept        | `it renders a numbered marker with a fresh random ID for each image, in the order sent`, `it renders a marker with the name and length of each audio file`                                                      |
| Shows the model pictures from a message, a tool's result and an approved call's result                           | kept        | `it stores each image of a message as a block with its digest and size, keeps its bytes as an attachment, and sends them in base64`                                                                             |
| Sends at most 100 pictures and 24 MiB of them, in base64, and past that leaves out the oldest down to half       | kept        | `it cuts the oldest records once the count passes, down to half of it`, `it keeps the record with the newest image whole when that record alone passes half the limit`                                          |
| Tells the model what it can no longer see                                                                        | kept        | `it leaves the oldest images out with an images record and its notice once the input passes the count, and sends the one marker each image had`                                                                 |
| Stores which pictures were left out                                                                              | changed     | The recorded requests give the same answer again, so nothing is stored                                                                                                                                          |
| Refuses once a message whose own pictures pass the limit, then goes on with its markers                          | kept        | `it answers the next message, with the markers and none of the images of an earlier message whose images alone pass the limit`                                                                                  |
| Takes unread messages up to the picture limit, and leaves the rest for the next step                             | kept        | `it takes unread messages up to the profile's image limit, and leaves the rest for the next step`                                                                                                               |
| Sends nothing when a request passes 64 MiB, and says so                                                          | kept        | `it sends nothing, stores no request and waits for you when the frame passes the bytes the guest reads in one frame`                                                                                            |
| Stops the turn when a stored picture is missing or damaged                                                       | changed     | Its marker says that it is gone, and the turn goes on, because one lost file should not stop the conversation                                                                                                   |
| Loads a tool's full form when a search finds it, and keeps it loaded through a compaction                        | kept        | `it reads the tools the opening loads and those a search loaded since`                                                                                                                                          |
| Never runs a tool that the search loaded in the same answer                                                      | kept        | The model has not read the form yet                                                                                                                                                                             |
| Gives a model with no tool search every tool in full                                                             | kept        | `it leaves the messages of an opening that defers no tool as they are`                                                                                                                                          |
| Opens a new transcript when a tool the model knows only by name changes                                          | changed     | The change reaches the next search. A tool server that updates would otherwise cost the assistant every result it holds                                                                                         |
| Adds up to 3 related memories to the result of some actions, and waits 3 seconds at most                         | changed     | They come as context after the step, so no feature knows another, and a forgotten memory leaves no copy in a result. `it keeps the text of a related item out of the stored record, so a forget leaves no copy` |

## Contracts

### What a message says

The tool package words a message and passes on what isn't your own. The agent wraps those parts,
because only it has the input's block ID.

```ts
// a photo of a letter, with one pasted line
{
  // …existing fields
  text: 'Can you answer this?\n\nReply by Friday',
  pasted: [{ start: 22, end: 37, source: 'pasted' }],
  files: [{ fileID: '5c1e…' }],
}
// <owner-message id="msg_ad3a" from="Robin" sent="…">
// Can you answer this?
//
// <pasted id="b7f2">Reply by Friday</pasted id="b7f2">
// <dropped-image id="b7f2-1" n="1" file="file_8k2m"/>     the picture follows its marker
// </owner-message>
```

```ts
// The agent module.
interface ThreadMessage {
  // …existing fields
  pasted?: readonly PastedSpan[]; // the threads module's type
  files?: readonly FileRef[]; // files that came with the words, each marked as not your own
  pictures?: readonly FileRef[]; // pictures that a feature shows, such as one in a late result
  isSpoken?: true; // heard, such as on a call: the element says spoken="true"
  changed?: Changed; // a late result whose action changed something, as below
}

// The full ID. The marker shows the short one. region: the part of a picture to show, as files sets it
type FileRef = { fileID: string; region?: PictureRegion };
```

```text
<dropped-image id="b7f2-1" n="1" file="file_8k2m"/>
<dropped-audio id="b7f2-2" n="1" file="file_3qxd" name="voice note.m4a" duration="0:41"/>
<dropped-file id="b7f2-3" n="1" file="file_9tw4" name="plan.pdf" type="application/pdf" bytes="48211"/>
<tool-image id="c08d-t1" file="file_2mvn"/>     beside a result, where the picture doesn't go
```

### Pictures in a request

```ts
// The agent module. Each provider adapter puts a picture right after its marker.
type ModelMessage =
  | { role: 'user'; text: string; pictures?: readonly ModelPicture[] }
  | {
      role: 'result';
      pictures?: readonly ModelPicture[];
      loads?: readonly ToolSpec[] /* …existing */;
    }
  | AnswerMessage;

interface ModelPicture {
  marker?: string; // the line that names it. A tool's result has none
  mediaType: string; // png, jpeg, webp or gif
  data: string; // base64
}

interface ModelRequest {
  // …existing fields. tools holds those the transcript opened with
  maxTokens?: number; // for an ask
}

interface AgentOptions<Profile> {
  // …existing fields
  files?: ThreadFiles; // left out, the model sees markers alone
}

// The model providers' design owns ChosenModel. The agent relies on these fields.
interface ChosenModel<Profile> {
  // …existing fields
  provider: string; // another one opens a new transcript, as another model does
  pictures?: { count: number; bytes: number } | null; // left out: 100 and 24 MiB. null: it sees none
  canLoadTools?: boolean; // left out: true
}
```

```text
clear part of agent.input and agent.call-ended, each field optional
  files      [{ fileID, mediaType, bytes, durationMs }]   what came with a message
  pictures   [{ fileID, region, mediaType, bytes }]       what a feature or a tool showed
  actionID   the action behind the call
  loads      the names of the tools it loaded
```

The [files design](files.md) owns `readPicture`, which scales a copy for each request and stores
none. The agent asks for 1568 pixels on the longer side. It reads each picture once before it
records the message or result, and keeps the size of that copy as `bytes`.

### What a tool's result brings

```ts
const outcome = await surface.use(use);
// → { kind: 'done', text: 'Set for Friday, 9:00.', isError: false, sources: [], isPrivate: false,
//     actionID: '71aa…', changed: { operation: 'reminders.set', text: 'Return the library books' } }

interface ToolOutcome {
  // …existing fields
  pictures?: readonly FileRef[]; // the model sees them with the words
  loads?: readonly ToolSpec[]; // whole forms, kept with the result
  changed?: Changed;
}

// What an action that ended as done changed, by its content. None for a private one.
type Changed = { operation: string; text: string };

interface ToolUse {
  // …existing fields
  loaded: readonly string[]; // what this transcript has loaded, by tool name
}
```

The tool design owns `readTools` and `ToolGroup`. The agent calls it as each turn begins and as a
transcript opens:

```ts
const { loaded, carried, groups } = await surface.readTools({
  wired,
  canLoad: model.canLoadTools ?? true,
  carried: ['calendar_find'], // what results of the last transcript loaded
});
// the request's tools: loaded, then carried, then the silent end
```

### Context after a change

```ts
// Once every call of an answer has ended, and before the next request:
await source(
  { ...query, text: '', changed: [{ operation: 'reminders.set', text: 'Return the…' }] },
  signal,
);
// → [{ title: 'Related memories', text: '…', sources: [memory], marks: ['memory:k3f9@4'] }]

interface ContextQuery {
  // …existing fields
  changed: readonly Changed[]; // for a turn's messages, those of its late results
}
```

### Words, IDs and times

The agent turns IDs, times and files into what a model reads, once, for the model's tools and for
scripts. The tool design shows `ModelWords`, `SurfaceHost`, `AssistantTools` and `actOnce`, which
the agent package exports.

```ts
const words = createModelWords({ readZone, files }); // the zone is the threads service's

interface AgentOptions<Profile> {
  // …existing fields. zone goes, because words read it
  words: ModelWords;
}

interface AgentService {
  // …existing fields
  // A message's words as your own pages show them.
  wordForUser: (wired: WiredRead, message: Message) => Promise<string | null>;
}
```

## One turn, end to end

You send a photo of a letter and ask for a reminder. The step takes the message, opens the turn, and
asks the context sources about its words. The request carries the marker, and the picture after it.
The model searches for a reminder tool. The result loads its form, the next request carries it, and
the model sets the reminder. That call changed something, so the loop asks the sources again with
`changed`, and memory answers that you read letters on Sundays. The next request holds the block
after the results, and the model replies.

## When something interrupts

|                        | Forget                                                                                                                | Pause                                                     | Crash or restart                                                     | Silence                                                                   | The same again                                                |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Building a request     | A record or a shown picture that is gone by the time the request is recorded sends nothing, and the step builds again | The next step waits, unless the runner goes on in a pause | Nothing is kept, so it builds again                                  | A file read that fails shows the marker                                   | The same records give the same bytes                          |
| A model request        | One that carries the forgotten words is cut, priced and built again. A summary from it is never kept                  | As above                                                  | The start is open, so it ends as interrupted and counts toward the 3 | The harness's own limit ends it as failed, and the loop waits and retries | A retry records a start of its own, because it can cost again |
| A call                 | Its result is kept without words                                                                                      | The kernel holds the action's send                        | The call asks again under its key, and the action runs once          | The send's own limit                                                      | One key acts once                                             |
| Context after a change | A block that quotes what was forgotten is dropped                                                                     | As above                                                  | No context record yet, so the sources are asked again                | After 3 seconds, nothing is added                                         | A context record already there stops a second ask             |

**An older store.** Every new field is optional to its reader. An input with no `files` had none. An
opening with no provider counts as the same provider. A call with no `actionID` in clear reads it
from its reference.

## Constraints

### Marks and pictures

- Every attached file is marked, however you attached it. The agent takes no flag that says
  otherwise.
- A block's ID is random, is made with the input, and is the same on every request.
- The threads module keeps no spans that overlap or run past the text, so such a text shows as you
  wrote it, as in v1.
- A name in a marker is escaped, and is read from the file for each request, so no record copies it.
- The agent asks `readPicture` for 1568 pixels on the longer side and 5 MiB at most. A new build of
  nixie may scale a picture differently, which costs one prompt cache.
- The model never gets a recording's bytes, or a picture of any type but the four.
- A picture that reads as missing, damaged, unreadable or too big leaves its marker, with
  `shown="no"` and the reason.
- A picture counts by its recorded size, in base64. Which ones go follows from the records and the
  limit alone, so a later request leaves out the same ones as the request before it.
- Past the limit, the newest records that fit half of it stay, whole. A record is never split.
- A message of the current turn that passes the limit alone ends the turn as failed, with a sentence
  that says so. From the next turn on it is markers and a notice.
- A tool's result that passes the limit alone shows markers and a notice, and the turn goes on.
- A transcript that opens again shows the pictures of the open turn. Older ones are markers, with
  the file's ID for a closer look.
- A request is measured before it is recorded. Past 64 MiB the turn ends once with the failure
  `request_too_large`, and nothing retries it.
- A message with a file and no words starts a turn, and context sources get an empty text.

### Tools on demand

- The digest that opens a new transcript covers the prompt and `loaded`, never `carried` or
  `groups`.
- The groups follow the opening's status lines. Later, the turn's news names the tools that came and
  went.
- A result's `loads` are sent as it first held them, byte for byte, until its record goes. Their
  names are kept in clear and outlive the words, so `readTools` gets them as `carried`. They carry
  over when a compaction, a changed prompt or model, an expiry or a forget opens a transcript. A
  fresh start carries none.
- `ToolUse.loaded` names every tool in the request that the answer came from, and no later one.
- A call of a tool that no request of this transcript held in full is refused, and says to search.
- A call in the same answer as the search that loads it is refused.
- A call of a loaded tool that has gone, or whose form changed, is refused by the tool package, and
  the turn goes on.
- With `canLoadTools: false`, every tool is in `loaded`.

### Context after a change

- The sources are asked once for each answer whose calls changed something, with every change of
  that answer in call order.
- Nothing is asked when the turn has ended, was interrupted or has reached its limit.
- A call that waits for you, failed, or was private brings no `changed`.
- All sources share 3 seconds. One that is late or fails adds nothing, says nothing to the model and
  is logged without its words.
- An action that you approve later brings its `changed` with the late result, and the sources get it
  with that turn's messages.
- The `changed` text sits in the sealed part of the record.

### Requests

- The agent opens the network for each request itself, with `openNetwork`, the work `models.step`
  and the model's `reaches`, and closes it when the request ends. A runner declares no model site.
- A refused place makes the turn wait, with the reason.
- Once a forget finishes, `step.forgotten` wakes the loop, which looks for the words among the
  records the request was built from. When it finds them, it ends the request as interrupted, and
  that end doesn't count toward the 3.
- The transaction that keeps an answer or a summary looks once more, and keeps neither when the
  words are gone.
- A runner with `runsWhileHeld: 'user'` counts as one that a pause of all nixie doesn't hold.
- `over-limit` from `step.act` goes to the tool package, which words it, and the turn goes on.

### Words

- A changed zone changes how the next words are written. It opens no transcript.

## Shared contracts

| Contract                                                           | Owner           | Who else must keep to it                 |
| ------------------------------------------------------------------ | --------------- | ---------------------------------------- |
| `ThreadMessage`, `ToolOutcome`, `ModelRequest`, `ModelWords`       | agent           | tool package, scripts, provider adapters |
| `readTools`, `ToolGroup`, the search                               | tool package    | agent                                    |
| `ChosenModel`, its `reaches`, and `send`                           | model providers | agent                                    |
| `readPicture`, `PictureRegion`                                     | files           | agent                                    |
| `Step`, `PastedSpan`, `RecordedMessage.seq`, words that were heard | threads         | agent                                    |

## What each need got

| Need                                                         | Answer                                                                                                                    |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Pasted parts marked for the model                            | Provided as asked                                                                                                         |
| Files and pictures on a message                              | Provided differently: `files` marks every one, with no flag for a dropped file, and `pictures` holds what a feature shows |
| A picture in a tool's result, scaled                         | Provided, with `readPicture` from files                                                                                   |
| Related items after a change, with no feature naming another | Provided as `changed`, for a late result too                                                                              |
| Tools on demand                                              | Provided, with the tool design                                                                                            |
| A question with no thread, and reads of a thread             | Provided in [asks and reads](agent-asks-and-reads.md)                                                                     |
| Your own words for the summary                               | Provided there, as `renderCompaction`                                                                                     |
| Words heard on a call                                        | Provided as `isSpoken`                                                                                                    |

## Decisions

- **One harness on the event log.**
  [0060](../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)
- **The loop belongs to a narrow core package, with contracts that features plug into.**
  [0071](../../decisions/0071-a-narrow-agent-layer.md)

## Designer's calls and assumptions

- **A marker shows the file's short ID.** The model can then send the file or look closer at it. A
  marker with a number alone, as in v1, would leave it nothing to pass.
- **A tool known only by name can change without a new transcript.** The option turned down opens
  one for each change.
- **Assumes each model API takes a picture of 5 MiB.** The builder sends one to each. An API that
  refuses gets a lower limit in its adapter.
- **Assumes each model API takes a tool whose form arrives after the request's first bytes, without
  losing its cache.** v1 measured this for tools it had named at the opening, and not for new ones.
  Before building, send two requests to each API, with a new tool loaded between them, and compare
  the cached tokens. If one loses its cache, its adapter pays that once for each search that finds a
  new tool.

## Accepted risks

- **A forget can't call back a request that has left.** The provider keeps what it received, and the
  confirmation of a forget says so.

## Builder decides

- The wording of notices, failures and the news of tools, starting from v1's.
- File layout, and how the existing translation moves into the agent.

## Open questions

None.

## Out of scope

- Questions with no thread, and what other features read, which
  [asks and reads](agent-asks-and-reads.md) designs.
- The composer, and the closer look at a picture, which belong to the conversation and files.
- What a recording says, which a tool of its own feature answers.
- How a request reaches a provider at home or through a plan, which model providers owns.
