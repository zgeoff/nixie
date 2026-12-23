# Actions

- **Decision records:** [0066](../../decisions/0066-presence-is-opaque-evidence.md),
  [0068](../../decisions/0068-an-action-runs-once-under-its-callers-key.md),
  [0078](../../decisions/0078-one-check-before-the-rules.md)
- **Read with:** [cards and answers](cards-and-answers.md), which owns what you see and press, and
  [sends](sends.md), which owns everything after an action leaves nixie

Everything nixie does is an action: a call to one operation, judged by the rules and recorded. The
path from a call to its result is built, and
[features and operations](../../architecture/features.md) describes it. This design adds what the
other pieces need from it: a press that can be made again with a tap, what a feature may learn about
its caller, tools that hide until they are of use, reads that record their own use, and what the
kernel offers before a host starts and while it stops.

## Shape

```mermaid
flowchart LR
  call --> check
  check --> rules
  rules -->|allow| prepare
  rules -->|ask| card[a card, then your answer]
  card --> prepare
  prepare --> apply
  apply --> result
  rules -->|deny| denied["denied, and the key is spent"]
  rules -->|"deny with canRetry"| again["denied, and the key is free"]
```

## Behaviours

| What v1 does                                                                                                              | v2              | v1 test to carry across, or the reason for a change                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| A press refused for want of a passkey can be made again under the same ID                                                 | kept, not built | v1 has no test. The first test below is it                                                                                                |
| Runs an approved call once, with the version you approved                                                                 | kept, built     | `it runs the approved call once, with the step run, the sequence of the stored call and the approval`                                     |
| Returns the open card when the same work asks for the same thing again, and joins an approved action that hasn't finished | changed         | Each call is its own action, as record 0068 says. The tools tell the assistant what already waits                                         |
| Lets the assistant ask to forget a call of its own thread                                                                 | kept            | `it takes the ID that an owner message, a reply and a log.read entry show as a record to remove`. `tx.forget` takes such an action, below |
| Lets the assistant read back the earlier tool results of its own thread, paged and searched                               | kept            | The [agent](agent-asks-and-reads.md) owns the read. The kernel keeps the results                                                          |
| Gives a step under way 30 seconds when nixie stops                                                                        | kept, not built | The builder writes one, on the manual clock                                                                                               |
| "Always allow" for a command covers its first words, and for a screen act the host alone                                  | kept, not built | An operation says how each argument is pinned. [Rules](rules.md) holds the tests                                                          |

## Contracts

### A refusal that a tap can lift

```ts
type Ruling = /* …existing kinds */ { kind: 'deny'; reason: RulingReason; canRetry?: true };
// canRetry: better evidence may let the same call through, so it uses up no key

type ActionResult = /* …existing kinds */ {
  kind: 'denied';
  /* …existing fields */ canRetry?: true;
};

// What the policy hears when you approve a card or send again: the action that the answer lets run.
interface PolicyInput {
  // …existing fields
  answers?: { operation: string; effects: readonly Effect[] };
}

// The check that judges your answer to a card says who pressed, so a policy can refuse a session
// that has ended.
type Check = /* …existing kinds */ {
  kind: 'answer';
  /* …existing fields */ cause: readonly SubjectRef[];
};
```

### Who is asking

```ts
// The code feature gives a script your notes only when its caller may read them.
const text = tx.action.holds('notebook.read', [note]) ? await notes.readText(tx.wired, note) : null;
```

```ts
interface ActionOrigin {
  // …existing fields: actor, cause
  onlyUses: readonly UseLimit[]; // such as the one account a task is held to
  // Whether the caller can call the operation now, on each of the things when any are named.
  holds: (operation: string, uses?: readonly SubjectRef[]) => boolean;
}

// check, impact, prepare and apply all get it as tx.action.
interface UntypedCapability {
  // …existing members
  origin: ActionOrigin; // for a service that calls a port in the caller's name
}
```

### What a feature offers

```ts
kit.feature({
  about: 'Your mailbox', // one line for the model's list of tool groups
  operations: {
    'mail.send': kit.operation({
      isOffered: (tx) => readHasMailbox(tx), // hides the tool. The operation still refuses by itself
      // …
    }),
    'memory.recall': kit.operation({
      recordsUse: ['memory.surfaced'], // the only kinds that this read may append
      impact: () => READS,
      // …
    }),
    'terminal.run': kit.operation({
      pins: { command: 'first-words', folder: 'any' }, // how an offered rule pins each argument
      // …
    }),
  },
});
```

```ts
// A port that a read may call, although it writes. It names the kinds that a read may cause by it.
const charge = kit.port(writeCharge, { recordsUse: ['spending.charged'] });
```

```ts
type Pin = 'exact' | 'first-words' | 'any'; // an argument with no pin here is 'exact'

interface UntypedCapability {
  listOffered: (wired: WiredRead) => Promise<readonly Listing[]>; // replaces list()
}

interface Listing {
  // …existing fields
  group: { name: string; about: string | null }; // the feature
}

interface WriteTx<S extends Scope> {
  // Also takes a call: an action whose cause names a subject of this feature's own, or one in the
  // cause of the action that forgets.
  forget: (subject: OwnSubject<S> | { type: 'kernel.action'; id: string }) => Promise<ForgetResult>;
}

interface WorkerContext<S extends Scope> {
  // once: the key, so a round that a crash cut acts once
  act: (
    operation,
    input,
    options?: { cause?: readonly SubjectRef[]; once?: string },
  ) => Promise<ActionResult>;
}

interface ReadTx<S extends Scope> {
  // …existing members
  // When each of the feature's own subjects last decided a ruling, by ID. No entry for never.
  readLastCredited: (subjects: readonly OwnSubject<S>[]) => Promise<ReadonlyMap<string, number>>;
}

interface WiredRead {
  // …existing members. For a policy, which judges a server's tool that arrives while nixie runs.
  readInstalled: () => {
    operations: readonly (Listing & { broughtBy?: string })[];
    subjectTypes: ReadonlySet<string>;
    works: ReadonlySet<string>; // names of workers, runners and services that go outside: 'mail.poll'
  };
}

interface WiredTx {
  // …existing members, and readInstalled, because a write's handle opens every read port too
  readInstalled: WiredRead['readInstalled'];
}
```

### Before the host starts, and as it stops

```ts
const ports = createKernelPorts(); // the distribution's first line
const health = createHealth({ checks: [createWorkCheck(ports.readStatus) /* … */] });
const started = await startHost(installation, { /* …existing plan */ ports });
await started.host.stop({ graceMs: 30_000 });
```

```ts
interface KernelPorts {
  readWaitingQuestions: WiredReadPort<[], readonly WaitingQuestion[]>; // cards and answers
  readAskedAction: WiredReadPort<
    [questionID: QuestionID],
    { actionID: ActionID; operation: string; input: unknown } | null
  >;
  readStatus: () => Promise<Status>; // what kernel.status returns
}

interface Host {
  // …existing members
  restoredFrom: string | null; // the copy's ID, from the start that finds its mark until you resume
  stop: (options: { graceMs: number }) => Promise<StopReport>;
}

// Every value that a field of the schema marks, such as a file, an ID or a time. The walk that finds
// files today moves here, beside field.
collectMarkedValues(schema, value); // → [{ path: ['photo'], mark: { kind: 'file', … }, value: 'fil_9k2' }]
```

## Constraints

### Keys

- The kernel records an action denied with `canRetry`, and keeps no key for it. The same call under
  the same key is then judged anew. `findAction` answers null for it.
- `kernel.answer` that ends as `not-run` around such a deny gives its own key back, in the write
  that settles it. The event says so in clear, so a rebuilt table is the same.
- Activity leaves such a deny out, as it leaves out a routine read.
- Any other deny spends its key, as today.
- The kernel never reads the evidence of a tap. It keeps it with the action.

### Who is asking

- `holds` answers for the capability that made the call: its operations, and its limits on what they
  may use. A question keeps both, so an action that runs after your answer gets the same reply.
- Narrowing a thread later doesn't change what a waiting action holds. The rules still judge it.
- `holds` is false for an operation that has gone, and for a question of an older store that kept no
  operations.
- `holds` never asks the rules. A feature uses it to leave something out, and never to allow
  something.

### Reads that record their own use

- An action whose impact says that it changes nothing may append only the kinds in `recordsUse`, and
  only of its own feature or, for `kernel.result`, of the kernel. Any other event fails it, as
  today.
- Such an action may also append, through a port, the kinds that the port names in its own
  `recordsUse`. Each is a kind of the port's own feature, or the start refuses it. So a paid search
  charges and a mail's links get their IDs, and neither feature names the other.
- Such an action is still a read to the rules, and still routine in activity.

### Offered operations

- `isOffered` hides an operation from `listOffered` alone. A call by name still runs its check and
  the rules. When `isOffered` throws, the operation shows.
- `findAction` answers for an operation that a release removed or that a feature took away. Today it
  does so only while some feature brings operations of others.
- The kernel's own operations carry no word for a model about a thread or a task, and no `toolName`.
  The assistant's tools name and word them, exactly as they read now.
- `first-words` fits a text argument alone. `any` needs another limit: a destination on the action,
  or an argument pinned by `first-words`. An action with neither gets no offered rule. The start
  refuses a feature that pins an argument it doesn't have.
- `kernel.forget` refuses a subject whose type is declared `neverForgotten`, and says that its owner
  ends it. [Events and forgetting](events-and-forgetting.md) owns the declaration.

### Ports and stopping

- A port of `createKernelPorts` throws when it is called before `startHost` takes the ports.
- `host.stop` first claims nothing new: no step, no round of a worker, no send. What is under way
  keeps its signal and may commit. At `graceMs` the signals abort, and the next start treats the
  rest as cut by a crash.
- `kernel.activity({ about, state: 'open' })` lists the actions of that work that haven't ended,
  each with its sends and their states. A page can then say which of them a stop cancels.
- The kernel keeps the newest time of a ruling for each item in its `credits`, in clear, because a
  credit is an ID and a version. A place judged for background work counts when its ruling changes.
- `kernel.activity({ actionID })` returns that one record, however old, with a null summary when its
  words were forgotten, and an empty page for an ID that names nothing.

### What arrives in the middle

[Cards and answers](cards-and-answers.md#what-arrives-in-the-middle) covers an action once it has a
card.

| Arrives                  | Before the rules allow it                                                     | `prepare` runs                                                          |
| ------------------------ | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| a forget of the action   | ends as failed, and keeps nothing                                             | cut off once, and ends as failed                                        |
| a stop of the work       | ends as `revoked`                                                             | runs to its end, then `revoked`, and `apply` never starts               |
| a pause                  | a call inside nixie runs, and a send waits                                    | goes on, and its send waits                                             |
| a stop of nixie          | isn't claimed                                                                 | has `graceMs`, then ends as a crash would                               |
| a crash or restart       | A call that didn't commit never happened, and its key finds nothing           | ends as failed, says that part of it may have run, and never runs again |
| a silent outside service | nothing to wait for                                                           | `prepare` reaches nothing outside, so it can't wait on one              |
| the same request twice   | One action under one key. A second waits for the first, then reads its result | the same                                                                |
| an older store           | A deny stored under a key keeps it. The next press has a new ID               | can't be there                                                          |
| a rule that changed      | judged by the new rule                                                        | judged again in the commit                                              |

## Contracts shared with other pieces

| Contract                                                      | Owner                                                                    | Who uses it                                                                              |
| ------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `canRetry`, `PolicyInput.answers`, the answer check's `cause` | the kernel                                                               | [rules](rules.md) set and read them. The web server words `canRetry` as a call for a tap |
| `ActionOrigin` and `capability.origin`                        | the kernel                                                               | the agent and threads, when they call a feature's port for a thread                      |
| `readInstalled`, `pins`                                       | the kernel                                                               | rules                                                                                    |
| `listOffered`, `group`, the words of the kernel's operations  | the kernel gives them, the assistant's tools word them                   | whatever shows tools to a model                                                          |
| `createKernelPorts`                                           | the kernel                                                               | health, notifications, secrets                                                           |
| `HealthCheck`, `PartReport`, `HealthPort`, `Log`              | the kernel declares them, as [health and logs](health-and-logs.md) shows | every package that gives a check                                                         |
| `Host.restoredFrom`, `host.stop`                              | the kernel                                                               | the [distribution](distribution.md)                                                      |
| `collectMarkedValues`                                         | the kernel                                                               | files, the agent, the assistant's tools                                                  |
| `ForgetResult`, and what a forget follows                     | [events and forgetting](events-and-forgetting.md)                        | `tx.forget` of a call                                                                    |
| `checkAttempt`, with the attempt's contacts                   | [outside access](outside-access.md)                                      | secrets and sandboxes                                                                    |
| `Status.refusedPlaces`, `reaches`, the `reach` check          | [background network](background-network.md)                              | health, workers, rules                                                                   |

## What other pieces asked for

| Need                                                       | Answer                                                     |
| ---------------------------------------------------------- | ---------------------------------------------------------- |
| `holds` and `onlyUses` for a feature                       | Provided as asked                                          |
| Failures outside an action                                 | Provided as `ports.readStatus`                             |
| A read that records its use                                | Provided as `recordsUse`                                   |
| A tool hidden until it is of use, and a line about a group | Provided as asked                                          |
| One activity record by its ID                              | Provided on `kernel.activity`                              |
| The assistant's forget of a call in its own thread         | Provided on `tx.forget`. `kernel.forget` stays yours alone |
| Which rule last decided something                          | Provided as `readLastCredited`                             |
| What a stop would cancel                                   | Provided as `kernel.activity` with `state: 'open'`         |
| A marked block for text from a model                       | Provided as `field.modelText()`                            |
| A cost on a result                                         | Refused. The spending feature's port charges and settles   |

## Designer's calls and assumptions

- **A refusal for a tap frees the key.** Turned down: a second key for the press with the tap. Every
  lookup would need both, and an approval's own key would still be spent.
- **Assumes that the list of a capability's operations is small.** It is kept once for each card.
  The builder measures one with every tool of three connected servers. Above 16 KB, keep a digest
  and the list once.

## Accepted risks

- **A repeat of a refused press is a new action**, so a page that retries without a tap adds one
  refused record each time. They stay out of activity.

## Builder decides

- Where a question keeps the operations that its caller holds.
- The wording of reasons, and the names of internal functions, tables and tests.

## Out of scope

- What the rules decide: [rules](rules.md).
- Attempts, probes and lanes: [sends](sends.md).
- What a forget erases and what it leaves: [events and forgetting](events-and-forgetting.md).

## Build order

1. `readInstalled`, so [rules](rules.md) can take its whole consent when it is made.
2. `canRetry` and `answers`, in one change with `tapLevels` and the web server's retry.
3. `createKernelPorts`, `HealthCheck`, `restoredFrom` and `stop({ graceMs })`.
4. `holds`, `origin` and `onlyUses`.
5. `listOffered`, `isOffered`, `about`, `pins`, `recordsUse`, `readLastCredited`, the open actions,
   and `once` on a worker's `act`.
6. `collectMarkedValues`, moved from the files module.

Steps 1 to 3 come before any feature, because other designs build on them.

## Done when

The first three are the first tests to write.

- A press refused for a tap goes through with the same `clientActionID` and a tap, and acts once.
- An approval refused for a tap goes through the same way, and the approved action runs once.
- The tables rebuilt from the log hold the same keys.
- A step under way at a stop commits within `graceMs`, and nothing new starts.
- `holds` gives the same reply before a card and after your answer, across a restart.
- A read that appends a kind outside `recordsUse`, its own or that of the port it calls, fails and
  leaves no event. A paid read charges once.
- A queued, a running and a still working send of a task show in `kernel.activity` as open.
- `findAction` answers for a removed operation in a distribution where nothing brings operations.
- `capability.list` has no caller left.
