# Scripts

- **Decision records:** [0068](../../decisions/0068-an-action-runs-once-under-its-callers-key.md),
  [0070](../../decisions/0070-a-distribution-chooses-the-model-tools.md)
- **Read with:** the `tool-surface` design, which owns the regular tools, and
  [events and forgetting](./events-and-forgetting.md)

The typed client gives the model one tool, `execute`, that takes a JavaScript program. The program
calls nixie's operations as functions, so one tool call can read 40 mails, pick 3 and act on them.
Each function call is an ordinary action, under the same rules, cards and sends as a regular tool's.
A script that waits for you holds no process: nixie keeps what it heard, and starts the program
again from the top when the answer comes. One distribution can offer `execute` beside the regular
tools, and that is the test that the core serves both.

## Shape

```mermaid
flowchart LR
  model -->|"execute(code)"| surface[script surface]
  surface -->|scripts.run| thread["the script's own thread"]
  thread -->|code and what it heard| engine[replay in a kept sandbox]
  engine -->|the calls it wants next| thread
  thread -->|"actOnce(key)"| kernel
  kernel -->|results, late answers| thread
  thread -->|the outcome| model
```

## Behaviours

v1 has no scripts and gives the model regular tools only. Nothing of v1 changes, and no v1 test
carries across. v1's `code.run` is a different tool. It takes Python, JavaScript, TypeScript or
bash, its program can't call nixie, and the code feature owns it.

## Contracts

### What the model writes

```js
// execute({ code })
const { mails } = await nixie.mail.search({ query: 'invoice', after: '2026-12-01T00:00' });
const unpaid = mails.filter((mail) => !mail.labels.includes('paid'));

await Promise.all(
  unpaid.map((mail) => nixie.reminders.set({ about: mail.subject, at: '2027-01-04T09:00' })),
);

return { checked: mails.length, reminded: unpaid.map((mail) => mail.id) };
// → { state: 'returned', result: { checked: 14, reminded: ['msg_8k2q', …] },
//     actions: [{ operation: 'mail.search', became: 'done', times: 1 },
//               { operation: 'reminders.set', became: 'done', times: 3 }] }
```

```js
await nixie.scripts.help({ area: 'mail' }); // each function of an area, with its form
await nixie.scripts.show({ file: 'fle_3m9d' }); // the model sees this picture with the outcome
```

### What a distribution writes

```ts
const scripts = createScripts({
  process: createScriptProcess(), // null refuses every script
  words, // the value that the agent has
  readZone: threading.readZone,
  clock,
  hiddenOperations: contextOperations, // the list that the agent takes too
});

const running = agent.create({
  // …
  buildSurface: (host) =>
    scripts.addTo(createToolSurface(host, toolOptions), { gate: skills.gate }),
  // for a distribution whose model gets execute and nothing else: { gate, isAlone: true }
});
// scripts.feature joins the list of features, and scripts.run, scripts.result and scripts.stop
// get rows in the capabilities table
```

```ts
interface Scripts {
  feature: Feature;
  addTo: (
    tools: AssistantTools,
    options: { gate?: InstructionGate; isAlone?: true },
  ) => AssistantTools;
}
```

### Operations

```ts
await act('scripts.run', { code }); // the model reads the name execute
// → { scriptID } once the script is stored, before it does anything
await act('scripts.result', { scriptID }); // → ScriptOutcome
await act('scripts.stop', { scriptID }); // → { state: 'stopped' }

type ScriptOutcome = {
  state: 'running' | 'waits' | 'returned' | 'threw' | 'stopped';
  result?: unknown; // what it returned. Read as text from outside
  why?: string; // the error, or why it stopped. Read as text from outside
  actions: readonly { operation: string; became: string; times: number; why?: string }[];
  pictures: readonly { fileID: string; region?: PictureRegion }[]; // at most 4
};
```

### Replay

```ts
// libs/script-replay. It knows no operation, thread or sandbox.
type Replay = (script: Script, heard: readonly Heard[], signal: AbortSignal) => Promise<Next>;

interface Script {
  code: string;
  functions: readonly string[]; // full operation names, fixed at the script's first step
  startedAtMs: number; // what Date.now() starts from
  zone: string; // fixed at the first step too
  seed: string; // what Math.random starts from, fixed with it
}

interface Heard {
  operation: string;
  count: number; // 1 for the first call of that operation, in the order the script calls
  answer:
    | { ok: true; value: JsonValue }
    | { ok: false; kind: string; reason: string; refusal?: JsonValue };
}

type Next =
  | { kind: 'wants'; calls: readonly Want[]; end: End | null } // end: it finished, but calls remain
  | { kind: 'ended'; end: End }
  | { kind: 'stuck' } // it waits for something that no answer brings
  | { kind: 'changed-path'; operation: string; count: number } // it no longer asks for what it heard
  | { kind: 'limit'; limit: 'time' | 'memory' | 'result' }
  | { kind: 'broke' }; // the engine or its sandbox failed, and says nothing about the script

interface Want {
  operation: string;
  count: number;
  input: JsonValue;
}
type End = { kind: 'returned'; value: JsonValue } | { kind: 'threw'; reason: string };
```

```ts
// libs/script-replay declares it, and adapters/script-process provides it.
interface ScriptProcess {
  image: string;
  limits: SandboxLimits;
  start: (guest: Guest) => Promise<void>; // starts the program after each open. Safe to repeat
  replay: Replay; // queues a job, and settles when its Next comes in
  answer: (request: Request) => Promise<Response>; // the program asks for jobs, and returns each Next
}

// The scripts feature.
uses: {
  work: threads.runners.use<ScriptsScope>({ slots: 4, runStep, followsStarter: true }),
  engine: sandboxes.persistent({
    name: 'engine', // no network, so answer is the program's only way out
    image: process.image,
    limits: process.limits,
    answer: (_key, request) => process.answer(request),
    carryOver: null, // nothing in it matters
  }),
}
```

The program in the sandbox asks `answer` for work, replays one job in a new child process, and sends
the `Next` back with its next request for work.

### What is stored

| Event              | Clear                                                                | Sealed                                 | Subject, and its references                                                                      |
| ------------------ | -------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `scripts.started`  | the starter's thread, the time                                       | the code                               | `scripts.script`, which `copies` the `scripts.run` action                                        |
| `scripts.fixed`    | the zone, the functions, the seed                                    |                                        | `scripts.script`, with none                                                                      |
| `scripts.heard`    | the operation, its count, the place in the order, the kind of answer | the answer, when the kernel keeps none | `scripts.script`, which `quotes` the action it heard                                             |
| `scripts.reported` | the state, whether the caller was told                               | the outcome                            | `scripts.outcome`, which `quotes` each action it heard and `copies` each source of those answers |

## Constraints

### Packages

- `@heynixie/script-surface` under `modules/` holds the feature and `execute`. It imports core and
  libs. It never imports `@heynixie/tool-surface`: the type `AssistantTools` belongs to the agent.
- `@heynixie/script-replay` under `libs/` holds the replay and its types, and
  `@heynixie/script-process` under `adapters/` holds the program and the engine. The first is of the
  kind feature.
- No feature has a line of code for scripts, or knows that they exist.
- The engine is `quickjs-wasi`. It gives a script plain JavaScript, `nixie`, `Date` and `console`
  that prints nowhere, and no module, file, timer or network.

### Starting

- The code has at most 50,000 characters. It is plain JavaScript, and type annotations are stripped.
- Before a script is stored, its syntax tree gives the operations it names. `nixie` may stand only
  at the start of `nixie.<area>.<name>(…)`. Any other use, and `eval`, is refused with the line and
  what to write instead. A name that no operation has is refused with the closest one.
- When the script names an operation whose skill the model hasn't read, the gate's text comes back,
  and nothing is stored or done. The gate is asked again at each new call.
- A script's thread has no column in the capabilities table. At each step it may use what the table
  gives the kind of thread that started it, with the operations that a server brings. So a removed
  row or a new rule reaches a script under way.
- The limits of the work that started the script (`operations`, `onlyUses` and `maxActions`) are
  copied once, as its thread opens. Narrowing that work later doesn't reach the script.
- A script's actions count toward the `maxActions` of the work that started it, also once that work
  has ended.
- The functions leave out `hiddenOperations`, which only a context source runs, and every operation
  of `scripts`. `help` and `show` are no actions.
- A thread never lists an operation that keeps no result, so a script doesn't have one either.
- Names read in camel case: `garden.open-door` is `nixie.garden.openDoor`. When two operations read
  the same, a script gets neither. `help` names both, and the package reports the clash. Both stay
  regular tools.

### Going on

- A step replays the program with everything heard so far, looks up or acts on each call it wants,
  stores what it heard, and replays again.
- The key of a call is `<operation>#<count>`, under the script's own thread.
- Every call that has an earlier action is looked up before any call acts for the first time.
- A call acts through `actOnce`, so a repeat with other input gets the first answer, and nothing
  acts twice.
- What a script heard is stored, in order, before the program hears it.
- A replay gets the same code, answers, zone, start time and random numbers. `Math.random` starts
  from a seed that nixie keeps with the script. Nothing else that can change reaches the program.
- By default, at most 16 calls of one script are out at once, and 1,000 in its life. A replay
  computes for at most 1 second in 64 MB, and a result has at most 100,000 characters.
- A script ends when its program ends and every call it made has settled, also one that it never
  waited for.
- `changed-path`, `stuck` and `limit` end the script as `stopped`, and so does its 1,001st call. The
  outcome gives the reason and what the script did. Nothing more acts, and the program can't catch
  it.
- A call whose outcome nobody knows throws with `kind: 'unknown'`, and the reason says to look
  before repeating it. When it settles later, the caller gets one message about it.

### What a call returns

- `done` returns its value, and `sent` returns what the service gave, or null. `asked` and `sending`
  wait.
- Every other answer throws an `Error` that the program may catch. It has `kind`, `message`,
  `operation` and, for `refused`, the operation's own `refusal`.
- `kind` is one of `refused`, `denied`, `rejected`, `withdrawn`, `expired`, `invalid`, `failed`,
  `unknown`, `over-limit` and `unreachable`.

### The sandbox

- One sandbox serves every script. Its key is `scripts`, it runs 4 replays side by side, and each
  replay gets a new process and a new engine.
- No replay writes to its disk, and no process outlives its replay. The next replay finds nothing.
- When the sandbox can't be opened, the script waits. `execute` answers `waits` with the reason, and
  the step is tried again after 5 seconds, doubling to 5 minutes. This counts nothing against it.
- `broke` means that a replay in an open sandbox gave no answer within 3 seconds, or that its
  process died. The step replays once more. A second `broke` with nothing new heard between ends the
  script as `stopped`.
- The program kills a late replay. When the program itself doesn't answer, the feature removes the
  sandbox. The other replays in it start again, and count nothing against their scripts.
- `answer` gives a replay's words only to the opening that asked for that job, and takes one `Next`
  for each job.
- The sandbox opens at the first replay and sleeps when no script steps.

### What the model hears

- `execute` waits up to 30 seconds for the script to end or to wait for you. Then the turn goes on
  with the state `running` or `waits`.
- A caller that heard the end in its turn gets no message. A caller that went on gets one message
  when the script ends. When the caller was a task that has finished, its starter gets it.
- Each use of `execute` is its own script, also when two in one turn hold the same code.
- Stopping the turn while `execute` waits stops the script. `execute` sees `ToolUse.signal` abort
  and tells the feature, which stops the script in a write of its own. A stop or a restart of nixie
  leaves the script to go on. After the turn went on, a stop of the turn leaves the script alone,
  and a stop of the work that started it ends it.
- The outcome marks `result` and `why` whole as text from outside, because a script loses the mark
  of where its words came from.
- The outcome counts as private when any answer the script heard was private. The late message then
  gives the states and no words.
- `show` takes a file that the thread may open. A fifth picture is refused in the script.
- The description of `execute` has fewer than 900 characters, gives one example and points to
  `help`. It names no area. The opening block shows the areas, so a change of areas opens no new
  transcript.
- `execute` starts loaded. With `isAlone`, it is the only tool, and `groups` holds no waiting names.
- IDs go in and out as short IDs. A time comes out as ISO text with its offset, from `ModelWords`
  with `times: 'exact'`. Each call reads and shows times in the zone of `scripts.fixed`, passed as
  `zone`, so a script you start in one zone reads "09:00" the same way in another.

## What arrives in the middle

| Arrives                                                     | `scripts.run`, before the first step                                                                                                | A step under way                                                                                                | A script that waits                                         | An ended script                                |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------- |
| a forget of the script, or of the message that asked for it | Its code goes, and it never starts                                                                                                  | The step ends, open cards close, and unstarted sends drop                                                       | The same                                                    | The outcome goes                               |
| a forget of an answer it heard                              | nothing heard yet                                                                                                                   | The next replay stops the script, and says that something it relied on was forgotten                            | The same, at once                                           | The outcome goes                               |
| a pause                                                     | It starts when nixie goes on, and `execute` answers `waits` with the pause as the reason                                            | The calls under way finish. No new step starts                                                                  | It stays                                                    | nothing                                        |
| a crash or restart                                          | The thread steps after the start                                                                                                    | It replays, looks up every call it made, and goes on. A new answer in the caller's turn comes as a message      | It stays, and holds nothing in memory                       | A caller that hadn't heard gets the message    |
| a stop                                                      | ended as `stopped`                                                                                                                  | Calls already sent settle, and the outcome says so                                                              | Open cards close                                            | nothing                                        |
| a silent service                                            | nothing outside is asked                                                                                                            | The call waits by its own operation's limit, then the script waits                                              | It hears the outcome when it comes                          | One message for a send that settles late       |
| a silent sandbox                                            | It waits until the sandbox opens                                                                                                    | A sandbox that doesn't open makes the script wait. One that is open and gives no answer in 3 seconds is `broke` | nothing                                                     | nothing                                        |
| the same request twice                                      | One script, by the tool use's key                                                                                                   | The same script                                                                                                 | The same script                                             | The same outcome                               |
| a year's expiry                                             | nothing                                                                                                                             | nothing                                                                                                         | An answer that has expired ends it, as a forgotten one does | The outcome expires with the answers it quotes |
| a restored store                                            | It waits until you resume                                                                                                           | It goes on after you resume, and a call that isn't in the copy acts as new                                      | The same                                                    | nothing                                        |
| an older store                                              | It has no scripts. After an upgrade, a stored script replays in the new engine, and `changed-path` ends it if it takes another path | the same                                                                                                        | the same                                                    | It reads as it did                             |
| an upgrade that removes an operation                        | `fixed` leaves it out                                                                                                               | Its earlier answers stand, and a new call throws `unreachable`                                                  | the same                                                    | nothing                                        |

## A script against the contract

**Three mails, one card each.** A script sends 3 mails with `Promise.all`, and your rules ask about
each. The step stores 3 actions, 3 cards open, and the script waits. nixie restarts. You approve the
second card. The thread wakes, replays the program with one answer, looks up the other two, and
waits again. You reject the first, which throws in the program, and the program catches it. You
approve the third. The program returns, and the conversation gets one message.

## Contracts shared with other pieces

| Contract                                                                        | Owner                                               | Who uses it                                |
| ------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------ |
| `AssistantTools`, `ModelWords`, `createModelWords`, `actOnce`, `ToolUse.signal` | [agent](./agent.md)                                 | this piece and `tool-surface`              |
| `groups`, and the line that says what came and went                             | the regular tools                                   | the opening block shows the script's areas |
| `findAction` for an operation that has gone                                     | [kernel](./kernel-actions.md)                       | a script that waits across an upgrade      |
| `followsStarter` and `maxActions`                                               | [threads](./threads-and-triggers.md)                | the script's thread                        |
| A persistent sandbox with `answer`, and `HostSilentError`                       | [sandboxes](./built-services.md#sandboxes)          | the scripts feature                        |
| The roles `copies` and `quotes`                                                 | [events and forgetting](./events-and-forgetting.md) | the script and its outcome                 |

## Decisions

- The model reads one tool, `execute`, which takes plain JavaScript. The operation is `scripts.run`,
  because the record needs a noun for what the model wrote.
- A script that goes on looks up what it did and doesn't compare the input. The text of
  [decision 0068](../../decisions/0068-an-action-runs-once-under-its-callers-key.md), which stops a
  script on other input, changes to say so.
- Scripts replay in a sandbox that is kept, and never in a child process of nixie.

## Designer's calls and assumptions

- **The skills a script needs are read from its syntax tree.** Turned down: a dry run with
  placeholder answers. On eight awkward scripts it missed an action in five, and the tree in none.
- **The engine is `quickjs-wasi`.** It sets the clock, the random seed, the memory and the loop
  limit itself. Turned down: `node:vm`, where a script reached `process`; `isolated-vm`, which
  doesn't load in Bun; and `quickjs-emscripten-core`, which gave scripts the real clock and new
  random values. Endless recursion crashes it, so each replay needs its own process.
- **Scripts are shaped for strong models that write large programs,** and tested with them.
- **The description of `execute` is a short guide with one sentence on what nixie can do.** In small
  trials, two models looked something up unasked on 19 of 20 tries with it, and on none without.
  About 450 characters did as well as full signatures, and bare names half as well. Write functions
  in full, as `nixie.notebook.read`.
- **One sandbox for all scripts.** A new process for each replay keeps them apart. One for each
  thread would hold memory for each open task.
- **A replay from the top each time.** Measured at about 7 ms with 200 answers, and 50 ms to start a
  process. Turned down: keeping the program in memory, which a restart loses.
- **Assumes the sandbox wakes in well under a second.** The builder measures it first. When it takes
  longer, the sandbox stays awake while any turn is open.
- **Assumes the same answers give the same path.** The builder replays each test script twice.

## Accepted risks

- **A bug in the engine could let one script read another's words in the sandbox.** Both are yours,
  and it reaches nothing else.
- **A stored script may stop after an engine upgrade.** Its outcome says `changed-path` and what it
  did.

## Builder decides

- How the program talks over `answer` and limits a child, and the words of each refusal.

## Out of scope

- The program that `code.run` starts, and a script that you write or keep.

## Open questions

- **The owner picks the library that reads a script's syntax.** The recommendation is `oxc-parser`,
  because it reads TypeScript, gives the line of each fault, and comes from the project that already
  lints nixie.

## Build order

1. Measure how fast a kept sandbox wakes with this program.
2. `script-replay`, with its types and no sandbox.
3. `script-process`, with the engine, the limits and the kill of a late replay.
4. The feature: checking, storing, stepping, and stopping. `followsStarter` and `maxActions` in
   threads, and `ping` in sandboxes, come first. The text of decision 0068 changes here.
5. `execute`, `help` and `show`, on both ways to offer it.

The builder writes these tests first:

- nixie is killed at each write of a script with 3 actions, and each action exists once.
- A task held to 3 fetches makes 3, through `execute` too.
- The sandbox host goes away while a card waits. You approve, the host returns, and the script
  finishes.
- You forget the message that asked for a script, and no event holds the code.

## Done when

- One distribution offers both ways, and each passes the same journeys: a read and an answer, an
  action with a card, a send that settles late, a forget in the middle, and a restart while a card
  waits.
- A script with 200 reads is killed part way and finishes after the start.
- A script calls a connected server's tool, and one whose tool is removed while the script waits.
- You stop the turn while `execute` waits, and the script stops with its cards closed. When nixie
  restarts there instead, the script goes on.
- A script that starts in one zone and goes on in another reads "09:00" the same way in both.
- A model of each provider writes scripts that pass the journeys. The words of `execute` are tuned
  then.
