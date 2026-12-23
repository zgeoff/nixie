# Scripts

- **Decision records:** [0068](../../decisions/0068-an-action-runs-once-under-its-callers-key.md),
  [0070](../../decisions/0070-a-distribution-chooses-the-model-tools.md)
- **Read with:** `tool-surface`, which owns the regular tools, and
  [events and forgetting](events-and-forgetting.md)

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
carries across. v1's `code.run` is a different tool: it takes a program in any language that reaches
nothing of nixie, and the code feature owns it.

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
// → { state: 'returned', result: { checked: 14, reminded: ['msg-8k2q', …] },
//     actions: [{ operation: 'mail.search', became: 'done', times: 1 },
//               { operation: 'reminders.set', became: 'done', times: 3 }] }
```

```js
await nixie.scripts.help({ area: 'mail' }); // each function of an area, with its form
await nixie.scripts.show({ file: 'fil-3m9d' }); // the model sees this picture with the outcome
```

### What a distribution writes

```ts
const scripts = createScripts({
  replay: createScriptProcess({ limits: standardLimits }), // null refuses every script
  words, // the value that the agent has
  readZone,
});

const agent = createAgent({
  // …
  buildSurface: (host) =>
    scripts.addTo(createToolSurface(host, toolOptions), { gate: skills.gate }),
  // for a distribution whose model gets execute and nothing else: { gate, isAlone: true }
});
// scripts.feature joins the list of features, and scripts.run joins the capabilities table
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
}

interface Heard {
  operation: string;
  count: number; // 1 for the first call of that operation, in the order the script calls
  answer: { ok: true; value: JsonValue } | { ok: false; kind: string; reason: string };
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
// The scripts feature declares the sandbox, and adapters/script-process gives its image and program.
const engine = sandboxes.persistent({
  name: 'engine',
  network: 'none',
  answer: (_key, request) => jobs.answer(request), // the program's only way out
  carryOver: null, // nothing in it matters
  // …
});
```

The program in the sandbox asks `answer` for work, replays one job in a new child process, and sends
the `Next` back with its next request for work.

### What is stored

| Event              | Clear                                                                                           | Sealed                                 |
| ------------------ | ----------------------------------------------------------------------------------------------- | -------------------------------------- |
| `scripts.started`  | the starter's thread, the time                                                                  | the code                               |
| `scripts.fixed`    | the zone, the functions, which of them the model hasn't read how to use                         |                                        |
| `scripts.heard`    | the operation, its count, the place in the order, the kind of answer, a reference to the action | the answer, when the kernel keeps none |
| `scripts.reported` | the state, whether the caller was told                                                          | the outcome                            |

`scripts.reported` has its own subject, `scripts.outcome`, with a reference in the role `copies` to
each action whose answer the script heard.

## Constraints

### Packages

- `@heynixie/script-surface` under `modules/` holds the feature and `execute`. It imports core and
  libs. It never imports `@heynixie/tool-surface`: the type `AssistantTools` belongs to the agent.
- `@heynixie/script-replay` under `libs/` holds the replay and its types, and
  `@heynixie/script-process` under `adapters/` holds the program and the engine. None needs a new
  edge.
- No feature has a line of code for scripts, or knows that they exist.
- The engine is `quickjs-wasi`. It gives a script plain JavaScript, `nixie`, `Date` and `console`
  that prints nowhere, and no module, file, timer or network.

### Starting

- The code has at most 50,000 characters. It is plain JavaScript, and type annotations are stripped.
- Before a script is stored, its syntax tree gives the operations it names. A script that hides one,
  such as `nixie[area]`, or that uses `eval`, is refused with the line and what to write instead.
- When the script names an operation whose skill the model hasn't read, the gate's text comes back,
  and nothing is stored or done.
- The operations still unread are noted with `scripts.fixed`, and never in the input of
  `scripts.run`. A skill that changes between a crash and the repeat then can't make the same call
  look like another.
- A script may use what its starter may use at each step, and no more. What narrows its starter
  narrows it too.
- A script can't call an operation of `scripts`, apart from `help` and `show`, which are no actions.
- An operation that keeps no result (`keepsResult: false`) is refused before it acts, and the reason
  names the regular tool to use.
- Names read in camel case: `garden.open-door` is `nixie.garden.openDoor`. When two operations read
  the same, neither is left to chance: the one whose full name sorts first keeps it, `help` names
  the other, and the package reports the clash. Both stay regular tools.

### Going on

- A step replays the program with everything heard so far, looks up or acts on each call it wants,
  stores what it heard, and replays again.
- The key of a call is `<operation>#<count>`, under the script's own thread.
- Every call that has an earlier action is looked up before any call acts for the first time.
- A call acts through `actOnce`, so a repeat with other input gets the first answer, and nothing
  acts twice.
- What a script heard is stored, in order, before the program hears it.
- At most 16 calls of one script are out at once, and 1,000 in its life.
- A script ends when its program ends and every call it made has settled, also one that it never
  waited for.
- A replay computes for at most 1 second in 64 MB. A result has at most 100,000 characters.
- After `broke`, the step replays once more in a new sandbox. A second failure ends the script as
  `stopped`, with what it did.
- `changed-path` ends the script, and says what it did. Nothing more acts.
- An operation that refuses, or that you reject, throws in the script. The program may catch it. A
  stop, a changed path and an unread skill can't be caught.
- A call whose outcome nobody knows throws with `kind: 'unknown'`, and the reason says to look
  before repeating it. When it settles later, the caller gets one message about it.

### The sandbox

- One sandbox serves every script. Its key is `scripts`, it runs 4 replays side by side, and each
  replay gets a new process and a new engine.
- No replay writes to its disk, and no process outlives its replay. The next replay finds nothing.
- A replay that is late past 3 seconds is killed from outside, with its sandbox when the program
  doesn't answer.
- `answer` gives a replay's words only to the opening that asked for that job, and takes one `Next`
  for each job.
- The sandbox opens at the first replay and sleeps when no script steps.

### What the model hears

- `execute` waits up to 30 seconds for the script to end or to wait for you. Then the turn goes on
  with the state `running` or `waits`.
- A caller that heard the end in its turn gets no message. A caller that went on gets one message
  when the script ends.
- Stopping the turn while `execute` waits stops the script. After the turn went on, a stop of the
  turn leaves the script alone, and a stop of the work that started it ends it.
- The outcome marks `result` and `why` whole as text from outside, because a script loses the mark
  of where its words came from.
- The outcome counts as private when any answer the script heard was private. The late message then
  gives the states and no words.
- The sources of the outcome are the sources of every answer it heard.
- `show` takes a file that the thread may open. A fifth picture is refused in the script.
- The description of `execute` has fewer than 900 characters, gives one example and points to
  `help`. It names no area. The opening block shows the areas, so a change of areas opens no new
  transcript.
- `execute` starts loaded.
- With `isAlone`, the model gets `execute` and no other tool, and `groups` holds no waiting names.
- IDs go in and out as short IDs. A time comes out as ISO text with its offset, from `ModelWords`
  with `times: 'exact'`.

## What arrives in the middle

| Arrives                                                     | `scripts.run`, before the first step                                                                                                | A step under way                                                                                           | A script that waits                                         | An ended script                                |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------- |
| a forget of the script, or of the message that asked for it | Its code goes, and it never starts                                                                                                  | The step ends, open cards close, and unstarted sends drop                                                  | The same                                                    | The outcome goes                               |
| a forget of an answer it heard                              | nothing heard yet                                                                                                                   | The next replay stops the script, and says that something it relied on was forgotten                       | The same, at once                                           | The outcome goes, by `copies`                  |
| a pause                                                     | It starts when nixie goes on, and `execute` answers `waits` with the pause as the reason                                            | The calls under way finish. No new step starts                                                             | It stays                                                    | nothing                                        |
| a crash or restart                                          | The thread steps after the start                                                                                                    | It replays, looks up every call it made, and goes on. A new answer in the caller's turn comes as a message | It stays, and holds nothing in memory                       | A caller that hadn't heard gets the message    |
| a stop                                                      | ended as `stopped`                                                                                                                  | Calls already sent settle, and the outcome says so                                                         | Open cards close                                            | nothing                                        |
| a silent service                                            | nothing outside is asked                                                                                                            | The call waits by its own operation's limit, then the script waits                                         | It hears the outcome when it comes                          | One message for a send that settles late       |
| a silent sandbox                                            | nothing                                                                                                                             | `broke` after 3 seconds, once more in a new one, then `stopped`                                            | nothing                                                     | nothing                                        |
| the same request twice                                      | One script, by the tool use's key                                                                                                   | The same script                                                                                            | The same script                                             | The same outcome                               |
| a year's expiry                                             | nothing                                                                                                                             | nothing                                                                                                    | An answer that has expired ends it, as a forgotten one does | The outcome expires with the answers it quotes |
| a restored store                                            | It waits until you resume                                                                                                           | It goes on after you resume, and a call that isn't in the copy acts as new                                 | The same                                                    | nothing                                        |
| an older store                                              | It has no scripts. After an upgrade, a stored script replays in the new engine, and `changed-path` ends it if it takes another path | the same                                                                                                   | the same                                                    | It reads as it did                             |
| an upgrade that removes an operation                        | `fixed` leaves it out                                                                                                               | Its earlier answers stand, and a new call throws `unreachable`                                             | the same                                                    | nothing                                        |

## Two scripts against the contract

**Three mails, one card each.** A script sends 3 mails with `Promise.all`, and your rules ask about
each. The step stores 3 actions, 3 cards open, and the script waits. nixie restarts. You approve the
second card. The thread wakes, replays the program with one answer, looks up the other two, and
waits again. You reject the first, which throws in the program, and it catches that. You approve the
third. The program returns, and the conversation gets one message.

**A crash between an action and its record.** A script adds a calendar entry. The action commits,
and nixie dies before `scripts.heard` is stored. After the start, the program asks for
`calendar.create#1` again. The zone in `scripts.fixed` is the old one, so its input is the same. If
it did differ, `actOnce` still gives the entry that exists, and the calendar has one entry.

## Contracts shared with other pieces

| Contract                                                      | Owner                                             | Who uses it                                |
| ------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------ |
| `AssistantTools`, `ModelWords`, `actOnce`, `createModelWords` | the agent                                         | this piece and `tool-surface`              |
| `groups`, and the line that says what came and went           | `tool-surface`                                    | the opening block shows the script's areas |
| `findAction` for an operation that has gone                   | the kernel                                        | a script that waits across an upgrade      |
| A thread of its own, with its starter's limits                | threads                                           | the script's thread                        |
| A persistent sandbox with `answer`                            | sandboxes                                         | `adapters/script-process`                  |
| The role `copies`                                             | [events and forgetting](events-and-forgetting.md) | the outcome                                |

## What other pieces asked for

| Need                                           | Answer                                                         |
| ---------------------------------------------- | -------------------------------------------------------------- |
| One distribution that offers both ways         | Provided, as `addTo`                                           |
| A clash of two names reported by this package  | Provided                                                       |
| Pictures from a script                         | Provided, as `show`                                            |
| A lookup that compares no input                | Built, as `findAction`                                         |
| Notes, pages and skills as files for a program | Not here. The code feature takes them, and files owns the need |

## Done when

- One distribution offers both ways, and each passes the same journeys: a read and an answer, an
  action with a card, a send that settles late, a forget in the middle, and a restart while a card
  waits.
- A test kills nixie at each write of a script with 3 actions, and finds each action once.
- A script with 200 reads is killed part way and finishes after the start.
- A script calls a connected server's tool, and one whose tool is removed while it waits.
- A model of each provider writes scripts that pass the journeys. The words of `execute` are tuned
  then.

## Decisions

- One tool named `execute` takes plain JavaScript, with no interpreter written for it.
- The package names are `script-surface`, `script-replay` and `script-process`.
- A script that goes on looks up what it did and doesn't compare the input. The text of
  [decision 0068](../../decisions/0068-an-action-runs-once-under-its-callers-key.md), which stops a
  script on other input, changes to say so.
- The skills a script needs are found in its syntax tree, with no trial in advance.
- Scripts replay in a sandbox that is kept, and never in a child process of nixie.

## Designer's calls and assumptions

- **One sandbox for all scripts.** A new process for each replay keeps them apart. Turned down: one
  for each thread, which holds memory for each open task.
- **A replay from the top each time.** Measured at about 7 ms with 200 answers, and 50 ms to start a
  process. Turned down: keeping the program in memory while it waits, which a restart loses.
- **The program asks for work through `answer`.** Turned down: a command for each replay, which
  starts the engine's program each time.
- **`show` for pictures.** A script's result has no form, so no field can be marked as a picture.
- **30 seconds, 16 calls, 1,000 actions and 50,000 characters** are settings of the package, with
  these defaults.
- **Assumes the sandbox wakes in well under a second.** Nobody has measured it with this program.
  The builder measures it first. When it takes longer, the sandbox stays awake while any turn is
  open, and no contract changes.
- **Assumes `quickjs-wasi` gives the same path for the same answers.** The builder replays each test
  script twice and compares.

## Accepted risks

- **A bug in the engine could let one script read another's words in the sandbox.** Both belong to
  you, and the sandbox reaches nothing else.
- **A stored script may stop after an engine upgrade.** You would see `changed-path` in its outcome,
  with what it did, and the assistant can write a new one.
- **A model may send a mail twice after an unknown outcome.** The error tells it to look first, as
  with a regular tool.

## Builder decides

- How the program talks over `answer`, and how it limits a child's time and memory.
- The parser, and the words of each refusal.
- The description of `execute` until it is tuned.
- The names of internal functions, files and tests.

## Out of scope

- The program that `code.run` starts, and its languages.
- A script that you write or keep. Each script belongs to one call.
- Which of the two ways the standard distribution offers. Its configuration says so.

## Open questions

- **The owner settles the name `scripts.run`.** The model reads `execute`, and rules, cards and the
  activity page show `scripts.run`. The recommendation is to keep it, and the code uses it until
  then.
