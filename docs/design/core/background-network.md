# The network of background work

- **Decision records:** [0059](../../decisions/0059-the-rules-are-the-consent.md)
- **Read with:** [outside access](outside-access.md), which owns the pass, contacts and refusals

A worker that polls a mailbox, a call that holds a socket and a token that renews all go outside
with no action behind them. Today the rules never see where. Each now names its places as `reaches`.
The kernel asks the rules about each one and opens a network for those allowed. A look adds nothing
to the log, and a refused place shows in nixie's health.

## Shape

```mermaid
flowchart LR
  work[a round, a step or a service's request] --> reaches
  reaches --> rules
  rules -->|allow| network[a network held to the place]
  rules -->|ask| covered{covered by an action you did or approved?}
  covered -->|yes| network
  covered -->|no| health[refused, shown in health]
  rules -->|deny| health
```

## Behaviours

| What v1 does                                                | v2   | v1 test to carry across, or the reason for a change |
| ----------------------------------------------------------- | ---- | --------------------------------------------------- |
| Polls a mailbox or a phone number with no record of a round | kept | The builder writes one: an idle round adds no event |
| Goes on polling while nixie is paused, and wakes nobody     | kept | None. The worker has `runsWhileHeld`                |
| Waits longer after each failed poll, up to an hour          | kept | `backOffMs` takes a first and a longest wait        |

## Contracts

```ts
kit.worker({
  name: 'poll',
  everyMs: 30_000,
  backOffMs: { first: 60_000, longest: 3_600_000 }, // doubles; a number is still a fixed wait
  runsWhileHeld: true, // it only brings in what came
  reaches: (tx) => readMailbox(tx), // → [{ origin: 'https://api.mail.example', coveredBy: actionID }]
  work: async (context) => {
    const found = await host.readChanges(context, await context.read(readCursor));
    await context.write((tx) => writeArrivals(tx, found));
  }, // an error with retryAfterMs, such as SendRefusedError has, waits at least that long
});
```

```ts
interface Worker<S extends Scope> {
  // …existing fields
  reaches?: (tx: ReadTx<S>) => Promise<readonly Reach[]> | readonly Reach[];
}

interface Reach {
  origin: string;
  within?: string;

  // An action of this feature that you did or approved, and whose contacts held this place, with the
  // same `within`. It stands in for your answer when the rules would ask, never for a deny.
  coveredBy?: ActionID;
}

// What a round returns.
interface NextWake {
  nextAtMs: number | null;

  // Each thing that failed in this round, for a worker that keeps a wait of its own for each
  failures?: readonly unknown[];

  isStillFailing?: boolean; // something that failed in an earlier round still waits
}

interface WorkerContext<S extends Scope> {
  // …existing fields
  network: FeatureNetwork; // for looking. A change outside is an action
  act: (operation, input, options?: { cause?: readonly SubjectRef[]; once?: string }) => Promise<ActionResult>;
}

// The check a policy gets before such work goes out. No action and no question.
type Check = /* …existing kinds */ { kind: 'reach'; work: string }; // work: 'mail.poll'

// A runner declares the same, and its step has the same network (the threads service).
threads.runners.use({ slots: 2, reaches: (tx) => [{ origin: SPEECH }], runStep });
const speech = await step.network.connect(SPEECH_URL, { secret });

// The kernel's event for a place whose ruling is new or has changed. Origin, range and reason sealed.
// `credits` names the items that decided it, by ID and version.
'kernel.reach-ruled': { work: string; ruling: 'allow' | 'ask' | 'deny'; credits?: Credit[] };

interface Status {
  // …existing fields
  refusedPlaces: readonly { work: string; origin: string; reason: string; sinceMs: number }[];
}
```

```ts
// What a service returns from its start. openNetwork takes no work that is missing here, unless it
// names no place. Start refuses work that is the name or an effect of an operation.
interface RunningService {
  // …existing fields
  works?: readonly string[]; // 'calls.step', 'secrets.renew'
}

// The kernel knows by this whether you did or approved the action in `coveredBy`.
interface HostPlan {
  // …existing fields
  you: string; // your actor ID
}

// How a service opens the network for a feature that uses it. Worker rounds go through it too.
interface ServiceContext {
  // …existing fields
  openNetwork: (asked: {
    feature: string;
    work: string; // 'calls.step', 'secrets.renew'
    reaches: readonly Reach[];
    runsWhileHeld?: boolean; // the work goes on while a restored store is held
    signal: AbortSignal;
  }) => Promise<{
    network: FeatureNetwork;
    refused: readonly { origin: string; reason: string }[];
    close: () => void;
  }>;
}
```

## Constraints

- The kernel reads `reaches` before each round or step, and the rules judge each place alone. One
  refused place stops no other. The rules' `ask` is a refusal, unless `coveredBy` stands in for it.
- `coveredBy` counts only for an action that you did or approved. The action belongs to the same
  feature, ended as done, named the same place, and hasn't been forgotten. The kernel knows which it
  was, and looks again before each request. Where a rule alone allowed the action, the rules judge
  the place again each time. A renewal passes the action that signed in, of the feature that holds
  the sign-in.
- A look adds no event, except when a place's ruling is new or has changed. When the rules can't
  rule, the place is refused for 60 seconds and nothing is recorded.
- The event keeps a `copies` link to what a worker's `reaches` read, and to the action in
  `coveredBy`. A forget of either erases the place from the event.
- A refused place shows in `refusedPlaces` until it is allowed, or its work no longer names it. It
  is no failure of the worker.
- A ruling stands for 60 seconds. After that the kernel asks again before a new request. It asks
  before each socket too, and once a minute while the socket is open. A deny closes the socket, and
  so do rules that can't rule.
- The answer that the kernel asked for last holds, whatever the clock says. When the clock was set
  back to before a ruling, the kernel asks again before the next request.
- While a restored store is held, no round of a worker reaches anything. A runner with
  `runsWhileHeld` does, such as the conversation's or a call's, and so does a renewal that one of
  its requests waits for. The service that opens their network passes `runsWhileHeld`, and the
  kernel refuses every place of an opening without it.
- A request of a round that gets no byte for 60 seconds is cut off.
- Only a failure doubles `backOffMs`. The wait after a round that left due work is always `first`,
  and a success sets the wait back.
- A round that returns `failures` counts as failed, with the first as its reason. It has no
  back-off: the next one starts at `nextAtMs`, or at a commit that wakes the worker. With
  `isStillFailing` and no failure, a round leaves the worker's failure as it was.
- When a round throws an error that carries `retryAfterMs`, the next one waits the longer of that
  and the back-off.

### What arrives in the middle

| Arrives                | A worker's round                                                                                         | A runner's step, or its socket                                                                                    |
| ---------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| a forget               | goes on. A `write` that names what was forgotten finds nothing                                           | `step.forgotten(sinceSeq)` tells the runner. It closes its socket only when its own words went                    |
| a stop of the work     | has no cause to stop. Its `act` with a stopped cause is refused                                          | the step ends, and its socket closes                                                                              |
| a pause                | goes on with `runsWhileHeld`, else the next one waits                                                    | goes on with `runsWhileHeld: true`. With `'user'`, only your own message starts a step, or what finishes its turn |
| a restore              | waits until you resume, also with `runsWhileHeld: 'paused'`. With `true` it goes on, and reaches nothing | goes on with `runsWhileHeld`                                                                                      |
| a crash or restart     | The next round reads `reaches` afresh                                                                    | The next step connects again                                                                                      |
| a silent service       | cut off after 60 seconds, then backs off                                                                 | the runner's own limit                                                                                            |
| the same request twice | Two rounds of one worker never overlap                                                                   | one step holds the thread                                                                                         |
| an older store         | the first ruling is recorded                                                                             | the same                                                                                                          |
| a rule that now denies | stops the next request within 60 seconds                                                                 | closes the socket within 60 seconds                                                                               |
| a disconnected account | `reaches` no longer names it. The write checks that the account still stands                             | the step ends                                                                                                     |

## Contracts shared with other pieces

| Contract                                         | Owner                              | Who uses it                                                     |
| ------------------------------------------------ | ---------------------------------- | --------------------------------------------------------------- |
| `reaches`, `openNetwork`, `'kernel.reach-ruled'` | the kernel                         | workers, and every service that goes outside                    |
| `Status.refusedPlaces`                           | the kernel                         | the health page, and the page "What keeps failing"              |
| The `reach` check                                | [rules](rules.md)                  | every policy must answer it                                     |
| `step.network`, `step.forgotten`                 | [threads](threads-and-triggers.md) | runners. The agent opens its own network for each model request |

## Designer's calls and assumptions

- **A poll is judged and not recorded.** An outside read is a send when somebody asked for it. A
  poll every 20 seconds would add 4,320 actions a day that nobody asked for.
- **A poll goes on during a pause.** Arrivals wake nobody until you resume.
- **An ask is a refusal here.** Nobody would see the card. Turned down: raising a question from a
  round, which would ask again every 30 seconds.

## Accepted risks

- **The record of a ruling keeps a runner's place, sealed, after a forget of what the runner read it
  from.** You would not notice. Only a worker's `reaches` is linked to what it read. A runner names
  a fixed service, such as speech. One that reads its place from a record passes `coveredBy`, and a
  forget of that action erases the place.
- **A deny takes up to a minute to close an open socket.** Hanging up or stopping the work is at
  once.
- **A ruling can stand for up to two minutes when the clock is set back by less than a minute.**
  Only a new request can use it. An open socket still closes within 60 seconds of a deny.

## Builder decides

- How the kernel remembers a worker's last ruling between starts, and internal names.

## Out of scope

- What a feature does with what it reads, and when a worker's next round is due.

## Build order

1. `openNetwork`, the `reach` check, and `coveredBy`.
2. Workers: `reaches`, `backOffMs`, `act` with a cause, and `refusedPlaces`.
3. The step's network, with a socket.

## Done when

- An idle round adds no event, and a new ruling adds one.
- A round whose place the rules ask about is refused without `coveredBy`, and goes out with it.
- `coveredBy` with another `within`, another feature's action, a forgotten one or one that a rule
  allowed covers nothing.
- In a held restored store, a call's runner reaches its speech service.
- A host that names an hour is asked again after an hour, with a back-off of a minute.
- A deny stops a poll and closes an open socket within 60 seconds on the manual clock, also when the
  clock was set back an hour just before it.
- A place that is allowed again, or no longer named, leaves `refusedPlaces`.
- In a held restored store no round goes out, and a renewal that a turn waits for does.
- Three failed rounds wait longer each time, and one good round sets the wait back.
- A forget of something else leaves a call's socket open.
