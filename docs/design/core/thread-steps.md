# Thread steps

- Decision records: [0064](../../decisions/0064-capabilities-decide-reach.md),
  [0068](../../decisions/0068-an-action-runs-once-under-its-callers-key.md),
  [0071](../../decisions/0071-a-narrow-agent-layer.md)
- Read with: [threads and triggers](./threads-and-triggers.md), which says what wakes a thread

A feature's runner steps its thread when a message wakes it. The steps are built. This design lets a
runner answer you during a pause, leave messages for the next step, hold a task run to a number of
calls, keep words it heard, and work under the permissions of the thread that started it. It also
holds the reads that other features get.

## Shape

```mermaid
flowchart LR
  inbox[a thread's inbox] -->|a message that wakes| step
  pause[a pause of all of nixie] -.->|holds| step
  table[capabilities table] -->|what it may do| step
  step -->|act, counted| kernel[the kernel]
  step -->|take, say, hear| log[(event log)]
  log --> reads[reads for other features]
```

## Behaviours

"Built" means that the code does it today. The tests named are v1's, to carry across.

| v1                                                                                                                                             | v2                                                                                | v1 test                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Caps how often a task run may call one tool. A call that ends invalid, denied or failed at once doesn't count, and one that waits for you does | kept                                                                              | `it denies the call one past its task run cap and never runs the tool`, `it counts no call that came back invalid toward the cap`, `it counts no call that came back with an error toward the cap` |
| Tells the model "This run has used its 3 calls to web.fetch."                                                                                  | kept, by the assistant's tools                                                    | The first of those three                                                                                                                                                                           |
| Keeps a caller's words as yours, marked as dictated                                                                                            | kept                                                                              | `it records each slice of speech as a dictated owner message on the call thread`                                                                                                                   |
| Lets an address through the secret scan when you typed it in one of the thread's newest 50 messages, whole and not pasted                      | kept                                                                              | `make-owner-typed-check.test.ts`, all 6                                                                                                                                                            |
| Tells the threads that may use a server's tools when those tools change                                                                        | kept                                                                              | The tool-change notifier's tests                                                                                                                                                                   |
| Shows an unsent message as delivered once the store has it                                                                                     | kept                                                                              | The stored outbox's tests                                                                                                                                                                          |
| Holds every arrival but yours while nixie is paused, and goes on with your turn                                                                | changed: v1 holds your next message too. Here you can still talk to the assistant | None. Write one                                                                                                                                                                                    |
| Takes at most 64 messages in one request, and leaves the rest for the next                                                                     | kept. A step may leave messages unread, and the agent sets the 64                 | `it keeps every record of a batch that holds no brief, up to the batch limit`                                                                                                                      |
| Lists after a restore which tasks were in the middle of something                                                                              | kept                                                                              | `it lists a task with a started step, with its state and that the step had started`, `it lists a done task and a stopped task that own pending actions, with the count of each`                    |

## Contracts

### A runner

```ts
threads.runners.use({ slots: 1, runsWhileHeld: 'user', runStep }); // the conversation
threads.runners.use({ slots: 4, followsStarter: true, runStep }); // scripts

interface RunnerOptions<S extends Scope> {
  // …existing

  // What goes on in a pause of all of nixie. Left out, the threads wait.
  //   true: every wake starts a step, as a call needs
  //   'user': a message from you starts one, and so does whatever finishes the turn it opened: a
  //   retry, a wait for a model or a sandbox host, a step that a crash cut, an interrupt
  runsWhileHeld?: true | 'user';

  // Its threads have no column of their own. The capabilities table is read for the kind of the
  // thread that started them.
  followsStarter?: true;

  runStep: (step: Step<S>) => Promise<StepEnd | void>;
}

// isTurnOpen: the time belongs to a turn that isn't finished. A pause under 'user' holds the others,
// such as an idle wake.
// isTurnFull: the open turn takes no more messages, so unread messages start no step before nextAtMs.
// A message that you send meanwhile still starts one.
type StepEnd = { nextAtMs: number; isTurnOpen?: boolean; isTurnFull?: true };
```

### What a step gains

```ts
interface Step<S extends Scope> {
  // …existing, with network from background-network.md. capability.listOffered replaces list, and
  // thread gains openedAtMs

  // Aborts at the first forget after this place in the log, at once when one has already come. It
  // tells that something went, not what.
  forgotten: (sinceSeq: number) => AbortSignal;

  // True in a pause of all of nixie, under runsWhileHeld: 'user'. The step finishes the turn that is
  // open, and opens one only for a message of yours that is due.
  isForUser: boolean;

  // signal: calls the action off, as an interrupt does. The step goes on, and what the action already
  // committed or sent stands.
  act: (
    key: string,
    operation: string,
    input: unknown,
    options?: { signal?: AbortSignal },
  ) => Promise<ActionResult | OverLimit>;

  // True for an action asked for before a restore, with none recorded under its key, that may reach
  // outside. askedSeq: the place in the log where it was asked for.
  mayHaveActed: (key: string, operation: string, askedSeq: number) => Promise<boolean>;
}
type OverLimit = { kind: 'over-limit'; operation: string; max: number };

// How often one task run may act, by operation. An operation left out has no limit.
type NewRun = { /* …existing */ maxActions?: Readonly<Record<string, number>> };

type StepTx<S extends Scope> = {
  // …existing: take

  // isCutShort: whoever heard it may not have heard it all, such as a reply that you spoke over.
  say: (said: {
    text: string;
    copies?: readonly SubjectRef[];
    isCutShort?: true;
  }) => Promise<string>;

  // Keeps words that the runner heard you say, such as on a call. It wakes nothing.
  hear: (heard: { text: string; copies?: readonly SubjectRef[] }) => Promise<string>;
};

type Sender = /* …existing */ { kind: 'heard'; feature: string };

// A message type may say that nothing joins it in one request, as a task's brief does.
interface MessageType {
  /* …existing */ endsBatch?: true;
}
```

### Reads

```ts
// On threads.messages.use, about the feature's own messages.
await kit.uses.threads.readDelivered(wired, threadID, ['draft-7', 'draft-8']);
// → Map { 'draft-7' => 'present', 'draft-8' => 'forgotten' }, with no entry for a key never delivered

// Each open thread that may use at least one of them, by its column and its open task run.
await kit.uses.threads.readThreadsThatMay(wired, ['garden.dig']); // → ['conversation', '6f1c…']

// On threads.runners.use. Steps at once a thread that waits for its next time, such as when its
// model came back. It answers false while a step of the thread runs, so ask again after that step.
await kit.uses.runner.lookAgain(wired, threadID); // → true

// On the threads service, for the distribution to hand to a feature as a port.
threadsService.readRecord(wired, threadID, query); // any thread; the shape OwnThreads.readRecord has
threadsService.wasTyped(wired, tx.action, 'https://shop.example/reset?key=…'); // → true
threadsService.readZone(wired); // architecture/times.md
type RecordedMessage = { /* …existing */ seq: number; isCutShort?: true }; // seq: its place in the log
type RecordQuery = { /* …existing */ fromSeq?: number; toSeq?: number }; // both ends included
```

```ts
// What a restore cut. Your own client alone holds it. It answers after the resume too.
await act('threads.read-restored', {});
// → { copiedAtMs, threads: [{ threadID, kind, hasOpenRun: true, hasOpenStep: false, openActions: 2 }] }
// → null when this store was never restored
```

## Two cases that prove it

**Your turn during a pause.** You pause nixie, then ask the conversation a question. The step takes
your message, and with it a mail that came since. The provider answers 429, so the step ends with
`{ nextAtMs, isTurnOpen: true }`. A minute later the retry goes, and you get your answer. The next
mail starts nothing until you resume.

**A limit that a script can't pass.** A task run may use `web.fetch` 3 times. It fetches once, then
starts a script that fetches in a loop. The script's thread follows its starter, so its actions
count toward the same 3. Its third action is over the limit, and the program hears so.

## Constraints

Steps:

- A step that took at least one message may leave others unread. A waking message among them starts
  the next step at once. A step that took none and left a waking message fails, because it would
  step again for good. One that finished what an earlier step left doesn't fail, and neither does
  one that ends with `isTurnFull`.
- A step that runs during a pause reads all that is unread, whoever sent it. It takes at most what
  its runner takes in one request.
- A hold on one thread, or on a subject in its cause, stops that thread under every `runsWhileHeld`.
  That is how a feature pauses one coding session.

Limits on a task run:

- An action counts from the moment `act` first takes its key. The same key again never counts.
- An action that ends `invalid`, `unreachable`, `denied`, `refused` or `failed` inside `act` gives
  its place back. So does one whose send ends `failed` there without `mayHaveGone`, one that ends
  `rejected` because you had said no before, and one called off before it began. Every other result
  keeps its place, even when you then say no. An action that failed when a crash cut its step keeps
  its place too, because part of it may have run.
- A limit names only operations the task run has, and is a whole number of 1 or more.
- An action at the limit writes nothing and asks nothing. The task run goes on.

A thread that follows its starter:

- The table is read at each step, for the kind of the thread that started it, with the operations
  that a connected server brought. Taking a row away stops the thread too, and so does a rule.
- The `operations`, `onlyUses` and `maxActions` of the task run that started it are copied once, as
  it starts. A later narrowing of that task run doesn't reach it.
- Its actions count toward that task run, also after the task run has ended.
- A starter that follows another in turn passes on the same kind and the same count.

Reads:

- `readThreadsThatMay` answers from the features as they stood before the commit it runs in. So a
  feature can tell each thread that could use a tool in the commit that takes the tool away.

Words:

- Heard words read as yours to a model, marked as spoken. They count as taken, so `unread` never
  gives them. `readPast` and `threads.read` do, as yours.
- A feature that waits for a quiet conversation counts heard words as yours.
- `wasTyped` never finds heard words, and neither does the read of your zone.
- `wasTyped` looks at your newest 50 messages in the action's last thread, heard ones included. The
  whole text must sit inside one typed part.
- The wake limit is told to a thread ID. The distribution passes the conversation's thread, never a
  feature's name.

After a restore:

- The first start under the restored hold writes one `threads.restored` event: each thread with an
  open task run or an open step, and each whose actions hadn't ended, with their number. A later
  start writes no second one.
- No thread steps before that event is written.
- The copy may lack an action that went out after it was taken, so a repeat under its key may send
  it again. Before a step acts on something asked for before the restore, it calls `mayHaveActed`,
  and on true it never acts under that key. An operation may reach outside when it has a `send` or a
  `prepare`, or sets `startsWork`, as the operation that starts a script does. Any other operation
  changes only the store, so the step runs it once.
- `mayHaveActed` goes by the log's order and never by a time, because the host that restored the
  copy may have a clock that runs behind.

## When something arrives in the middle

|                        | a step                                                                                                                                                       | an action in it                                         | a thread that follows its starter                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- | ------------------------------------------------------ |
| a forget               | `forgotten` aborts. The runner looks whether its own words went before it ends anything, and otherwise goes on. The message reads as forgotten               | Its key holds, and its result reads without words       | Its starter's words go, and its permissions stay       |
| a pause                | One under way finishes its turn and starts no other, unless its runner has `runsWhileHeld: true`. That one goes on. What starts next follows `runsWhileHeld` | The kernel holds its send                               | Waits, unless its runner says otherwise                |
| a crash or restart     | Runs again, and in a pause too under `runsWhileHeld`                                                                                                         | `act` returns what its keys became, and the count holds | Reads the table again                                  |
| a stop of nixie        | Goes on for 30 seconds, then counts as cut by a crash                                                                                                        | May commit in that time                                 | the same                                               |
| a silent service       | The runner's own network rules, in [background network](./background-network.md)                                                                             | The send's own limit                                    | the same                                               |
| the same request twice | Two wakes before it runs are one step                                                                                                                        | One key, one action, one count                          | Its starter's key makes one thread                     |
| an older store         | None is kept yet, so each stored time says whether its turn is open                                                                                          | A task run with no `maxActions` has no limits           | A thread stored without a starter keeps its own column |

## Contracts shared with other pieces

| Contract                                                                  | Owner                                                        | Who relies on it                                                              |
| ------------------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `Step`, `StepEnd`, `Sender`, `hear`, `endsBatch`                          | threads                                                      | the agent, calls, tasks                                                       |
| `runsWhileHeld` on a runner                                               | threads                                                      | the conversation takes `'user'`, and a call takes `true`                      |
| `followsStarter`                                                          | threads                                                      | [scripts](../../architecture/scripts.md)                                      |
| `OverLimit`                                                               | threads                                                      | the agent passes it on, and the assistant's tools word it                     |
| `step.network`                                                            | the kernel, in [background network](./background-network.md) | runners                                                                       |
| `readLastForgetSeq`                                                       | [events and forgetting](./events-and-forgetting.md)          | `forgotten`                                                                   |
| `Host.restoredFrom`, `host.stop({ graceMs })`, `capability.listOffered`   | [kernel actions](../../architecture/actions.md)              | threads                                                                       |
| `onRestored`, `readOpenActionCounts`, a restored hold that names its copy | [kernel actions](../../architecture/actions.md)              | `threads.read-restored`                                                       |
| `threads.read-restored`                                                   | threads                                                      | the page that shows a restore, in [backup and health](./backup-and-health.md) |

## Designer's calls and assumptions

- **A pause leaves only you able to wake the conversation.** With `true`, each mail that arrived
  would start a turn during a pause.
- **The count of a task run's actions lives in threads.** The kernel knows causes, not task runs.
- **A script's permissions are its starter's.** A column of its own would need a row for every
  operation, and a server that connects would reach no script.
- **Heard words have a sender of their own.** An action from a session proves that you wrote a
  message, and a sound in a room proves nothing.

## Accepted risks

- **Typed words older than 50 messages don't count as typed.** The fetch is then refused with a
  reason.
- **A script keeps its limits when you narrow the task run that started it.** You stop the script,
  or add a rule.

## Builder decides

- How the open turn is known to the read that picks the next step.
- Where the count of a task run is kept, and how the copied limits are stored.

## Out of scope

- What a turn is, and what it takes from its messages: [the agent](./agent.md).
- What a script is told at its limit: [scripts](../../architecture/scripts.md).

## Build order

1. Messages left unread, and `forgotten`, once the kernel has `readLastForgetSeq`. The agent needs
   both before the rest.
2. `StepEnd` with `isTurnOpen`, and `runsWhileHeld: 'user'`.
3. `maxActions` and `OverLimit`, then `followsStarter` over it.
4. `hear` and the reads, then `threads.restored`, once the kernel has `Host.restoredFrom`.

First tests, each on a real store: a retry of your turn goes on in a pause while a mail waits; a
step that takes one of two messages is followed by another; a step repeated after a crash counts
nothing twice.

## Done when

Calls and scripts come later, so a stand-in runner takes the place of each here.

- [ ] Both cases above pass as tests on a real store.
- [ ] In a pause, a mail and an idle wake start no step, and your message starts one.
- [ ] A task run at its limit gets `over-limit`, from `act` and from a thread it started with
      `followsStarter`.
- [ ] A call goes on through a pause, with its socket open.
- [ ] A brought operation reaches a runner with `followsStarter`, with no row added for it.
- [ ] `threads.read-restored` lists the same threads before and after the resume.
- [ ] Each v1 test named under Behaviours passes on v2.
