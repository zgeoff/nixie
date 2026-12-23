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
type StepEnd = { nextAtMs: number; isTurnOpen?: boolean };
```

### What a step gains

```ts
interface Step<S extends Scope> {
  // …existing, with network from background-network.md. capability.listOffered replaces list

  // Aborts at the first forget after this place in the log, at once when one has already come. It
  // tells that something went, not what.
  forgotten: (sinceSeq: number) => AbortSignal;
  act: (key: string, operation: string, input: unknown) => Promise<ActionResult | OverLimit>;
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
await kit.uses.threads.findDelivered(wired, threadID, ['draft-7', 'draft-8']);
// → { 'draft-7': 'present', 'draft-8': 'forgotten' }, and no entry for a key never delivered

// Each open thread that may use at least one of them, by its column and its open task run.
await kit.uses.threads.readThreadsThatMay(wired, ['garden.dig']); // → ['conversation', '6f1c…']

// On threads.runners.use, about the feature's own threads. It counts the waits that can still fire.
await kit.uses.runner.countWaits(wired, threadID); // → 1

// On the threads service, for the distribution to hand to a feature as a port.
threadsService.readRecord(wired, threadID, query); // any thread; the shape OwnThreads.readRecord has
threadsService.wasTyped(wired, tx.action, 'https://shop.example/reset?key=…'); // → true
threadsService.readZone(wired); // timers-and-zone.md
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

**A limit that a script can't pass.** A task run may call `web.fetch` 3 times. It fetches once, then
starts a script that fetches in a loop. The script's thread follows its starter, so its calls count
toward the same 3. Its third call is over the limit, and the program hears so.

## Constraints

Steps:

- A step that took at least one waking message may leave others unread. They wake the next step at
  once. A step that took none of them fails, as today, because it would step again for good.
- A step that runs during a pause reads all that is unread, whoever sent it. It takes at most what
  its runner takes in one request.
- A hold on one thread, or on a subject in its cause, stops that thread under every `runsWhileHeld`.
  That is how a feature pauses one coding session.

Limits on a task run:

- An action counts from the moment `act` first takes its key. The same key again never counts.
- An action that ends `invalid`, `unreachable`, `denied`, `refused` or `failed` inside `act` gives
  its place back. So does one that ends `rejected` because you had said no before. Every other
  result keeps its place, even when you then say no.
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
- `wasTyped` looks at your newest 50 messages in the action's last thread. The whole text must sit
  inside one typed part.
- The wake limit is told to a thread ID. The distribution passes the conversation's thread, never a
  feature's name.

After a restore:

- The first start under the restored hold writes one `threads.restored` event: each thread with an
  open task run or an open step, and each whose actions hadn't ended, with their number. A later
  start writes no second one.

## When something arrives in the middle

|                        | a step                                                                                                                                         | an action in it                                         | a thread that follows its starter                      |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------ |
| a forget               | `forgotten` aborts. The runner looks whether its own words went before it ends anything, and otherwise goes on. The message reads as forgotten | Its key holds, and its result reads without words       | Its starter's words go, and its permissions stay       |
| a pause                | One under way ends its step, unless its runner has `runsWhileHeld: true`. That one goes on. What starts next follows `runsWhileHeld`           | The kernel holds its send                               | Waits, unless its runner says otherwise                |
| a crash or restart     | Runs again, and in a pause too under `runsWhileHeld`                                                                                           | `act` returns what its keys became, and the count holds | Reads the table again                                  |
| a stop of nixie        | Goes on for 30 seconds, then counts as cut by a crash                                                                                          | May commit in that time                                 | the same                                               |
| a silent service       | The runner's own network rules, in [background network](./background-network.md)                                                               | The send's own limit                                    | the same                                               |
| the same request twice | Two wakes before it runs are one step                                                                                                          | One key, one action, one count                          | Its starter's key makes one thread                     |
| an older store         | A stored time with no `isTurnOpen` reads as an open turn when the thread has one                                                               | A task run with no `maxActions` has no limits           | A thread stored without a starter keeps its own column |

## Contracts shared with other pieces

| Contract                                                                | Owner                                                        | Who relies on it                                                              |
| ----------------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `Step`, `StepEnd`, `Sender`, `hear`, `endsBatch`                        | threads                                                      | the agent, calls, tasks                                                       |
| `runsWhileHeld` on a runner                                             | threads                                                      | the conversation takes `'user'`, and a call takes `true`                      |
| `followsStarter`                                                        | threads                                                      | [scripts](./scripts.md)                                                       |
| `OverLimit`                                                             | threads                                                      | the agent passes it on, and the assistant's tools word it                     |
| `step.network`                                                          | the kernel, in [background network](./background-network.md) | runners                                                                       |
| `readLastForgetSeq`                                                     | [events and forgetting](./events-and-forgetting.md)          | `forgotten`                                                                   |
| `Host.restoredFrom`, `host.stop({ graceMs })`, `capability.listOffered` | [kernel actions](./kernel-actions.md)                        | threads                                                                       |
| `threads.read-restored`                                                 | threads                                                      | the page that shows a restore, in [backup and health](./backup-and-health.md) |

## What the features asked for

| Asked                                                   | Answer                                                                        |
| ------------------------------------------------------- | ----------------------------------------------------------------------------- |
| A cap on calls in one task run                          | Provided as `maxActions`                                                      |
| Which threads may use an operation                      | Provided as `readThreadsThatMay`                                              |
| Whether a message of mine arrived                       | Provided as `findDelivered`                                                   |
| Any thread's record, for the feature that keeps moments | Provided on the service. The distribution hands it over                       |
| Whether you typed an address                            | Provided as `wasTyped`                                                        |
| A signal when anything is forgotten                     | Provided as `forgotten(sinceSeq)`, so a forget between two reads isn't missed |
| Words heard on a call                                   | Provided as `hear`                                                            |
| A pause of one thread                                   | Built, as a hold on a subject of its cause                                    |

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
- What a script is told at its limit: [scripts](./scripts.md).

## Open questions

None.

## Build order

1. `StepEnd` with `isTurnOpen`, `runsWhileHeld: 'user'`, and messages left unread.
2. `maxActions` and `OverLimit`, then `followsStarter` over it.
3. `hear`, then `forgotten`, once the kernel has `readLastForgetSeq`.
4. The reads, then `threads.restored`, once the kernel has `Host.restoredFrom`.

First tests, each on a real store: a retry of your turn goes on in a pause while a mail waits; a
step that takes one of two messages is followed by another; a step repeated after a crash counts
nothing twice.

## Done when

- [ ] Both cases above pass as tests on a real store.
- [ ] In a pause, a mail and an idle wake start no step, and your message starts one.
- [ ] A task run at its limit gets `over-limit`, from `act` and from a script it started.
- [ ] A call goes on through a pause, with its socket open.
- [ ] A brought operation reaches a script with no row added for scripts.
- [ ] `threads.read-restored` lists the same threads before and after the resume.
- [ ] Each v1 test named under Behaviours passes on v2.
