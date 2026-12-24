# Actions

- **Decision records:** [0066](../../decisions/0066-presence-is-opaque-evidence.md),
  [0068](../../decisions/0068-an-action-runs-once-under-its-callers-key.md),
  [0078](../../decisions/0078-one-check-before-the-rules.md)
- **Read with:** [cards and answers](../../architecture/cards-and-answers.md), which owns what you
  see and press, and [sends](sends.md), which owns everything after an action leaves nixie

Everything nixie does is an action: one run of an operation, judged by the rules and recorded. The
path from the request to its result is built, and
[features and operations](../../architecture/features.md) describes it. This design adds what the
other pieces need from it: a press that can be made again with a tap, what a feature may learn about
its caller, tools that hide until they are of use, reads that record their own use, and what the
kernel offers before a host starts and while it stops.

## Shape

```mermaid
flowchart LR
  request --> check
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
| Runs an approved action once, with the version you approved                                                               | kept, built     | `it runs the approved call once, with the step run, the sequence of the stored call and the approval`                                     |
| Returns the open card when the same work asks for the same thing again, and joins an approved action that hasn't finished | changed         | Each request is its own action, as record 0068 says. The tools tell the assistant what already waits                                      |
| Lets the assistant ask to forget an action of its own thread                                                              | kept            | `it takes the ID that an owner message, a reply and a log.read entry show as a record to remove`. `tx.forget` takes such an action, below |
| Lets the assistant read back the earlier tool results of its own thread, paged and searched                               | kept            | The [agent](../../architecture/asks-and-reads.md) owns the read. The kernel keeps the results                                             |
| Gives a step under way 30 seconds when nixie stops                                                                        | kept, not built | The builder writes one, on the manual clock                                                                                               |
| "Always allow" for a command covers its first words, and for a screen act the host alone                                  | kept, not built | An operation says how each argument is pinned. [Rules](rules.md) holds the tests                                                          |

## Contracts

### A refusal that a tap can lift

```ts
type Ruling = /* …existing kinds */ { kind: 'deny'; reason: RulingReason; canRetry?: true };
// canRetry: better evidence may let the same request through, so it uses up no key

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
  wasHeld?: true; // it was given during a pause, so the session that gave it may have ended since
};
// The policy also judges `kernel.answer` again in the write that rejects, retries or holds, so an
// answer from a session that ended in between changes nothing.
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
  // Whether the caller may run the operation now, on each of the things when any are named.
  holds: (operation: string, uses?: readonly SubjectRef[]) => boolean;
}

// check, impact, prepare and apply all get it as tx.action. apply's has one more field:
// approvedBy: readonly SubjectRef[] | null, the cause of the answer that approved the action. It is
// null for an action that waited on no card.
interface UntypedCapability {
  // …existing members
  origin: ActionOrigin; // for a service that uses a port in the caller's name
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
  // One operation by its own name or its tool name, hidden or not, or null. A caller that runs what
  // a model named uses it, because the operation may have been hidden since the model read its list.
  findListing: (name: string) => Listing | null;
}

interface Listing {
  // …existing fields
  group: { name: string; about: string | null }; // the feature
  isFromOutside: boolean; // whether another feature brought it, so its words come from outside nixie
  pins: Readonly<Partial<Record<string, Pin>>>; // as the operation gives them
}

interface WriteTx<S extends Scope> {
  // Also takes another action: one whose cause names a subject of this feature's own, or shares a
  // subject, such as the thread, with the cause of the action whose apply forgets. Any other action
  // throws, as does the action that forgets. A port and a worker act only on the first of the two.
  forget: (subject: OwnSubject<S> | { type: 'kernel.action'; id: string }) => Promise<ForgetResult>;
}

interface WorkerContext<S extends Scope> {
  // Aborts when nixie begins to stop, before signal does. A round that runs one piece of work after
  // another starts no new piece from then.
  closing: AbortSignal;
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
  // Another owner's subject throws.
  readLastCredited: (subjects: readonly SubjectRef[]) => Promise<ReadonlyMap<string, number>>;

  // How many actions each subject caused that haven't ended, by ID, for one of the feature's own
  // types. No entry for none. Another owner's type throws.
  readOpenActionCounts: (subjectType: string) => Promise<ReadonlyMap<string, number>>;
}

interface RunningService {
  // …existing members. The start of a restored store calls it once nixie is held, before it settles
  // anything that the copy cut. A start cut in between calls it again.
  onRestored?: () => Promise<void>;
}

// readHolds says which copy a restored store came from, and when that copy was made.
type HoldReason = /* …existing */ { kind: 'restored'; copyID: string; takenAtMs: number };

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

### What a result says it changed

```ts
await capability.act('reminders.set', { text: 'Return the library books', atMs });
// → { kind: 'done', actionID: '71aa…', value: { … }, changed: 'Return the library books' }

type ActionResult = /* …existing kinds */ {
  kind: 'done';
  /* …existing fields */ changed?: string; // left out when the action changed no data
};
```

### Before the host starts, and as it stops

```ts
const ports = createKernelPorts(); // the distribution's first line
const health = createHealth({ clock, checks: [createWorkCheck(ports.readStatus) /* … */] });
const started = await startHost(installation, { /* …existing plan */ ports });
await started.host.stop({ graceMs: 30_000 });
```

```ts
interface KernelPorts {
  readWaitingQuestions: WiredReadPort<[], readonly WaitingQuestion[]>; // cards and answers
  // with the input as the operation reads it, so its reader checks the value that runs
  readAskedAction: WiredReadPort<
    [from: { actionID: ActionID } | { questionID: QuestionID }],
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
collectMarkedValues(schema, value);
// → [{ path: ['photo'], mark: { kind: 'file', … }, value: 'fil_9k2', isSure: true, isName: false }]
// isSure is false when the parser may have read the value as something else, such as a link.
// isName is true when the value names a key, as in a record from files to captions.
// textMarks: the marks whose fields also take text, for what a model wrote with short IDs and times.
// isEveryBranch: also the branches after the first that the value surely fits.
collectMarkedValues(schema, value, { textMarks, isEveryBranch });

// The value of each field.file() that the type reaches as it parses, also one that a JSON Schema
// can't show, such as a file in a set.
collectParsedFiles(type, sent); // → [{ value: 'fil_9k2', mediaTypes: ['image/*'], maxBytes: null }]

// Whether the type takes the input only because its file fields take the values that the last
// argument picks. False for a text that another branch takes too.
isFileNeeded(type, sent, (file) => file.value === 'fil_9k2');

// A zod type as a JSON Schema that also notes a refine, a transform and whatever else JSON Schema
// can't say. A walk over the schema of a listing reads these notes too, and the listing never shows
// them.
buildFieldSchema(type, 'input');
```

## Constraints

### Keys

- The kernel records an action denied with `canRetry`, and keeps no key for it. The same request
  under the same key is then judged anew. `findAction` answers null for it.
- `kernel.answer` that ends as `not-run` around such a deny gives its own key back, in the write
  that settles it. The event says so in clear, so a rebuilt table is the same.
- Activity leaves such a deny out, as it leaves out a routine read.
- An action refused in its commit after its `prepare` ran ends with no `canRetry` and keeps its key,
  so the same request never runs the `prepare` twice.
- An approval whose commit is refused for a tap leaves the card open. When a `prepare` has begun,
  the card is already claimed, so the action ends as denied with no `canRetry`.
- Any other deny spends its key, as today.
- An action's record keeps a keyed digest of its input, to compare a repeat under the same key. The
  digest covers the operation's name and each field that the operation doesn't mark as secret.
- In place of each secret field of the input and the result, the record keeps a fixed mark and no
  digest. Code inside nixie that holds the root key could match the digest of a short secret, such
  as a card's code, by trying every possible value.
- nixie refuses to start a feature that marks a field as secret when the input or the result has no
  field of that name, because the record would keep the secret whole under its real name.
- An input whose schema refuses the mark can read as private, until you open it.
- A caller gives a changed secret a new key. The web client never sends two different inputs under
  one `clientActionID`, also when only a secret field differs.
- The kernel never reads the evidence of a tap. It keeps it with the action.

### Who is asking

- `holds` answers for the capability that asked for the action: its operations, and its limits on
  what they may use. The kernel keeps both with an action that waits on a card or that made a send.
  So `apply` after your answer, and each attempt of a send, get the same reply, across a restart
  too.
- The kept operations are names in clear, on the event that settles the action as asked or sending.
  All that a connected server brings is one name.
- Narrowing a thread later doesn't change what a waiting action holds. The rules still judge it.
- `holds` is false for an operation that has gone.
- `holds` never asks the rules. A feature uses it to leave something out, and never to allow
  something.

### Reads that record their own use

- `impact` runs at every check of an action, so keep it cheap. Keeping one action takes about 15 ms
  in memory, and 19 to 20 ms on disk on a quiet machine. The target is 20 ms.
- An action whose impact says that it changes nothing may append only the kinds in `recordsUse`, and
  only of its own feature or, for `kernel.result`, of the kernel. Any other event fails it, as
  today.
- Such an action may also append, through a port, the kinds that the port names in its own
  `recordsUse`. A port that names none may append none, whatever another port names. Each is a kind
  of the port's own feature, or the start refuses it. So a paid search charges and a mail's links
  get their IDs, and neither feature names the other.
- Such an action is still a read to the rules, and still routine in activity.

### Marked values

- The walk never leaves out a marked value. In a choice, it takes every branch up to the first that
  the value surely fits, because the parser takes one of those.
- A value surely fits only when the walk read every keyword that decides it. A pattern, a format, a
  length, a refine and a keyword that the kernel doesn't know leave the fit open.
- A mark is sure when every branch that the parser may take has it. When a mark isn't sure, look at
  the value too before you act on it. A text that names no file is only a text.
- The walk never runs a pattern from a schema, because a schema from outside may hold a pattern that
  never finishes. So a file under a pattern of keys isn't sure.
- `collectParsedFiles` gives each value that a `field.file()` took as the type parsed, also in a
  branch that then failed.
- An input type gives the same value each time it parses an input. The kernel parses a held action's
  input again when you answer, and the file check parses it again to find each file.
- A template literal never holds a file, because no field in it takes a value of its own. The kernel
  refuses to read the schema of one that does.
- A service's `checkInput` gets the input as it was sent and as the parser gave it. The input as
  sent decides the branch, and still has a file that a transform changes. The parsed input has each
  default.

### What a result says it changed

- `changed` is on a `done` result of an action whose impact said `changesData`. It joins the texts
  of the operation's `content` fields, one on each line, from the input that ran, with your edits.
- For an operation that names no `content`, `changed` joins every text of the input, because the
  rules treat each of its fields as content.
- Each time it gives a result, the kernel reads `changed` from the input as the operation's schema
  parses it, and cuts out known secrets. The action's own record keeps no copy, so forgetting the
  input removes `changed` too. The live result, a repeat under the same key and the late notice give
  the same words.
- A late notice that a thread took keeps `changed` until the action is forgotten, even after the
  operation is gone.
- `changed` is left out when the result or a line of the card is private, when the card's words
  could not be kept or read, and when the operation is gone by the time the kernel reads `changed`.
- The results that `kernel.answer` and `kernel.result` return never have `changed`. A line of the
  card can turn private later, and no caller of theirs needs it.
- Work that the kernel runs outside a transaction, such as `kernel.answer`, gives no `changed` of
  its own. The action you approved says what it changed.

### Offered operations

- `isOffered` hides an operation from `listOffered` alone. A request for it by name still runs its
  check and the rules. When `isOffered` throws, the operation shows, and the log says which one
  failed.
- `findAction` answers for an operation that a release removed or that a feature took away. Today it
  does so only while some feature brings operations of others. It answers only the actor that asked,
  because no reach says who may use an operation that has gone, and it never gives a secret result.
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
- An open action waits on a card, prepares, or has a send still to end. An approved one prepares
  from the moment its card closes. One that prepares reads as `preparing`, and shows only when it
  has a key or your approval, because any other is recorded as it commits. A send that is `queued`
  or `waiting-answer` hasn't begun, so a stop cancels it. One that is `attempting` or `working` ends
  by itself.
- The kernel keeps the newest time of a ruling for each item in its `credits`, in clear, because a
  credit is an ID and a version. A place judged for background work counts when its ruling changes.
- `kernel.activity({ actionID })` returns that one record, however old, with a null summary when its
  words were forgotten, and an empty page for an ID that names nothing.

### What arrives in the middle

[Cards and answers](../../architecture/cards-and-answers.md) covers an action once it has a card.

| Arrives                  | Before the rules allow it                                                     | `prepare` runs                                                          |
| ------------------------ | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| a forget of the action   | ends as failed, and keeps nothing                                             | cut off once, and ends as failed                                        |
| a stop of the work       | ends as `revoked`                                                             | runs to its end, then `revoked`, and `apply` never starts               |
| a pause                  | an action inside nixie runs, and a send waits                                 | goes on, and its send waits                                             |
| a stop of nixie          | isn't claimed                                                                 | has `graceMs`, then ends as a crash would                               |
| a crash or restart       | An action that didn't commit never happened, and its key finds nothing        | ends as failed, says that part of it may have run, and never runs again |
| a silent outside service | nothing to wait for                                                           | `prepare` reaches nothing outside, so it can't wait on one              |
| the same request twice   | One action under one key. A second waits for the first, then reads its result | the same                                                                |
| a rule that changed      | judged by the new rule                                                        | judged again in the commit                                              |

## Contracts shared with other pieces

| Contract                                                      | Owner                                                                    | Who uses it                                                                                 |
| ------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `canRetry`, `PolicyInput.answers`, the answer check's `cause` | the kernel                                                               | [rules](rules.md) set and read them. The web server words `canRetry` as a request for a tap |
| `ActionOrigin` and `capability.origin`                        | the kernel                                                               | the agent and threads, when they use a feature's port for a thread                          |
| `readInstalled`, `pins`                                       | the kernel                                                               | rules                                                                                       |
| `listOffered`, `group`, the words of the kernel's operations  | the kernel gives them, the assistant's tools word them                   | whatever shows tools to a model                                                             |
| `createKernelPorts`                                           | the kernel                                                               | health, notifications, secrets                                                              |
| `HealthCheck`, `PartReport`, `HealthPort`, `Log`              | the kernel declares them, as [health and logs](health-and-logs.md) shows | every package that gives a check                                                            |
| `Host.restoredFrom`, `host.stop`                              | the kernel                                                               | the [distribution](distribution.md)                                                         |
| `collectMarkedValues`                                         | the kernel                                                               | files, the agent, the assistant's tools                                                     |
| `ForgetResult`, and what a forget follows                     | [events and forgetting](events-and-forgetting.md)                        | `tx.forget` of an action                                                                    |
| `checkAttempt`, with the attempt's contacts                   | [outside access](outside-access.md)                                      | secrets and sandboxes                                                                       |
| `Status.refusedPlaces`, `reaches`, the `reach` check          | [background network](background-network.md)                              | health, the page "What keeps failing", workers, rules                                       |

## Designer's calls and assumptions

- **A refusal for a tap frees the key.** Turned down: a second key for the press with the tap. Every
  lookup would need both, and an approval's own key would still be spent.
- **Assumes that the list of a capability's operations is small.** It is kept once for each card.
  The builder measures one with every tool of three connected servers. Above 16 KB, keep a digest
  and the list once.

## Accepted risks

- **A repeat of a refused press is a new action**, so a page that retries without a tap adds one
  refused record each time. They stay out of activity.
- **A repeat under the same key with another secret gets the answer of the first try,** and the new
  secret is never kept. The kernel has nothing left to compare it with. No part of nixie does this
  by itself, because each press, each call of the model and each read of memory for a turn has its
  own key.
- **A forgotten action keeps the digest of the fields that aren't secret,** so a repeat under its
  key still finds it. Code inside nixie that holds the root key could check a guess at the whole
  input, such as a name.

### Public names

- Export each name from the kernel's entries by itself, and from `.` and `./import` only a name that
  product code uses. Feature authors build on these names, so don't promise them one that nothing
  uses.
- Keep `allowAll` and `AttemptContext` though no product code uses them. A distribution that wants
  no consent passes `allowAll` as its policy, and a feature that writes an attempt as a function of
  its own types it with `AttemptContext`.
- Export a name that only other packages' tests use, such as `SendID`, from `./test-utils`. Delete a
  helper there that nothing uses.

## Builder decides

- Where a question keeps the operations that its caller holds.
- The wording of reasons, and the names of internal functions, tables and tests.

## Out of scope

- What the rules decide: [rules](rules.md).
- Attempts, probes and lanes: [sends](sends.md).
- What a forget erases and what it leaves: [events and forgetting](events-and-forgetting.md).
- A cost on a result. The spending feature's port charges and settles.

## Build order

1. `readInstalled`, so [rules](rules.md) can take its whole consent when it is made. The `works` set
   of `readInstalled` stays empty until [background network](background-network.md) lets a worker
   declare that it goes outside.
2. `canRetry` and `answers`, in one change with `tapLevels`. Prove them on the kernel's test host
   with made-up tap evidence. The web server's retry comes with its taps.
3. `createKernelPorts`, `HealthCheck`, `restoredFrom` and `stop({ graceMs })`.
4. `holds`, `origin` and `onlyUses`.
5. `listOffered`, `isOffered`, `about`, `pins`, `recordsUse`, `readLastCredited`, the open actions,
   and `once` on a worker's `act`.
6. `collectMarkedValues`, moved from the files module.

Steps 1 to 3 come before any feature, because other designs build on them.

## Done when

The first three are the first tests to write.

- An action refused for a tap goes through with the same key and a tap, and acts once.
- An approval refused for a tap goes through the same way, and the approved action runs once.
- The tables rebuilt from the log hold the same keys.
- A step under way at a stop commits within `graceMs`, and nothing new starts.
- `holds` gives the same reply before a card and after your answer, across a restart.
- A read that appends a kind outside `recordsUse`, its own or that of the port it uses, fails and
  leaves no event. A paid read charges once.
- A queued, a running and a still working send of a task show in `kernel.activity` as open.
- `findAction` answers for a removed operation in a distribution where nothing brings operations.
- `capability.list` has no caller left.
