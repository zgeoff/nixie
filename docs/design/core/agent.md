# The agent

- **Decision records:** [0015](../../decisions/0015-own-compaction.md),
  [0060](../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md),
  [0071](../../decisions/0071-a-narrow-agent-layer.md)
- **Read with:** [outside access](outside-access.md),
  [events and forgetting](events-and-forgetting.md),
  [what a message shows the model](agent-pictures.md),
  [asks and reads](../../architecture/asks-and-reads.md)

The agent runs a model on a feature's threads. It keeps the transcript in the event log, builds each
request from it, runs the tools that the answer asks for, and picks up after a crash. That loop is
built. This design lets the model find a tool when it needs one, tells it what it changed, and makes
a turn wait when its model can't be reached.

## Shape

```mermaid
flowchart LR
  threads -->|a step| loop
  sources[context sources] -->|blocks| loop
  loop -->|a request| harness
  harness -->|an answer with tool uses| loop
  loop -->|each tool use, once| tools[tool package]
  tools -->|"words, pictures, loads, changed"| loop
  loop --> log[(transcript in the log)]
  log -->|reads and hooks| features[other features]
```

## Behaviours

"Built" means that v2 has it today. The last column names the test that covers it, under v1's title
where the two match, or the reason for a change.

| What v1 does                                                                                                                                                            | v2             | Test or reason                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rebuilds each request from the log, so a crash loses no turn and repeats no action                                                                                      | kept, built    | `it stores the inbox once when a step that the guest failed runs again`                                                                                                                                                                                                                                                                                          |
| Keeps one prompt and tool list per transcript, and looks for a change at the start of a turn                                                                            | kept, built    | `it gives another digest for 2 tool lists that differ in a description`                                                                                                                                                                                                                                                                                          |
| Compacts at 0.8 of the window at the start of a turn, warns once at 0.7, and keeps 20,000 tokens of recent words                                                        | kept, built    | `it gives no heads-up for a turn that ended past the threshold, which compacts at once`                                                                                                                                                                                                                                                                          |
| Goes on without a summary when the model gives none, and tries again at the next turn                                                                                   | kept, built    | `it answers on the transcript it has when the compaction at the threshold ends with $title, and compacts again in the next turn`                                                                                                                                                                                                                                 |
| Keeps no summary, and no answer, when words it was made from were forgotten meanwhile                                                                                   | kept, built    | `it stores none of the compaction records and ends the step held when a forget finishes while the compaction request is in flight`                                                                                                                                                                                                                               |
| Lets you change the words that ask for a summary                                                                                                                        | kept           | `it frames the instruction in v1's compaction element, with the owner's name and a word target`                                                                                                                                                                                                                                                                  |
| Rebuilds once when a request is too long for the model, then says why it stops                                                                                          | kept, built    | The builder keeps v2's own test                                                                                                                                                                                                                                                                                                                                  |
| Ends a task's turn after 100 requests, or after 3 in a row with no answer. The conversation has no such limit, and stops only after 3 that a restart or its sandbox cut | kept, built    | `it ends the turn at the request limit`                                                                                                                                                                                                                                                                                                                          |
| Takes at most 64 messages in one request, and ends the batch at a task's brief                                                                                          | kept           | `it applies the batch limit to the messages before a brief`, `it cuts the batch after an unread brief, so a message behind it waits for the next turn`                                                                                                                                                                                                           |
| Tells the assistant once, at its next turn, that nixie was restored and from which copy                                                                                 | kept           | `it names the backup time, and says in a second sentence that nothing after it is known`                                                                                                                                                                                                                                                                         |
| Sends nothing when a request passes 64 MiB, and says so                                                                                                                 | kept           | `it sends nothing, stores no request and waits for you when the frame passes the bytes the guest reads in one frame`                                                                                                                                                                                                                                             |
| Loads a tool's full form when a search finds it, and keeps it loaded through a compaction                                                                               | kept           | `it sends each form that a search loaded from that result on, in the form it loaded with`, `it keeps a tool that a search loaded through two compactions`                                                                                                                                                                                                        |
| Never runs a tool that the search loaded in the same answer                                                                                                             | kept           | The model has not read the form yet                                                                                                                                                                                                                                                                                                                              |
| Gives a model with no tool search every tool in full                                                                                                                    | kept           | `it gives every tool in full, and names no group, to a model that loads none`                                                                                                                                                                                                                                                                                    |
| Opens a new transcript when a tool the model knows only by name changes                                                                                                 | changed        | The change reaches the next search. A tool server that updates would otherwise cost the assistant every result it holds                                                                                                                                                                                                                                          |
| Adds up to 3 related memories to the result of some actions, and waits 3 seconds at most                                                                                | changed        | They come as context after the step, so no feature knows another, and a forgotten memory leaves no copy in a result. `#addRelatedMemory keeps the text of a related item out of the stored result, so a forget leaves no copy`                                                                                                                                   |
| Tells the assistant at its next turn what happened outside the conversation, such as a restart on a new version                                                         | changed, built | It leaves out a restart before the assistant's first turn                                                                                                                                                                                                                                                                                                        |
| Opens a shortened transcript with the recent messages, one to a line                                                                                                    | changed, built | Each message reads as it did when it was first sent. After a forget, the assistant is told that its earlier tool calls and results are gone                                                                                                                                                                                                                      |
| Asks for a summary in words that name the persona, the pinned memory and event IDs                                                                                      | changed, built | The words name message IDs in place of event IDs, because `log_read` opens a message by its ID. Only your own messages show one, so the words ask to describe any other passage. They name neither the persona nor the pinned memory. They ask for the ID of anything saved that holds a position in full, and leave out what the next session opens with anyway |

## Contracts

### The steps of a turn

```ts
// Threads owns StepEnd. A retry and a wait belong to the open turn, and an idle wake doesn't.
return { nextAtMs, isTurnOpen: true };

// Why a turn waits. The step shows the text and looks again each minute, and when a choice, a
// connection or a rule changes.
type ModelWait =
  | { kind: 'sandbox-host' }
  | { kind: 'model'; provider: string | null; text: string } // from readModel
  | { kind: 'place'; origin: string; text: string }; // your rules refuse where the model is

interface AgentOptions<Profile> {
  // …existing fields
  model: AgentModel<Profile>; // models.buildAgentModel() gives it whole
  scrubber: Pick<SecretsService, 'scrubText' | 'scanText'>; // the secrets service itself
  silentAfterMs?: number; // 15 minutes when left out. Any event of the stream starts it again
}

interface AgentModel<Profile> {
  readModel: (
    wired: WiredRead,
    asked: { feature: string; threadID: string; inTurn?: ModelChoice },
  ) => Promise<ChosenModel<Profile> | ModelWait>;
  wakesOn?: readonly string[]; // subject types. A write on one makes each turn that waits look again
  onRequestPriced?: (wired: WiredTx, end: PricedRequest) => Promise<void>;
  onRequestSent?: (sent: SentCopy, transactions: HookTransactions) => Promise<void>; // before its bytes leave
  asks?: { readModel; atOnce?: number }; // left out, a feature's ask answers that it has no model
}

// ModelChoice is the whole choice a turn began with, such as its effort. Its fields are in
// model-providers.md, and the agent module declares it. isCurrent goes from ChosenModel.

// A failed request gains two fields.
type FailedRequest = {
  /* …existing */
  retryAtMs?: number;
  isFree?: true; // the provider refused it before it began to answer, or never got it
};
```

```text
clear part of each event, each field optional but zone
  agent.input            zone (for a message), wokeAtMs, endsBatch, and the fields in agent-pictures.md
  agent.context          zone, as in agent.news, agent.task-state, agent.heads-up and agent.renewed.
                         afterRequestID, on what the sources gave after a change
  agent.news             restoredCopyID, the newest copy that the model was told of
  agent.opened           zone, provider, carried (the names of the tools carried in)
  agent.request-started  choice, the whole ModelChoice. The turn keeps the newest one
  agent.tool-use-ended   actionID, hasChanged, loads (the names of the tools it loaded)
  agent.request-ended    cutBy 'restart' | 'forget' | 'user', retryAtMs
  agent.compacted        zone, null only in an import, cause, only 'threshold' so far, and tokensBefore. A read derives what the summary left
sealed part
  agent.opened           tools, as built: the whole form of each tool that started loaded or was carried in, with its catalog
  agent.opened           groups, each with its name, about, isFromOutside and waiting
  agent.tool-use-ended   changed, loads (the whole form of each tool it loaded)
  agent.input            changed, from a late result
```

### What a tool's result brings

```ts
const outcome = await surface.use(use);
// → { kind: 'done', text: 'Set for Friday, 9:00.', isError: false, sources: [], isPrivate: false,
//     actionID: '71aa…', changed: { operation: 'reminders.set', text: 'Return the library books' } }

interface ToolOutcome {
  // …existing fields. kind gains 'over-limit', as does the outcome in agent.tool-use-ended
  pictures?: readonly FileRef[]; // the model sees them with the words
  loads?: readonly ToolSpec[]; // whole forms, kept with the result
  changed?: Changed;
}

// What an action that ended as done changed, by its content. None for a private one.
type Changed = { operation: string; text: string };

interface ToolUse {
  // …existing fields
  // the tools in the request that the answer came from, each in the form the model read. null when that
  // request's opening has lost its words, so nixie can't tell
  loaded: readonly ToolSpec[] | null;
}
```

`ToolSurface.findOperation` gives the operation behind a tool's name, so a turn that a restart cut
can read what became of each use. The agent calls `readTools` as each turn begins and as a
transcript opens:

```ts
const surface = tools.forStep(step); // one for each step
const { loaded, carried, groups } = await surface.readTools({
  wired,
  canLoad: model.canLoadTools ?? true,
  carried: ['calendar_find'], // what the last transcript held: carried into it, or loaded by a result
});
// the request's tools: loaded, then carried, then the silent end
```

### Context after a change

```ts
// Once every tool use of an answer has ended, and before the next request:
await source(
  { ...query, text: '', changed: [{ operation: 'reminders.set', text: 'Return the…' }] },
  signal,
);
// → [{ title: 'Related memories', text: '…', sources: [memory], shownItems: ['memory:5c1e…@4'] }]

interface ContextQuery {
  // …existing fields
  zone: string; // the zone the step read, for each time a source writes
  changed: readonly Changed[]; // for a turn's messages, those of its late results
}
```

### Words, IDs and times

The agent turns IDs, times and files into what a model reads, once, for the model's tools and for
scripts. The agent package exports these types, `createModelWords` and `actOnce`.

```ts
const words = createModelWords({ readZone: threading.readZone, files }); // files: null shows IDs alone

// The tool sets, in order. Each is one way for a model to use nixie's operations. tool-surface.md
// holds the contract of AgentSurface, and of the step it gets.
interface AgentOptions<Profile> {
  // …existing fields
  startsLoaded: 'all' | readonly string[]; // what every tool set shows from the start, by operation
  surfaces: readonly AgentSurface[];
}

// A feature that brings a tool set names it here, so nixie refuses to start with only one of the two.
defineFeature()({ name: 'scripts', uses: { surface: agent.surfaces.use(surface) } /* … */ });

interface ModelWords {
  readZone: (wired: WiredRead) => Promise<string>; // for the loop, once a step
  resolveInput: (
    schema: JsonObject,
    input: unknown,
    at?: { zone?: string; wired?: WiredRead },
  ) => Promise<TranslatedInput>;
  // outside: each text that came from outside nixie. modelTexts: each text that a model wrote,
  // unless it may be from outside too. Each entry says where its text sits
  resolveOutput: (
    schema: JsonObject,
    value: unknown,
    reader: WordsReader,
  ) => Promise<{
    value: unknown;
    outside: readonly { path: Path; value: string }[];
    modelTexts: readonly { path: Path; value: string }[];
  }>;
  buildSchema: (schema: JsonObject) => JsonObject; // a time field says "local time", and never the zone's name
}

interface WordsReader {
  threadID: string | null; // whose files it may name
  times?: 'shown' | 'exact'; // a model reads shown times, the default, and a script exact ones
  zone?: string;
  wired?: WiredRead;
}

interface AgentOptions<Profile> {
  // …existing fields. zone goes, because words read it
  words: ModelWords;
}

interface AgentService {
  // …existing fields
  // For what a new wait just missed, which is no delivered message and has no sender. A read that fails
  // gives a sentence that says so, and the wait stands.
  wordMessage: (wired: WiredRead, recent: Recent, threadID: string) => Promise<string | null>;
  // For your own pages. It gives the message type's words for you. When the type has none, it gives the
  // words that the model of the thread `threadID` reads.
  wordForUser: (wired: WiredRead, message: Message, threadID: string) => Promise<string | null>;
}
```

## One turn, end to end

You send a photo of a letter and ask for a reminder. The step takes the message, opens the turn, and
asks the context sources about its words. The request carries the marker, and the picture after it.
The model searches for a reminder tool. The result loads its form, the next request carries it, and
the model sets the reminder. That action changed something, so the loop asks the sources again with
`changed`, and memory answers that you read letters on Sundays. The next request holds the block
after the results, and the model replies.

## When something interrupts

|                        | Forget                                                                                                                | Pause                                                     | Crash or restart                                                              | Silence                                                                                                                                              | The same again                                                |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Building a request     | A record or a shown picture that is gone by the time the request is recorded sends nothing, and the step builds again | The next step waits, unless the runner goes on in a pause | Nothing is kept, so it builds again                                           | A file read that fails shows the marker                                                                                                              | The same records give the same bytes                          |
| A model request        | One that carries the forgotten words or picture is cut, priced and built again. A summary from it is never kept       | It ends, and the turn goes on as its runner says          | The start is open, so it ends with `cutBy: 'restart'` and counts toward the 3 | A sandbox that stops answering ends it. So does a provider that sends nothing for `silentAfterMs`, as `server_error`, and the loop waits and retries | A retry records a start of its own, because it can cost again |
| A tool use             | Its result is kept without words                                                                                      | The kernel holds the action's send                        | The call asks again under its key, and the action runs once                   | The send's own limit                                                                                                                                 | One key acts once                                             |
| Context after a change | A block that quotes what was forgotten is dropped                                                                     | The turn's next step asks                                 | No context record yet, so the sources are asked again                         | After 3 seconds, nothing is added                                                                                                                    | A context record already there stops a second ask             |

**An older store.** A tool use with no `actionID` in clear reads it from its reference. A request
that ended with no `cutBy` and no error counts as cut by a restart. The digest of an older opening
covers every tool, so each open transcript is followed by a new one, once.

**An imported summary.** It has a null zone, and shows its time in the zone of the opening it is
sent with.

## Constraints

### Tools on demand

- The digest that opens a new transcript covers the prompt and `loaded`, never `carried`, `groups`
  or the `catalog` of a tool, which lists what the tool can call.
- The groups follow the opening's status lines. Later, the turn's news names the tools that came and
  went, and the names that a `catalog` gained or lost.
- A result's `loads` are sent as it first held them, byte for byte, until its record goes. Their
  names outlive the words, so `readTools` gets them as `carried`. They carry over whenever a
  compaction, a changed prompt or model, an expiry or a forget opens a transcript. A fresh start
  carries none.
- `ToolUse.loaded` holds every tool in the request that the answer came from, and no later one. With
  `null`, the use goes on, and the operation's own checks still stand.
- A use of a tool that no request of this transcript held in full is refused, and says to search. A
  use in the same answer as the search that loads it is refused too.
- The tool package decides on a use of a loaded tool that has changed since. It checks the input
  against the form of now, and refuses with that form only when the input no longer fits. A tool
  that has gone is refused. The turn goes on.
- Every request of a transcript sends the forms that its opening kept. At the start of a turn,
  `readTools` only shows whether `loaded` or the groups changed.
- A group's line from outside nixie is on one line in quotes and says where it comes from.
- When the model never sees a turn again, the news told in it is told once more.
- With `canLoadTools: false`, every tool is in `loaded`, those with a trigger field too. Otherwise a
  tool with a trigger field is never in it.

### Context after a change

- The sources are asked once for each answer whose tool uses changed something, with every change of
  that answer in order.
- Nothing is asked when the turn has ended, was interrupted or has reached its limit.
- An action that waits for you, failed, or was private brings no `changed`.
- All sources share 3 seconds. One that is late or fails adds nothing, says nothing to the model and
  is logged without its words. At a turn's start, a failed source still says so to the model.
- Forgetting what an action's result came from also erases each block given for its change, even a
  block that names no source.
- The loop keeps a context record even when no source answered, so a restart doesn't ask again. The
  record names the request whose answer made the change. A message that joined the turn meanwhile
  still gets a context of its own.
- An action that you approve later brings its `changed` with the late result, and the sources get it
  with that turn's messages.

### Requests

- A request takes at most 64 messages, and ends at a message whose type has `endsBatch`. What is
  left unread opens the next turn, even when it wakes nobody, and nothing that came after it joins
  the turn that is open. A pause, a hold or a stop keeps that turn back, as it does any other.
- News and forgotten messages don't count toward the 64. News right behind a task's brief comes with
  it.
- A brief that wakes nobody waits for its task's time. The request then takes the messages up to the
  one that wakes the thread, and ends there.
- While a turn whose request is full waits to try its model again, the messages behind it start no
  step. In the conversation, a message from you or Retry brings one try at once.
- A request is measured before it is recorded. A provider with a limit names it in
  `ModelProvider.maxRequestBytes`, and a sandboxed one carries at most 64 MiB. Past that the turn
  ends once with the failure `request-too-large`, and nothing retries it. A request for a summary
  that is too large ends the turn the same way.
- The agent opens the network for each request itself, with `openNetwork`, the work `models.step`
  and the model's `reaches`, and closes it when the request ends. A runner declares no model site.
  The network opens in the name of `ChosenModel.owner`, so the action that connected the provider
  can cover the place.
- A turn keeps the choice it began with, and passes it as `inTurn`. A turn that waits for a model or
  a good key doesn't, so a new choice lets it go on.
- A request that ends as `auth` ends no turn and counts as no try, in a task too. The hook that
  hears of the end runs in the same write, so the step's next `readModel` answers with the wait.
- `ToolUse.signal` aborts when you interrupt the turn, and when the step ends. The action that the
  tool runs hears the interrupt too. After a restart, nixie only looks up the open uses of a turn
  that you had interrupted, and their signal has already aborted.
- A retry waits for the later of `retryAtMs` and the loop's own wait, also after a restart. nixie
  waits no longer than a day on a provider's word, and a new message or Retry in the conversation
  tries at once.
- That wait holds up only requests to the provider that failed, with the key it failed with. When
  the turn moves to another provider, or you connect a new key, the wait no longer counts.
- When a turn moves to another model, the new transcript keeps the turn's answers, calls and
  results, without the reasoning of the old model. The provider adapter gives them the shape that
  the new model takes. When one of them is forgotten or expires, the transcript is rebuilt without
  any of them, and says that they are gone. When an earlier rebuild of the turn already took calls
  out, the new transcript holds none of the turn's calls and says so.
- Only `cutBy: 'restart'` counts toward the 3.
- A forget wakes the loop through `step.forgotten`. The loop looks for a record the request was
  built from that lost its words, and for a picture it carries that is gone. When it finds either,
  it ends the request with `cutBy: 'forget'`. Otherwise the request goes on.
- The transaction that keeps an answer or a summary looks for both once more, and keeps neither when
  either is gone.
- nixie asks for a summary at the end of the live transcript, with the same prompt, tools and
  messages as a turn, so the request reads from the prompt cache. It never copies the transcript
  into a separate request.
- A request too long for the model rebuilds the transcript once. The second time, the turn stops and
  says why.
- `over-limit` from `step.act` goes through `actOnce` to the tool package, which words it. The turn
  goes on.

### News

- The agent keeps the idle clock, because it knows when a turn ends. No feature or distribution
  keeps one of its own.
- The first turn after a resume says from when to when nixie was held, when that held back a message
  other than yours. A conversation that you talked to in the pause hears it too.
- After a restore, each lasting thread's next turn says once when nixie was restored, when the copy
  was made, and that nothing after the copy is known. It says so even when you resumed before that
  turn. It comes from the hold, writes no message and wakes nobody. A thread that opened after the
  restore says nothing.
- A turn that the restore cut hears the same news before its next request, also on a task's thread.
  Without that news, the model could ask again for something that went out after the copy was taken.
- A tool use that the model asked for before a restore, with no action recorded for it, ends as
  unknown when its operation may reach outside. nixie doesn't run it, because it may have gone out
  after the copy was taken. The model reads that nixie doesn't know whether it ran. A use that
  changes only the store runs once in the restored store.
- `healthCheck` isn't ready once the conversation's turn gives up, or at the first refused model
  credential. Its reason gives the count and the kind of failure. It is read from the log, so a
  restart keeps it, and the model's next answer clears it. Its weight is `advice`. The distribution
  names the conversation in `watchedThreadID`.

### Words

- When a request shows a record's time, the record keeps the zone it was written in, and every
  request shows the time in that zone. The end of a tool use keeps no zone, because its text is
  already worded. A changed zone changes only the next words, and opens no transcript.
- A step reads the zone once and passes it to every tool use.
- A lasting thread's records stay in memory between its steps, without their words. A step then
  reads only what came since, and the records that a forget erased. Its request opens recent
  messages in pages that double, back to the newest summary. So a message costs about the same on a
  long thread:

  | Turns on the thread | One message, at the median | Reads | Writes |
  | ------------------- | -------------------------- | ----- | ------ |
  | none                | 345 ms                     | 248   | 74     |
  | 1,000               | 328 ms                     | 302   | 74     |
  | 2,000               | 485 ms                     | 302   | 74     |

  The model was scripted, the store was a file on disk, and the machine was busy, which moves the
  time more than the turns do. Keeping one action took 28 to 30 ms there, with the standard rules
  and with 200 more. On a quiet machine it takes 19 to 20 ms on disk, and about 15 ms in memory. The
  target is 20 ms.

- The agent binds the host's short IDs as it starts. A call of `ModelWords` before that throws.
- The agent declares `ThreadFiles` itself, and finds files, IDs and times in a value with the
  kernel's walk. It imports nothing from files.

## Shared contracts

| Contract                                                                   | Owner                      | Who else must keep to it                 |
| -------------------------------------------------------------------------- | -------------------------- | ---------------------------------------- |
| `ToolOutcome`, `ModelRequest`, `ModelWords`, `AgentSurface`, `SurfaceStep` | agent                      | tool package, scripts, provider adapters |
| the search by words, the areas, and the mark of what starts loaded         | agent                      | tool package, scripts                    |
| `ChosenModel`, its `reaches`, `send`, and the wait's text                  | model providers            | agent                                    |
| `cutBy`, `retryAtMs`, `ModelWait`                                          | agent                      | model providers                          |
| `readZone`                                                                 | threads                    | agent, through `ModelWords`              |
| `HealthCheck`, `Host.restoredFrom`, the walk of a value                    | the kernel                 | agent                                    |
| `Step`, `StepEnd`, `OverLimit`, `endsBatch`                                | [threads](thread-steps.md) | agent                                    |

## Designer's calls and assumptions

- **A tool known only by name can change without a new transcript.** The option turned down opens
  one for each change.
- **15 minutes of silence ends a request.** A model can think for minutes without a word, so a short
  limit would cut good answers. The builder measures the longest silence of each provider at its
  highest thinking level, and raises the default when one comes near. Bun's own `fetch` ended a
  stream after 5 minutes of silence in a test, so each hop between the loop and the provider passes
  `timeout: false`, in the sandbox too. A test holds a stream silent for longer than that and still
  gets the answer.
- **Tool results stay in the transcript until a compaction.** Turned down: clearing old ones sooner.
  Regular wakes keep the prompt cache warm, and a change in the middle of the transcript loses it.
- **Assumes each model API takes a tool whose form arrives after the request's first bytes, without
  losing its cache.** v1 measured this for tools it had named at the opening, and not for new ones.
  Before building, send two requests to each API, with a new tool loaded between them, and compare
  the cached tokens. If one loses its cache, nixie still loads tools and pays that once for each
  search that finds a new tool. Only an API that refuses such a tool gets `canLoadTools: false`.

  | API                                       | Takes a tool loaded later | Cached tokens on the request after the load |
  | ----------------------------------------- | ------------------------- | ------------------------------------------- |
  | Anthropic Messages, on a Claude plan      | yes                       | kept: 26,494 read, 193 written              |
  | OpenRouter, `anthropic/claude-haiku-5.5`  | yes                       | lost once: 25,828 written, then read        |
  | OpenRouter, `openai/gpt-6-luna`           | yes                       | lost once: 17,637 written, then read        |
  | OpenAI Responses, with a key or on a plan | not checked               | not checked                                 |

  Every API that was checked took the tool, so none of their models sets `canLoadTools: false`. An
  Anthropic key uses the same API as a Claude plan and was not checked by itself.

## Accepted risks

- **A forget can't call back a request that has left.** The provider keeps what it received, and the
  confirmation of a forget says so.

## Builder decides

- The wording of notices, failures and the news of tools, starting from v1's.
- How the existing translation moves into the agent.

## Out of scope

- Questions with no thread, and what other features read, which
  [asks and reads](../../architecture/asks-and-reads.md) describes.
- Marks, files and pictures in a message, which [what a message shows the model](agent-pictures.md)
  designs.
- How a request reaches a provider at home or through a plan, which model providers owns.

## Build order

1. `ModelWords` and `AgentSurface`, with the translation moved in, beside the tool package. The zone
   goes on each record in the same change.
2. `cutBy`, `retryAtMs`, the waits, `inTurn` and `silentAfterMs`, with model providers and once
   threads has `step.forgotten`.
3. The 64 messages, `over-limit` and the news, once [thread steps](thread-steps.md) has its parts.
4. [What a message shows the model](agent-pictures.md).
5. The check of each API with two requests, then tools on demand.
6. Context after a change.

First tests: a refused key makes the turn wait once and go on when the key is replaced; a tool
loaded once is still callable after two compactions; a forget during a request keeps no answer.

## Done when

- [ ] The same records give the same bytes across a restart and a change of zone.
- [ ] A refused key shows its text once, costs no try, and the turn goes on after you reconnect.
- [ ] A forget of a message or a result while a request is out keeps no answer and counts no try. A
      forget of something else leaves the request running.
- [ ] A provider that says nothing ends within the limit, and the thread goes on.
- [ ] A search loads a tool, and the next answer can use it. A use in the same answer is refused.
- [ ] After a restore, the assistant says so once, and no thread woke for it.
- [ ] After a restore, a tool use that the copy holds with no action sends nothing, and one that
      changes only the store runs once.
- [ ] Each API's cache check is written down, with `canLoadTools` set to match.
- [ ] Each v1 test named under Behaviours passes on v2.
