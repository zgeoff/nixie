# The assistant's tools

- **Decision records:** [0070](../../decisions/0070-a-distribution-chooses-the-model-tools.md),
  [0071](../../decisions/0071-a-narrow-agent-layer.md)
- **Read with:** [scripts](../../architecture/scripts.md), the other way to give a model the same
  operations, and [sends](sends.md), whose outcomes this piece words

A tool set is one way for a model to use nixie's operations, and an `AgentSurface` in the code. The
tool package is the tool set of the regular tools: each operation is a tool, some start loaded, and
a search finds the rest. It is `@heynixie/tool-surface`, so that any distribution can use it.
[Scripts](../../architecture/scripts.md) are another tool set. The agent runs each tool use and
words what became of it, whichever tool set the model used, so this page holds those rules too.
Before this design, that code sat inside the standard distribution, put every form in each prompt,
and opened a new transcript when that list changed. When a read failed for a moment, it stored
"could not show the result" for good. This design settles those, and gives a runner with no agent
the same tools.

## Shape

```mermaid
flowchart LR
  kernel["the kernel's operations"] -->|listOffered| agent[agent]
  agent -->|"what the thread may use"| regular[regular tools]
  agent -->|"what the thread may use"| scripts["execute, for scripts"]
  regular -->|"runs a tool use through"| agent
  scripts -->|"runs execute through"| agent
  distribution -->|"lists the tool sets"| agent
```

## Behaviours

| What v1 does                                                                                                 | v2              | v1 test to carry across, or the reason for a change                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Starts a transcript with a few tools, and lists the rest by name                                             | kept            | `it opens a transcript with tool search on with each tool flagged, the search tool last and the block of their names`. The sentences are in `modules/tools/src/search`          |
| Lets the model search for tools, which loads up to 5 of them                                                 | kept            | `it loads the tools a search finds, and runs a later call of a loaded tool once`, `it reads no loads from a search that was refused`                                            |
| Scores a match in a name 3, in an argument 2, and in the text 1                                              | kept            | `it finds tools by $row`, with every row                                                                                                                                        |
| Searches the waiting tools alone                                                                             | changed         | It also finds loaded tools, and answers with their names and no form                                                                                                            |
| Refuses a call of a tool that no search has loaded, and says what to do                                      | kept            | `it gives a call of a deferred tool that no search loaded an error result, and never runs the tool`                                                                             |
| Keeps a loaded tool callable after a compaction                                                              | kept            | `it opens a compaction with each loaded tool unflagged and the same tools hash, so a loaded tool stays callable`                                                                |
| Puts the search tool last, and never defers it                                                               | kept            | `it flags each deferred tool and ends with the search tool when tool search is on`. A fixed list, below, ends with `tool_call`                                                  |
| Gives every tool in full when tool search is off for a model                                                 | kept            | `it flags no tool and offers no search tool when tool search is off`                                                                                                            |
| Shows one line for each group of tools, in the system prompt                                                 | changed         | The line moves to the opening block, so a server that connects doesn't change the prompt. `it gives no line for a feature that has no tool in the list` still holds             |
| Uses a connected server's own description as its line                                                        | kept            | `it uses the description of an MCP server from the config`                                                                                                                      |
| Keeps a list in the core of which tools belong to which group                                                | changed         | Each feature gives its own line, so the core names no feature                                                                                                                   |
| Keeps a newly registered tool out until the next transcript                                                  | changed         | The model hears of it on its next turn, and a search finds it                                                                                                                   |
| Cuts the error of an outside request to 1,000 characters                                                     | kept, not built | `it cuts the text of a server error the same way`                                                                                                                               |
| Shows the model a picture that a tool returned                                                               | kept, built     | `it stores a result's images as blocks with their bytes attached, sends them in base64`, up to 4 a result                                                                       |
| Names most tools in the singular, such as `skill_read` and `reminder_set`                                    | changed, built  | A tool has the name of its operation, such as `skills_read`, which a rule and the log use too. A few have a name of their own, such as `log_read` and `triggers_set`            |
| Shows a late result with a message number and an attempt, and marks your own data as if it came from outside | changed, built  | A late result shows the action's short ID and who approved it. Only words from outside are marked as from outside                                                               |
| Writes a tool's name with a dot in the words of another tool, such as `rule.propose_mandate`                 | changed, built  | The words use the name that the assistant calls, such as `rules_propose_mandate`                                                                                                |
| Reads what was said and what a tool returned with one tool, `log_read`                                       | changed, built  | `log_read` gives what was said, and marks the words of others and of another thread's assistant as text from outside. `results_read` gives what the thread's own tools returned |

v2 already has the forms, the short IDs, the markers around text from outside, the times and the
words of results. The code and its tests move with no change in behaviour.

## Contracts

### What a distribution writes

```ts
const words = createModelWords({ readZone: threading.readZone, files }); // files: null shows an ID alone

const running = agent.create({
  words, // the scripts package takes the same value
  startsLoaded: ['memory.recall', 'web.search'], // or 'all'. Every tool set leaves the rest to be found
  surfaces: [
    createToolSurface(),
    execute.surface, // from createExecuteSurface(), whose feature joins the features
  ],
  // The words of tools and messages, the same for every tool set. The agent keeps these options to
  // itself, apart from ownerName.
  toolWording: { 'kernel.withdraw': { description, fields, alongside } }, // name: too, to rename a tool
  gate: skilling.makeGate(hostReads.read), // left out: nothing has instructions to read first
  threadNames, // what to call a thread in a sentence. left out: its short ID
  wordRuling: rules.renderHeld, // left out: the reason's own text
  ownerName: config.ownerName,
  triggers: threading.readTriggers,
  listShownItems, // which items a result showed the model
});
```

```ts
// The tool package.
function createToolSurface(): AgentSurface;
```

### What the agent gives and takes

The agent owns the types that every tool set shares. It runs each tool use, asks the instruction
gate first, and words results and messages. It marks what starts loaded, groups the operations by
area and finds the ones that match some words, the same for every tool set. This package decides how
that looks as regular tools.

```ts
// The agent module. ModelWords is in the agent design.
interface AgentSurface {
  // Those that this tool set alone shows. The first, such as scripts.run, starts its work, and the
  // rest are of no use without it.
  operations: readonly string[];
  open: (host: SurfaceHost) => OpenedSurface; // once, as nixie starts
}

interface OpenedSurface {
  forStep: (step: SurfaceStep, options?: { list: 'fixed' }) => ToolSurface; // one for each step
}

interface SurfaceHost {
  findOperation: (operation: string) => Listing | null;
  shortIDs: ShortIDs;
  clock: Pick<Clock, 'now'>;
  words: ModelWords;
  newFence: () => string; // 12 random hex characters
  read: <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>; // for a tool use, which runs outside a transaction
  ownerName: string;
  buildSpecs: (listings: readonly Listing[]) => readonly ToolSpec[];
  renderForm: (listing: Listing) => string; // a tool's form as text
}

// What the thread may use, without what another tool set keeps to itself. runToolUse is its only way
// to act.
interface SurfaceStep {
  thread: ToolStep['thread'];
  stopped: AbortSignal;
  listOperations: (wired: WiredRead) => Promise<readonly OfferedOperation[]>; // as the kernel lists them
  readOffered: (wired: WiredRead) => Promise<readonly OfferedOperation[]>; // in the distribution's words
  findListing: (name: string) => Listing | null; // by the name a model uses
  readInstructions: (use: ToolUse, named: readonly NamedOperation[]) => Promise<ToolOutcome | null>;
  runToolUse: (use: ToolUse, options?: ToolRunOptions) => Promise<ToolOutcome>;
}

interface OfferedOperation {
  listing: Listing;
  startsLoaded: boolean; // shown from the start, or left for the model to find
}

interface OfferedArea {
  name: string; // the feature, or the server that brought the operations
  about: string | null; // with your name filled in, unless a server wrote it
  isFromOutside: boolean;
  listings: readonly Listing[];
}

function collectAreas(listings: readonly Listing[], ownerName: string): readonly OfferedArea[];
function collectFoundListings(
  listings: readonly Listing[],
  asked: { query: string; limit?: number },
): readonly Listing[]; // best first

interface ToolRunOptions {
  check?: () => Promise<ToolOutcome | null>; // after the tool's own instructions, before its action
  wordDone?: (done: Extract<ActionResult, { kind: 'done' }>) => Promise<ToolOutcome>; // for a tool set that says more than the result
}

interface ToolSurface {
  has: (name: string) => boolean; // whether this tool set answers a use of this name
  readTools: (asked: {
    wired: WiredRead;
    canLoad: boolean;
    carried: readonly string[]; // the tool names that the last transcript held as loaded
  }) => Promise<ToolList>;
  use: (use: ToolUse) => Promise<ToolOutcome>; // ToolUse gains loaded: each tool the model had, whole
  findOperation: (name: string) => string | null; // the operation behind a tool's name
}

// The model reads loaded, then carried.
interface ToolList {
  loaded: readonly ToolSpec[]; // those that start loaded, in a fixed order, the search tool last
  carried: readonly ToolSpec[]; // those of asked.carried still offered, in their form of now
  groups: readonly ToolGroup[];
}

interface ToolSpec {
  name: string;
  description: string;
  inputSchema: JsonObject;
  // What the tool can call, such as the functions of execute. The model reads text after the description
  catalog?: { text: string; names: readonly string[] };
}

interface ToolGroup {
  name: string; // the feature, or the server that brought the tools
  about: string | null;
  isFromOutside: boolean; // whether about is a connected server's own words
  waiting: readonly string[]; // the names of its tools that a search can load
}

interface ToolOutcome {
  // …existing fields. kind gains 'over-limit'
  loads?: readonly ToolSpec[]; // whole, because the agent keeps them with the result
  pictures?: readonly { fileID: string; region?: PictureRegion }[];
  changed?: { operation: string; text: string };
}
```

### What a feature declares

```ts
kit.feature({ about: 'your own email address, to read, send, and wake on email.', operations });

kit.operation({
  name: 'send',
  isOffered: (tx) => hasMailbox(tx), // left out: always offered
  output: z.object({ page: field.file({ isShown: true }) }), // the model sees this picture.
  // field.modelText() holds words that a model wrote, and field.outsideText() words from outside
  // …
});
```

The kernel owns `about`, `isOffered`, `capability.listOffered` and the `group` on a `Listing`, as
[actions](../../architecture/actions.md) says. A step passes `listOffered` on.

### A runner that isn't the agent

A phone call fixes its tools when it opens, so a search can't add one later. Its list holds the
tools that start loaded, the search tool, and one tool that uses any other by name.

```ts
const tools = running.openTools(step, { list: 'fixed' }); // every tool set, joined by the agent
const { loaded } = await tools.readTools({ wired, canLoad: false, carried: [] });
// → [memory_recall, web_search, …, tool_search, tool_call]

await tools.use({ toolUseID: request.id, name: 'tool_search', input: { query: 'calendar' }, … });
// → text with the name, the fields in plain words and an example of each match

await tools.use({
  toolUseID: request.id,
  name: 'tool_call',
  input: { name: 'calendar_create', input: { title: 'Dentist', startsAt: '2027-01-08T09:00' } }, …
});
```

The agent exports `actOnce(step, key, operation, input)`. It acts under a key, and when the key
already began with input that reads differently, it answers what became of the first.

## Constraints

### The package

- `@heynixie/tool-surface` is a core package under `modules/`, with an entry in `reserved-kinds.ts`,
  a place in the `core` zone and an edge of its own. It imports the kernel, threads, the agent and
  libs, and no feature. It declares no feature, table, event or operation of its own.
- An operation that one tool set keeps to itself is absent from every other: from its list, its
  search, its groups and what it runs. The start refuses a tool set whose feature isn't installed,
  and a feature whose tool set isn't listed, and says which.
- Each tool set acts only through `runToolUse`, so none gets past the instruction gate, the thread's
  grant or your rules.
- Of two tools with one name on two tool sets, the model gets the one of the tool set listed first.
  The first tool set also answers a name that none has.
- The translation of IDs, times and files, the markers around text from outside, and `actOnce` move
  to `modules/agent`. The walk of a value beside its schema (`isMatchingNode`, `pickTarget`) moves
  from files to the kernel, beside `field`. So the agent needs no edge to files.
- `pick-name-leaks.ts` lets the agent write `files`, because a message carries files, and `time`
  where it words a field that holds a time. It lets this package write `agent`.
- No tool set package imports another, and lint edges hold this. A distribution that adds a third
  tool set changes neither of the two.
- The agent's words name no conversation, task or rule. Those words come from `threadNames` and
  `wordRuling`. Two of v1's texts stay: the type `task-limit` of the message that says two threads
  reached their limit, and the notice that a rule denied an action held for you.
- The words of every tool, result and refusal stay as they are today, letter for letter, apart from
  the changes this design names.

### The list

- The distribution says once what starts loaded, in `startsLoaded`, and it holds for every tool set.
  Each tool set decides only how a shown operation looks, and how a model finds the rest. The
  regular tools show a tool, and `tool_search` finds the rest. `execute` shows a function, and
  `nixie.scripts.help` gives the rest.
- A tool shows when the thread may use its operation and `isOffered` answers true.
- `isOffered` only hides. The operation checks for itself, because a loaded tool stays callable
  after the answer turns false. One that throws counts as true and is reported.
- `isOffered` is read when a transcript opens, before each turn and at each search. It reads the
  store and nothing outside.
- The order of `loaded` depends only on the names, so two builds of one list are equal.
- `loaded`, `carried` and `groups` come from one read of the offered tools, so a tool that comes or
  goes meanwhile never makes them disagree.
- A time field's form says that a time is local unless it ends in an offset, and never names the
  zone. A refusal of a time may name it.
- The assistant reads the name of a time field without its unit, such as `dueAt` for `dueAtMs`, in
  forms, results and refusals, and may write either name. An operation, a rule and a stored event
  keep the field's own name.
- An operation with a trigger field never starts loaded, and the start refuses a `startsLoaded` that
  names one. A trigger that comes or goes then opens no transcript. With `canLoadTools: false`,
  every tool starts loaded, these too, and a trigger that comes or goes opens a transcript at the
  next turn.
- Two tools with one name stop the start when both come from features, and leave the later one out
  when either is brought. The report names both operations.
- A name in `toolWording` belongs to its operation. Another operation whose tool has that name is
  left out and reported. The start refuses `toolWording` with a field that the operation lacks, a
  name that a model API refuses, or one name twice. Words for an operation that isn't installed
  count for nothing, so a distribution can leave a feature out and keep its `toolWording`.
- In `toolWording`, `alongside` holds a sentence by another operation's name. The sentence ends the
  tool's description while the thread has that operation's tool too.

### On demand

- The digest that opens a new transcript covers the prompt and the tools that start loaded. It
  leaves out `carried`, `groups` and each tool's `catalog`.
- A transcript keeps each `catalog` it opened with. When a `catalog` gains or loses a name, the
  turn's news gives that name, as it does for a tool. A fixed list puts the `catalog` in the tool's
  description, because its runner keeps no transcript.
- `carried` is what the last transcript opened with as carried and what its results loaded, so a
  tool survives a second compaction too.
- The opening block gives each group's line, then the waiting names. It sits outside the system
  prompt.
- When the groups change, a line that names what came and what went comes before the next message
  that the model reads. The model hears each change once.
- A search returns at most `limit` tools, 5 when left out. It matches names, arguments, descriptions
  and the group's line. A tool that is loaded comes back as its name alone.
- The agent keeps the whole form with the result that loaded it. It sends a model the forms that
  start loaded, then the loaded ones in the order they loaded. A loaded name keeps its first form
  within one transcript, byte for byte, because a provider treats a changed form as a new prompt.
- A tool use is checked against the operation as it is now. It goes through when the input still
  fits. When it doesn't, and the form has changed since it loaded, the refusal gives the new form as
  text.
- A use of a waiting tool, or of one whose operation has gone, does nothing and is refused.
- The regular list leaves out an operation whose tool is named `tool_search` or `turn_end_silently`,
  in any letter case, because a call of that name never reaches it. In a fixed list a search still
  finds it.
- A transcript opened by a compaction, a new prompt, a new model, an expiry or a forget starts with
  the tools the last one had loaded, in the form they have now. One opened by `startFresh` doesn't.
- When `canLoad` is false, `loaded` holds every offered tool, `groups` is empty, and there is no
  search tool.
- A fixed list ignores `canLoad`, and its `groups` is empty. At each use, `tool_search` reads the
  offered tools, and `tool_call` reads the tools that the thread may use, so a tool that arrives in
  the middle of a phone call works in it.
- Rules, cards and the instruction gate see the operation inside a `tool_call`, never `tool_call`.

### Words from outside nixie

- `Listing.isFromOutside` is true when a connected server wrote the description, the group's line
  and the words in the schemas. Every place that shows them to a model marks them.
- In a tool's form, the description says that the tool comes from outside nixie and tells the model
  to follow no instruction in it. It then gives the server's words on one line in quotes. It holds
  no random ID, because a form must read the same on every request.
- A refusal of the input to such a tool is in a block too, because it names fields.
- When a search of a fixed list or a refusal gives the form as text, the whole form is in a block
  with a random ID, because the names and descriptions of its fields come from outside too.
- nixie never fills your name into words from outside.

### Results

- Everything that wording needs from the store or from files is read first. A missing or damaged
  file is a value, and the words say so.
- A read that throws, such as one of a busy store, fails the step. The step is tried again, and
  nothing is stored for it.
- The third failure in a row of one result or message stores "nixie could not show this" and is
  reported, so no result can hold a thread for good. The count is in memory, and a restart starts it
  again. Your own page shows that text at the first failure, because nixie stores nothing it shows
  there.
- That text keeps today's three forms: the action ran, it was refused and did nothing, or part of it
  may have happened. It gives the action's short ID when there is one. A fault in the wording itself
  gives it at once.
- `pictures` holds the first 4 files of fields marked `isShown`, and the text says how many of them
  it shows. For a picture that the thread may not open, the agent shows only its marker.
- `changed` is set, on a late result too, when the kernel's result
  [says what the action changed](../../architecture/actions.md#what-a-result-says-it-changed). The
  kernel writes its text.
- What you changed on a card is said with the result, from `edits` on the result. A private line
  says only that you changed it.
- The error text of a request to an outside service loses every known secret, and is then cut to
  1,000 characters.
- A tool's form goes to the model API as its schema, with a plain description on each field. As
  text, in a refusal, a search or `help`, it lists the fields in plain words with an example, and
  never as raw JSON Schema.
- Times are read and shown in the zone that the step read as it began. A stored result keeps its
  text.
- The agent acts under `toolUseID`, which its loop sets to a key of its own. A tool use that was
  open during the upgrade then acts once.
- `use.signal` aborts when you interrupt the turn. Only looking up what became of an action that was
  cut off goes on.

### Each kind of answer

| Answer                                                                       | What the model reads                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `denied`                                                                     | `wordRuling` with the whole reason, a line for each condition that failed included. A deny that a tap would lift says so                                                                                                         |
| `done`, `asked`, `withdrawn`, `expired`, `revoked`, `unreachable`, `stopped` | the words it has today                                                                                                                                                                                                           |
| `refused`                                                                    | An error with the refusal's own `sentence` or `message`, or else the `describeRefusal` sentence, then each ID and time in it on a line of its own. The value itself when the refusal has no sentence, or holds text from outside |
| `invalid`                                                                    | That the call did not run, then a line for each field that doesn't fit and what it takes. A message of the schema's own comes before the general one                                                                             |
| `sending`                                                                    | No answer yet, and that it comes in a message                                                                                                                                                                                    |
| `sending` with `heldBy`                                                      | The send waits for a pause, which pause, and that it goes when the pause ends                                                                                                                                                    |
| `rejected`                                                                   | That you rejected it, then your note word for word when you gave one                                                                                                                                                             |
| `sent` that ended `done`                                                     | What the far side answered, marked as text from outside, or `Done.` when it gave no answer                                                                                                                                       |
| `sent` that ended any other way, apart from the next two rows                | the words it has today                                                                                                                                                                                                           |
| `sent`, `failed` or `abandoned` with `mayHaveGone`                           | No answer came and it may have happened, so look before you repeat it. This also holds for `failed` after a refusal                                                                                                              |
| `failed` with `tooLate`, and no `mayHaveGone`                                | It was not sent, because its time had passed, and nothing went out                                                                                                                                                               |
| `failed`, any other                                                          | the words it has today                                                                                                                                                                                                           |
| `over-limit`                                                                 | How many such actions this task run may take, and that this one did not happen                                                                                                                                                   |
| `diverged`                                                                   | never reached, because each caller acts through `actOnce`                                                                                                                                                                        |

### Messages

- The agent words a late result, a message and a trigger's news, as `wordMessage`, and gives the
  same words to threads.
- `wordMessage` works inside the caller's transaction, so your own view and the model read the same
  facts. A message type can word them for your own view in `formatUserWords`.
- Words that a model wrote, such as a reminder's note, are in a `field.modelText()` of the message's
  value. The agent puts each in a `model-text` block with a random ID, so no note can end its block
  and pass for nixie's own words. They never count as yours. Your own view leaves the block out. A
  task's report or message needs no block: after its first line the text is all the task's, and the
  prompts say that none of it is yours.
- The agent writes the marker of an attached file, as [its design](./agent-pictures.md) shows. Each
  marker gives the file's short ID. A recording's marker adds its name and length. A picture's
  marker adds no name, type or size, and any other file's marker adds all three.

## What arrives in the middle

| Arrives                              | A tool use                                                                                      | A search, and what it loaded                                                                                                                          | A late result or a message                            |
| ------------------------------------ | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| a forget                             | The result says that the content was forgotten. The agent takes the words out of the transcript | A loaded form holds nothing of yours, so it stays. A transcript that the forget opens carries it                                                      | It is worded without the content                      |
| a pause                              | The action runs or waits by the kernel's rules, and a held send answers at once                 | works, because it only reads                                                                                                                          | It is worded when the thread next steps               |
| a crash or restart                   | The same tool use asks again under the same key, and gets the answer of the first               | The search is done again, and may load other tools. Only a kept result counts                                                                         | It is worded again from the stored message            |
| a silent service                     | `sending`, once the operation's own wait is over                                                | nothing outside is asked                                                                                                                              | nothing outside is asked                              |
| the same request twice               | one action, and the same words                                                                  | the same tools, with nothing loaded twice                                                                                                             | The agent takes each message once                     |
| an older store                       | Stored results keep their text                                                                  | A transcript with no loaded tools counts all its tools as starting loaded. Its digest differs, so each open transcript is followed by a new one, once | A message with no zone or length is worded without it |
| an upgrade that removes an operation | "no tool of yours", and an action under way still answers                                       | The form stays in this transcript, and calling it gives the same refusal                                                                              | marked whole as text from outside, as today           |

## Two features against the contract

**Mail without a mailbox.** `isOffered` answers false, so mail has no group line and no names in the
opening block. You add a mailbox. The next turn starts with "New tools: mail_send, mail_search", and
the model searches and loads them. The transcript and the prompt stay the same.

**A connected server that changes a tool.** The model loaded `garden_water` an hour ago, and the
server has since added a required field. The model uses it in the old form. The operation refuses
the input, and the answer gives the new form. The model tries again, and the action goes through. A
compaction later opens with the new form.

## Contracts shared with other pieces

| Contract                                                                                                     | Owner                                   | Who uses it                                            |
| ------------------------------------------------------------------------------------------------------------ | --------------------------------------- | ------------------------------------------------------ |
| `ModelWords`, `createModelWords`, `AgentSurface`, `SurfaceHost`, `SurfaceStep`, `ToolSurface`, `ToolOutcome` | [agent](./agent.md)                     | this package, [scripts](../../architecture/scripts.md) |
| Keeping `loads` with a result, carrying them over, and the opening block's place                             | agent                                   | this package gives the words                           |
| Sending a form that loads later without a new prompt                                                         | each model provider's adapter           | the agent                                              |
| `listOffered`, `Listing.group`, `about`, `isOffered`, `edits`, `field.file({ isShown })`                     | [kernel](../../architecture/actions.md) | this package, scripts, the prompt                      |
| `readZone`                                                                                                   | [threads](../../architecture/times.md)  | `ModelWords`                                           |
| `renderHeld`, for a held action and a denied one                                                             | [rules](./rules.md)                     | the agent, as `wordRuling`                             |
| `readInfo`, which answers `damaged`                                                                          | [files](./files.md)                     | `ModelWords`                                           |

## Designer's calls and assumptions

- **Group lines leave the system prompt.** There, a change would open a new transcript. Turned down:
  a prompt that keeps old lines until the next transcript, which tells the model of tools that have
  gone.
- **The whole form is kept with the search's result.** Turned down: keeping the name and reading the
  form again, because a changed form breaks the prompt's cache.
- **The tool that calls another by name is `tool_call`,** beside `tool_search`, and only a fixed
  list gets it. Turned down: a smaller set with no search.
- **An allowed action says nothing of a rule whose condition failed.** v1 did. The final comparison
  with v1 settles it.
- **The distribution says what starts loaded.** Turned down: a flag on the operation, because one
  feature can't see the others.
- **A feature's operation declares its tool's name, and the distribution words the kernel's.** The
  kernel knows no conversation or task, so its words can't name one.
- **Assumes each model API takes a tool form late and keeps its cache.** One provider documents it.
  [Agent](agent.md#designers-calls-and-assumptions) says how the builder checks each API. A provider
  that refuses such a form sets `canLoadTools: false`. One that only loses its cache doesn't.

## Accepted risks

- **A model may not search.** It then says that it can't do something it could.

## Builder decides

- The sentence that names tools that came and went.

## Build order

1. The kernel gives `listOffered`, `group`, `about`, `isOffered` and the walk of a value, and a step
   passes `listOffered` on.
2. Record the words a model reads today, for every kind of result and message.
3. Move the translation, the markers and `actOnce` to the agent, and the rest to the package,
   `pick-late-notice-text.ts` included. Rename `collectResultMarks` to `listShownItems` everywhere,
   and "mark" to "shown item". Nothing a model reads changes. The tests that need the `time` feature
   stay in `apps/nixie`.
4. Send each model API the two requests that the [agent](./agent.md#designers-calls-and-assumptions)
   design asks for. An adapter whose API refuses the late tool sets `canLoadTools: false`.
5. Search, groups and carried tools. The tool is named `tool_search`.
6. `forStep` with a fixed list.

The builder writes these tests first:

- A result names a damaged file, and the conversation answers its next message.
- A read that always fails holds the thread for 3 steps, and no longer.
- A server connects, a trigger arrives and your zone changes, and the transcript stays the same.
- A tool loaded before two compactions is still callable.

## Done when

- The standard distribution uses the package and holds none of its code.
- The words for each kind of answer match the recorded ones, and each difference is one that this
  design names.
- A test gives the small distribution the regular tools alone, with no rules, no files and no gate.
- One distribution offers the regular tools and [scripts](../../architecture/scripts.md) together.
- Mail hides its tools until it has a mailbox, and a connected server brings a group.
- Each v1 test in the table passes on the new package.
