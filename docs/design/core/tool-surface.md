# The assistant's tools

- **Decision records:** [0070](../../decisions/0070-a-distribution-chooses-the-model-tools.md),
  [0071](../../decisions/0071-a-narrow-agent-layer.md)
- **Read with:** [scripts](scripts.md), the other way to give a model the same operations, and
  [sends](sends.md), whose outcomes this piece words

The tool package turns the operations a thread may use into tools for a model, and turns what became
of each call into words. It is `@heynixie/tool-surface`, so that any distribution can use it. Today
it sits inside the standard distribution, puts every tool's form in each prompt, and opens a new
transcript each time that list changes. When a read fails for a moment, it stores "could not show
the result" for good. This design settles those, and gives a runner that isn't the agent the same
tools.

## Shape

```mermaid
flowchart LR
  kernel["the kernel's operations"] -->|listOffered| surface[tool surface]
  words["ModelWords, in the agent"] -->|IDs, times, forms| surface
  words --> scripts[script surface]
  surface -->|readTools, use| agent[agent]
  surface -->|forStep| runner[a runner with no agent]
  scripts -->|"adds execute"| agent
  distribution -->|names, gate, wording| surface
```

## Behaviours

| What v1 does                                                            | v2      | v1 test to carry across, or the reason for a change                                                                                                                 |
| ----------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Starts a transcript with a few tools, and lists the rest by name        | kept    | `it defers a tool whose definition leaves out that the session loads it`                                                                                            |
| Lets the model search for tools, which loads up to 5 of them            | kept    | `it reads no loads from a search that was refused`, and the tests of `pickSearchMatches`                                                                            |
| Scores a match in a name 3, in an argument 2, and in the text 1         | kept    | the tests of `pickSearchMatches`                                                                                                                                    |
| Refuses a call of a tool that no search has loaded, and says what to do | kept    | The refusal keeps v1's words                                                                                                                                        |
| Keeps a loaded tool callable after a compaction                         | kept    | The compaction cases of `run-loop-step.heavy.test.ts`                                                                                                               |
| Puts the search tool last, and never defers it                          | kept    | `it puts the search tool last, unflagged, when every listed tool is deferred`                                                                                       |
| Gives every tool in full when tool search is off for a model            | kept    | `it flags no tool and offers no search tool when tool search is off`                                                                                                |
| Shows one line for each group of tools, in the system prompt            | changed | The line moves to the opening block, so a server that connects doesn't change the prompt. `it gives no line for a feature that has no tool in the list` still holds |
| Uses a connected server's own description as its line                   | kept    | `it uses the description of an MCP server from the config`                                                                                                          |
| Keeps a list in the core of which tools belong to which group           | changed | Each feature gives its own line, so the core names no feature                                                                                                       |
| Keeps a newly registered tool out until the next transcript             | changed | The model hears of it on its next turn, and a search finds it                                                                                                       |
| Shows the model a picture that a tool returned                          | kept    | A picture in a server's reply, and up to 4 from a code run                                                                                                          |

v2 already has the forms, the short IDs, the markers around text from outside, the times and the
words of results. Their tests move with the code.

## Contracts

### What a distribution writes

```ts
const words = createModelWords({ readZone, files }); // the agent's. Scripts take the same value

const agent = createAgent({
  words,
  // …
  buildSurface: (host) =>
    createToolSurface(host, {
      startsLoaded: ['memory.recall', 'web.search'], // the rest wait for a search
      tools: { 'kernel.withdraw': { name: 'proposal_withdraw' } },
      gate: skills.gate,
      threadNames, // what to call a thread in a sentence
      wordRuling: rules.renderHeld,
      ownerName: config.ownerName,
      triggers: threads.triggers,
      collectShown,
      log,
    }),
});
```

```ts
function createToolSurface(host: SurfaceHost, options: ToolSurfaceOptions): AssistantTools;

interface ToolSurfaceOptions {
  startsLoaded: readonly string[] | 'all'; // operations, by full name
  tools?: Record<string, { name?: string; description?: string }>; // left out: the operation's own
  gate?: InstructionGate; // left out: nothing has instructions to read first
  threadNames: (wired: WiredRead, threadID: string) => Promise<ThreadNames>;
  wordRuling?: (reason: RulingReason) => string | null; // null or left out: reason.text, as it is
  ownerName: string;
  triggers?: ReadTriggers; // as built
  collectShown?: CollectResultMarks; // as built, under a plainer name
  log: Log; // the kernel's. Each fault gives the operation and the error's class, and no words
}

interface ThreadNames {
  self: string; // 'this conversation', or 'this task'
  other: string; // 'the conversation', or 'the task tsk-4k2p'
}

// The agent module, because scripts add to it too.
interface AssistantTools extends AgentSurface {
  forStep: (step: ToolStep, options: { list: 'fixed' }) => ToolSurface;
}
```

### What the agent gives and takes

The agent owns these types, and the one translation of IDs, times and files. The tool package owns
`readTools` and `ToolGroup`.

```ts
// The agent module.
interface SurfaceHost {
  findOperation: (operation: string) => Listing | null; // as built
  words: ModelWords;
  newFence: () => string; // 12 hex characters, from the distribution and never the kernel's IDs
}

interface ModelWords {
  resolveInput: (schema: JsonObject, input: unknown) => Promise<TranslatedInput>;
  resolveOutput: (schema: JsonObject, value: unknown, reader: WordsReader) => Promise<unknown>;
  buildSchema: (schema: JsonObject) => JsonObject; // the form as a model reads it
}

type TranslatedInput =
  | { kind: 'translated'; value: unknown }
  | { kind: 'invalid'; issues: readonly { path: readonly (string | number)[]; message: string }[] };

interface WordsReader {
  threadID: string | null; // whose files may be named, or null for none
  times: 'shown' | 'exact'; // 'shown' has the weekday; 'exact' is ISO text that Date reads
  wired?: WiredRead; // the caller's transaction, or a read of its own
}

interface ToolSurface {
  readTools: (asked: {
    wired: WiredRead;
    canLoad: boolean;
    carried: readonly string[]; // what results of the last transcript loaded, by tool name
  }) => Promise<ToolList>;
  use: (use: ToolUse) => Promise<ToolOutcome>;
}

interface ToolList {
  loaded: readonly ToolSpec[]; // those that start loaded, in a fixed order, the search tool last
  carried: readonly ToolSpec[]; // those of `asked.carried` still offered, in their form of now
  groups: readonly ToolGroup[];
}

interface ToolGroup {
  name: string; // the feature, or the server that brought the tools
  about: string | null;
  waiting: readonly string[]; // the names of its tools that a search can load
}

interface ToolUse {
  // …existing fields
  loaded: readonly string[]; // what this transcript has loaded, by tool name
}

interface ToolOutcome {
  // …existing fields
  loads?: readonly ToolSpec[]; // whole, because the agent keeps them with the result
  pictures?: readonly { fileID: string; region?: PictureRegion }[];
  changed?: { operation: string; text: string };
}
```

### What a feature declares

```ts
const kit = defineFeature<MailTables>()({
  name: 'mail',
  about: 'your own email address, to read, send, and wake on email.', // NEW, one line for the model
  // …
});

kit.operation({
  name: 'send',
  isOffered: (tx) => hasMailbox(tx), // NEW, left out: always offered
  output: z.object({ page: field.file({ isShown: true }) }), // NEW, the model sees this picture
  // …
});
```

```ts
// The kernel module.
interface Listing {
  // …existing fields
  group: { name: string; about: string | null };
}

interface UntypedCapability {
  // …existing calls
  listOffered: (wired: WiredRead) => Promise<readonly Listing[]>;
}
```

### A runner that isn't the agent

A phone call fixes its tools when it opens, so a search can't add one later. Its list holds the
tools that start loaded, the search tool, and one tool that calls any other by name.

```ts
const tools = options.tools.forStep(step, { list: 'fixed' }); // the feature's own port
const { loaded } = await tools.readTools({ wired, canLoad: false, carried: [] });
// → [memory_recall, web_search, …, tool_search, tool_call]

await tools.use({ toolUseID: request.id, name: 'tool_search', input: { query: 'calendar' }, … });
// → text with the name and the form of each match

await tools.use({
  toolUseID: request.id,
  name: 'tool_call',
  input: { name: 'calendar_create', input: { title: 'Dentist', startsAt: '2027-01-08T09:00' } }, …
});
```

```ts
type ToolStep = Pick<Step, 'thread' | 'capability' | 'act' | 'findAction' | 'stopped'>;

// The agent module. Acts under a key. When the key already began with input that reads differently,
// such as a time after the zone changed, it answers what became of the first.
function actOnce(
  step: Pick<Step, 'act' | 'findAction'>,
  key: string,
  operation: string,
  input: unknown,
): Promise<ActionResult>;
```

## Constraints

### The package

- `@heynixie/tool-surface` is a package under `modules/`. It imports the kernel, threads, the agent
  and libs, and no feature. It declares no feature, table, event or operation of its own, so it
  needs no new edge.
- The translation of IDs, times and files, the markers around text from outside, and `actOnce` live
  in `modules/agent`. This package and the scripts package never import each other.
- No text in the package names the conversation, a task or a rule. Those words come from
  `threadNames` and `wordRuling`.
- A distribution builds its tools with one call, and fills in nothing after it.
- A feature that needs `forStep` declares a port for it, and the distribution wires it.
- The words of every tool, result and refusal stay as they are today, letter for letter, apart from
  the changes this design names.

### The list

- A tool shows when the thread may use its operation and `isOffered` answers true.
- `isOffered` only hides. The operation checks for itself, because a loaded tool stays callable
  after the answer turns false.
- An `isOffered` that throws counts as true and is reported. A tool never goes missing over a fault.
- `isOffered` is read when a transcript opens, before each turn and at each search. It reads the
  store and nothing outside.
- The order of `loaded` depends only on the names, so two builds of one list are equal.
- Two tools with one name stop the start when both come from features, and leave the later one out
  when either is brought. The report names both operations.

### On demand

- The digest that opens a new transcript covers the prompt and the tools that start loaded. It
  leaves out `carried` and `groups`.
- The opening block gives each group's line, then the waiting names under v1's sentence. It sits
  outside the system prompt.
- When the groups change, the next turn starts with a line that names what came and what went. The
  model hears each change once.
- A search returns at most `limit` tools, 5 when left out. It matches names, arguments, descriptions
  and the group's line, for tools that wait and tools that are loaded.
- A result that loads a tool carries its whole form, and the agent keeps that form with the result.
- The agent sends a model the forms that start loaded, then each form that a result in the
  transcript loaded, in the order they loaded.
- Within one transcript a loaded name keeps its first form, byte for byte. A provider treats a
  loaded form that changes as a new prompt.
- A call is checked against the operation as it is now. When that refuses the input and the form has
  changed since it loaded, the refusal gives the new form as text.
- A call of a waiting tool does nothing, and answers v1's refusal.
- A transcript opened by a compaction, a new prompt, a new model, an expiry or a forget starts with
  the tools the last one had loaded, in the form they have now. One opened by `startFresh` doesn't.
- When `canLoad` is false, `loaded` holds every offered tool, and there is no search tool unless
  `forStep` asked for a fixed list.

### Results

- Everything that wording needs from the store or from files is read first. A read that throws fails
  the step, and the step is tried again. Nothing is stored for it.
- Only a fault in the wording itself gives "nixie could not show this result". That text names the
  action's short ID, says that the action did happen, and is reported.
- A result of an action that happened is never worded as a failure of the action.
- `pictures` holds the files of fields marked `isShown`, at most 4, that the thread may open. The
  text says how many were left out.
- `changed` is set for an action that ended `done` and changes your data, unless it is private. Its
  text joins the operation's `content` fields.
- What you changed on a card is said with the result, from `edits` on the result. A private line
  says only that you changed it.
- Times are read and shown in the zone of the moment, through the words. A result already stored
  keeps the text it had.

### Each kind of answer

| Answer                                                                                                                             | What the model reads                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `done`, `refused`, `asked`, `denied`, `rejected`, `withdrawn`, `expired`, `invalid`, `failed`, `revoked`, `unreachable`, `stopped` | the words it has today                                                         |
| `sending`                                                                                                                          | No answer yet, and that it comes in a message                                  |
| `sending` with `heldBy`                                                                                                            | The send waits for a pause, which pause, and that it goes when the pause ends  |
| `sent`, `failed`                                                                                                                   | the words it has today                                                         |
| `sent`, `failed` with `mayHaveGone`, or `abandoned` with `mayHaveGone`                                                             | No answer came and it may have happened, so look before you repeat it          |
| `failed` with `tooLate`                                                                                                            | It was not sent, because its time had passed, and nothing went out             |
| `over-limit`                                                                                                                       | How many actions this piece of work may take, and that this one did not happen |
| `diverged`                                                                                                                         | never reached, because each caller acts through `actOnce`                      |

### Messages

- The package words a late result, a message and a trigger's news. The agent takes them through
  `wordMessage` on `AgentSurface`.
- `wordMessage` works inside the caller's transaction, so your own view and the model read the same.
- Words that another model wrote, such as a reminder's note, are marked as such by the message
  type's words, and never count as yours.
- The line that names a file gives its name, type and size, and its length when it is a recording.

## What arrives in the middle

| Arrives                              | A tool call                                                                                                     | A search, and what it loaded                                                                                                                          | A late result or a message                            |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| a forget                             | The result says that the content was forgotten. The words are gone from the transcript by the agent's own rules | A loaded form holds nothing of yours, so it stays. A transcript that the forget opens carries it                                                      | It is worded without the content                      |
| a pause                              | The call acts or waits by the kernel's rules, and a held send answers at once                                   | works, because it only reads                                                                                                                          | It is worded when the thread next steps               |
| a crash or restart                   | The same tool use asks again under the same key, and gets the answer of the first                               | The search is done again, and may load other tools. Only a kept result counts                                                                         | It is worded again from the stored message            |
| a silent service                     | `sending`, once the operation's own wait is over                                                                | nothing outside is asked                                                                                                                              | nothing outside is asked                              |
| the same request twice               | one action, and the same words                                                                                  | the same tools, with nothing loaded twice                                                                                                             | The agent takes each message once                     |
| an older store                       | Stored results keep their text                                                                                  | A transcript with no loaded tools counts all its tools as starting loaded. Its digest differs, so each open transcript is followed by a new one, once | A message with no zone or length is worded without it |
| an upgrade that removes an operation | "no tool of yours", and an action under way still answers                                                       | The form stays in this transcript, and calling it gives the same refusal                                                                              | marked whole as text from outside, as today           |

## Four features against the contract

**Mail without a mailbox.** `isOffered` answers false, so mail has no group line and no names in the
opening block. You add a mailbox. The next turn starts with "New tools: mail_send, mail_search", and
the model searches and loads them. The transcript and the prompt stay the same.

**A connected server that changes a tool.** The model loaded `garden_water` an hour ago, and the
server has since added a required field. The model calls it in the old form. The operation refuses
the input, and the answer gives the new form. The model calls it again, and the call goes through. A
compaction later opens with the new form.

**A phone call.** The speech model asks for `tool_call` with `calendar_create`. `forStep` acts under
the request's ID, so the same request sent twice makes one event. A card opens, and the speech model
hears that the call waits for you.

**A page that fails to load its picture record.** A browser result names a file, and the read of its
name fails because the store is busy. The step ends with that error and is tried again. The key
gives the same action, which isn't repeated, and this time the result has its words.

## Contracts shared with other pieces

| Contract                                                                                                   | Owner                                        | Who uses it                              |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------- |
| `ModelWords`, `createModelWords`, `SurfaceHost`, `ToolSurface`, `AssistantTools`, `ToolOutcome`, `actOnce` | the agent                                    | this package, [scripts](scripts.md)      |
| Keeping `loads` with a result, carrying them over, and the opening block's place                           | the agent                                    | this package gives the words             |
| Sending a form that loads later without a new prompt                                                       | each model provider's adapter                | the agent                                |
| `listOffered`, `Listing.group`, `about`, `isOffered`                                                       | the kernel                                   | this package, scripts, the prompt        |
| `field.file({ isShown })`                                                                                  | the kernel's fields                          | web, images, connected servers, code     |
| The zone, as `readZone(wired)`                                                                             | the conversation, passed by the distribution | `ModelWords`                             |
| `edits` on a result                                                                                        | the kernel                                   | this package words it                    |
| `wordRuling`                                                                                               | rules                                        | this package, passed by the distribution |

## What other pieces asked for

| Need                                                     | Answer                                                                                        |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Tools on demand, with no new transcript for each change  | Provided, as `groups` and `loads`                                                             |
| `isOffered` on an operation                              | Provided as asked. It hides, and guards nothing                                               |
| `about` on a feature                                     | Provided as asked                                                                             |
| The features a prompt can speak of (`reachableFeatures`) | Provided as the names in `groups`, from the same read. Nothing is filled in after the start   |
| `forStep` for a runner with no agent                     | Provided, with `{ list: 'fixed' }`                                                            |
| `actByName` on a step's capability                       | Refused. A step acts under a key, and `actOnce` does that                                     |
| IDs and times both ways for scripts                      | Provided as `ModelWords`                                                                      |
| `findAction` that answers when an operation has gone     | Built, except when no feature that brings operations is installed. The kernel closes that gap |
| Words for what you changed on a card                     | Provided, from `edits`                                                                        |
| A recording's length in a file's line                    | Provided                                                                                      |
| A picture that a tool returned                           | Provided as `isShown` and `pictures`                                                          |

## Done when

- The standard distribution uses the package and holds none of its code.
- A second, small distribution uses it with other thread names, no rules and no gate. Its test
  compares each word a model reads with the expected text.
- One distribution offers the regular tools and [scripts](scripts.md) together.
- Mail is the first feature with `isOffered`, and a connected server the first with brought groups.

## Designer's calls and assumptions

- **Group lines leave the system prompt.** v1 has them there, and a change would open a new
  transcript. Turned down: a prompt that keeps old lines until the next transcript, which tells the
  model of tools that have gone.
- **The whole form is kept with the search's result.** Turned down: keeping the name and reading the
  form again, because a changed form would break the prompt's cache and the model's earlier
  thinking.
- **A fixed list gets `tool_call`.** v1 gave a call a smaller set of tools and no search. Turned
  down: that same set, because a caller could then use far less than the thread may.
- **The distribution says what starts loaded.** Turned down: a flag on the operation, because one
  feature can't know what the others take up.
- **Assumes each model API takes a tool form late and keeps its cache.** One provider documents it.
  [Agent](agent.md#designers-calls-and-assumptions) says how the builder checks each API. A provider
  that can't sets `canLoadTools: false`, and pays with a new transcript for each change, as today.

## Accepted risks

- **A model may not search.** It then says that it can't do something it could. v1 has the same
  risk, and its wording was chosen by trying it.
- **Many connected servers make a long list of names.** Each name costs a few words of each
  transcript, and far less than its form.

## Builder decides

- How `listOffered` keeps its reads few.
- The sentence that names tools that came and went.
- How the agent stores `loads`.
- The names of internal functions, files and tests.

## Out of scope

- Which tools the standard distribution starts loaded. Its own configuration says so, and it begins
  with v1's list.
- When a transcript ends, and what a compaction keeps besides the tools. The agent owns both.
- What rules decide, and what a card shows.

## Open questions

- **The owner settles the name `tool_call`.** It is new, and the speech model reads it. The
  recommendation is to keep it, beside `tool_search`, and the code uses it until then.
