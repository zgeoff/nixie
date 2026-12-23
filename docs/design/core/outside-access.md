# Outside access

- **Decision records:** [0059](../../decisions/0059-the-rules-are-the-consent.md),
  [0067](../../decisions/0067-the-kernel-owns-sends.md),
  [0076](../../decisions/0076-settings-and-secrets-are-two-stores.md)
- **Read with:** [sends](sends.md), which owns how an attempt starts, repeats and ends

nixie promises that your rules decide what it does. Today a feature that is handed the network can
contact a place the rules never saw, and nixie records that it went nowhere. This design gives a
feature no network of its own. The kernel hands one to a piece of work, for as long as it runs, and
only for the places the rules allowed that work. The network adapter refuses every other request
before it connects.

It guards against a feature's mistake. Code that sets out to get round it runs in the same process
and could, so lint keeps raw network calls out of features, and you choose which features you run.

## Shape

```mermaid
flowchart LR
  impact[an action's contacts] --> rules
  reaches[a worker's or runner's reaches] --> rules
  rules -->|allowed places| pass[a pass from the kernel]
  pass --> network[context.network]
  network -->|"places its secret"| adapter[network adapter]
  adapter -->|"place on the pass, address checked"| site
  adapter -->|anything else| refused
  site -->|redirect| check[checkDestination]
  check --> rules
```

## Behaviours

| What v1 does                                                              | v2          | v1 test to carry across, or the reason for a change                                                                                                                                        |
| ------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sends every request through one checked way out                           | kept        | `it sends nothing when the send check refuses`                                                                                                                                             |
| Refuses a private or local address, whatever name led to it               | kept, built | `it refuses a host with one non-public address among public ones`                                                                                                                          |
| Connects to the address it checked                                        | kept, built | `it forwards a plain request to the address it checked and scans its whole URL`                                                                                                            |
| Reaches a home machine you named, only inside the range you gave          | kept        | `it reaches the paired host on an address inside its range`, `it refuses the paired host when it resolves outside the range`, `it refuses another host that resolves to a private address` |
| Fails an action whose provider reports other destinations than it checked | changed     | `it fails an action whose provider reports another destination set`. The network refuses the place, so nothing depends on the report                                                       |
| Fails an action that a rule now denies                                    | kept, built | `it fails an action that a rule now denies, and names the rule in the outcome`                                                                                                             |
| Refuses a redirect to a site that a rule denies                           | kept        | `it refuses a hop to a site that a deny rule covers, and names the rule`                                                                                                                   |
| Asks nobody before it reads a public page                                 | kept        | The standard starter rules change, because today's cover only reads inside nixie                                                                                                           |
| Polls a mailbox or a phone number with no record of a round               | kept        | The builder writes one: an idle round adds no event                                                                                                                                        |
| Goes on polling while nixie is paused, and wakes nobody                   | kept        | None. The worker has `runsWhileHeld`                                                                                                                                                       |
| Waits longer after each failed poll, up to an hour                        | kept        | `backOffMs` takes a first and a longest wait                                                                                                                                               |
| Reaches a model at home over plain http                                   | kept        | `within`, below                                                                                                                                                                            |
| Gives a page's sandbox a network that nixie checks                        | kept        | `it refuses a request whose URL the scan refuses and sends nothing upstream`                                                                                                               |

## Contracts

### Naming the places

```ts
impact: (input, tx) => ({
  changesData: true,
  undoable: false,
  widensAccess: false,
  destinations: input.to.map((id) => ({ kind: 'address', id })), // whom it reaches, as the card says
  contacts: ['https://api.mail.example'], // where the request goes
}),
```

```ts
// The kernel module.
interface Impact {
  // …existing fields

  // Left out, https at each destination of kind 'host'. 'any' is a sandbox that may open any site. It
  // gives context.network nothing.
  contacts?: readonly Contact[] | 'any';
}

// An origin: a scheme, a host and a port. A path or a wildcard fails the action. wss is written as
// its https origin, and ws as its http one.
type Contact = string | { origin: string; within: string }; // within: '192.168.1.0/24'

// The destination of a site is always { kind: 'host', id: 'shop.example' }, with no scheme or port.
```

### The network of an attempt

```ts
const reply = await context.network.fetch('https://api.mail.example/send', {
  method: 'POST',
  body,
  secret: kit.uses.account.seal(ref),
});
// reply.status → 302, because nothing follows a redirect

const found = reply.headers.get('location');
const ruling = await context.checkDestination(found); // → { kind: 'allow', reason }
if (ruling.kind !== 'allow') throw new SendRefusedError(`it moved to ${found}: ${ruling.reason}`);

await context.network.fetch(found, { secret }); // refused before the allow, and refused after a deny
```

```ts
// The kernel module.
interface FeatureNetwork {
  fetch: (url: string, init?: RequestInit & { secret?: SealedSecret }) => Promise<Response>;
  connect: (
    url: string,
    init?: { headers?: Headers; signal?: AbortSignal; secret?: SealedSecret },
  ) => Promise<NetworkSocket>;
}

interface AttemptContext<S extends Scope> {
  // …existing fields
  network: FeatureNetwork; // a probe has it too, without checkDestination
  checkDestination: (found: string | Destination) => Promise<DestinationRuling>; // a URL, now
}

// Thrown by the network when it refuses a place. The message names the place and the reason.
class PlaceRefusedError extends Error {
  readonly place: string;
}
```

### Work with no action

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
  },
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

  // An action of this feature that you or a rule let through, and whose contacts held this origin.
  // It stands in for your answer when the rules would ask. It never outweighs a deny.
  coveredBy?: ActionID;
}

interface WorkerContext<S extends Scope> {
  // …existing fields
  network: FeatureNetwork; // for looking. A change outside is an action
  act: (operation, input, options?: { cause?: readonly SubjectRef[] }) => Promise<ActionResult>;
}

// The check a policy gets before such work goes out. No action, no question, and never an ask to you.
type Check = /* …existing kinds */ { kind: 'reach'; work: string }; // work: 'mail.poll'

// A runner declares the same, and its step has the same network (the threads service).
threads.runners.use({ slots: 2, reaches: (tx) => [{ origin: SPEECH }], runStep });
const speech = await step.network.connect(SPEECH_URL, { secret });
```

### The pass, between the kernel and the adapter

```ts
// The distribution's plan.
interface HostPlan {
  // …existing fields
  network?: PassNetwork; // left out, no work reaches anything
}

// Made in the distribution: withSecrets(openNetwork(options), vault.unsealing). The adapter exports
// no other way out, so what openNetwork returns can't be called without a pass.
interface PassNetwork {
  fetch: (pass: NetworkPass, url: string, init?) => Promise<Response>;
  connect: (pass: NetworkPass, url: string, init?) => Promise<NetworkSocket>;
}

// The kernel module exports the check and no way to make a pass.
checkNetworkPass(pass, url); // → { within, signal }, or throws PlaceRefusedError

// How a service opens the network for a feature that uses it. Worker rounds go through it too.
interface ServiceContext {
  // …existing fields
  openNetwork: (asked: {
    feature: string;
    work: string; // 'calls.step', 'secrets.renew'
    reaches: readonly Reach[];
    signal: AbortSignal;
  }) => Promise<{
    network: FeatureNetwork;
    refused: readonly { origin: string; reason: string }[];
    close: () => void;
  }>;
}
```

### Sandboxes that go outside

```ts
// A page is fetched in a sandbox with no network. Its requests come back to the host, and leave
// through the network of the attempt that opened it.
const fetchers = sandboxes.disposable({
  name: 'page',
  network: 'none',
  answer: (_key, request, opened) => fetchForGuest(request, opened.network),
  // …
});

await using fetcher = await kit.uses.fetchers.open({ attempt: context });
```

```ts
// A command in the browser's terminal can go anywhere, so its action says contacts: 'any'.
const desktop = sandboxes.persistent({ name: 'desktop', network: 'public' /* … */ });
await using open = await kit.uses.desktop.open('desktop', { attempt: context }); // required for 'public'
```

### Requests that carry a secret

The secrets design owns how a secret is stored, bound and renewed. A request relies on this much:

- The secrets layer checks the pass, then that the secret is bound to that place, and only then
  reads the value. The adapter checks the pass again before it connects.
- The value never enters the pass, an event or an error.
- What comes back has the value cut out. A reply streams as it arrives, also when it names no
  content type.
- A `PlaceRefusedError` keeps its type on the way out through the secrets layer.
- A secret goes over plain http only to an origin whose binding names a private range.
- A renewal goes to the token site under `secrets.renew`, opened by the secrets service. A feature
  never names that site.

## Four features against the contract

**Mail** names your correspondent as the destination and the provider as the contact. Its poll cites
the action that connected the mailbox. Both are shown above.

**A tool server** is contacted by its tools, and by the worker that lists them and reads its events.
Connecting sends nothing itself. It names the place its feature will look at from then on:

```ts
'mcp.connect': { impact: (input) => ({ ...WIDENS, destinations: [], contacts: [toOrigin(input)] }) }
// a worker of the same feature:
reaches: (tx) => readServers(tx), // → [{ origin, within, coveredBy: server.connectedBy }, …]
```

**A call** holds one socket for its whole length. Each step opens it, and ending the step closes it.

```ts
await using speech = await step.network.connect(SPEECH_URL, { secret: speechKey.seal(ref) });
for await (const heard of speech.messages) hear(step, heard);
```

**A payment** contacts nothing itself. The desktop's browser, already open, sends the form.

```ts
impact: async (input, tx) => ({
  ...PAYS,
  destinations: [{ kind: 'host', id: view.host }], // what the card and the rules name
  contacts: [], // this attempt has no request of its own
  uses: [card, view.desktop],
});
```

## Constraints

### The pass

- Only the kernel makes a pass that works. A copy of one, or an object that looks like one, is
  refused.
- `prepare`, `check`, `impact`, `describe`, `apply` and `record` get no network.
- The adapter checks the pass first, then the address it resolves, then connects to that address.
- When the work ends, its pass ends. Every request, reply body and socket still open is cut off, and
  a network that a feature kept refuses.
- Two pieces of work never share a pass.
- Secret renewals, model requests and notices leave through a pass too. The vault takes no network
  of its own, and asks `openNetwork` for one.
- The deployment's denied ranges win over every pass.

### Judging places

- The kernel works out the contacts and parses them before the rules see them. A bad one fails the
  action.
- When an action names contacts and no destinations, those hosts are its destinations. So a rule
  about actions that go nowhere never covers it.
- An allow rule covers an action when it covers every destination and, when the rule lists hosts,
  every contact too.
- A deny or an ask rule covers an action when it matches any destination or any contact.
- A rule that lists hosts never allows `contacts: 'any'`. A deny on one host doesn't stop it, and
  applies to each page the browser is asked to open.
- The card names each contact that isn't one of the destinations. For `'any'` it says that the
  action can reach any site.
- An offer to "always allow" pins the contacts beside the destinations, so the next same call is
  covered.
- An operation with contacts and no send names places that its feature looks at from then on. An
  operation that names a destination itself still needs a send.

### Holding to what was approved

- An attempt reaches the contacts of the check that started it.
- An approval covers the places its card named. When a later check finds another, the kernel asks
  again and sends nothing, even when the rules now allow it.
- An edit on the card approves the places of the edited action.
- The allowed places are kept, sealed, with each ruling. A probe reaches those and no others, after
  a restart too.
- After a forget of the action, no new place is allowed, and a probe that starts later reaches
  nothing.

### Redirects and places found on the way

- The network never follows a redirect, whatever the request says.
- `checkDestination` takes the URL found, asks the rules, records the ruling, and adds the place on
  an allow.
- An approval never covers a place that was found.
- A feature that stores or repeats a found URL scans it for secrets first.

### Workers and runners

- The kernel reads `reaches` before each round or step, and the rules judge each place alone. One
  refused place stops no other.
- A look adds no event. The kernel records a place's ruling when it first gets one, and when it
  changes.
- A refused place shows in nixie's health with the reason. It is no failure of the worker.
- The rules' `ask` is a refusal here, unless `coveredBy` stands in for it.
- `coveredBy` counts only when the action belongs to the same feature, ended as done, named the
  origin, and hasn't been forgotten.
- A ruling stands for 60 seconds. After that the kernel asks again before a new request, and once a
  minute while a socket is open. A deny closes the socket.
- While a restored store is held, no worker reaches anything. The conversation still answers you, so
  its runner does.
- A request of a round that gets no answer in 60 seconds is cut off.
- `act` with a cause is refused once that cause is stopped, as for any actor.

### Private addresses and plain http

- `within` allows an address in that private range and no other, for that origin alone.
- `within` never allows a loopback or link-local address, or one in the denied ranges.
- A place on the machine itself is reached only when the operator lists its origin in the
  deployment's settings.
- Plain http to a public address needs an origin that says `http://`, and carries no secret.

### Sandboxes

- A kind with the network `'none'` that answers its guest gets the network of the attempt that
  opened it, and `null` for any other opener.
- A kind with the network `'public'` opens only with an attempt whose action names a site or says
  `'any'`, or from a live connection that passes its own ruled action.
- A runner's step opens a kind the same way, with `{ step }` in place of `{ attempt }`.
- A persistent sandbox lives on after that attempt, with its pages. The sandbox's own guard then
  holds: denied ranges, and a scan of each request that drops what it can't check.
- Closing, forgetting or idling out the sandbox ends its network.

### What arrives in the middle

| Arrives                | An attempt                                                           | A worker's round                                                             | A runner's step, or its socket                           | An open public sandbox                                     |
| ---------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------- |
| a forget               | goes on to its end, and gets no new place                            | A `write` that names what was forgotten finds nothing. The round goes on     | `step.forgotten` fires, and the runner closes its socket | goes on, unless the forget names the sandbox's own subject |
| a pause                | goes on to its end                                                   | goes on with `runsWhileHeld`, else the next one waits                        | as the runner declares                                   | stays open, and no new act starts                          |
| a stop of the work     | goes on to its end, and is recorded                                  | A worker has no cause to stop. Its `act` with a stopped cause is refused     | the step ends, and its socket closes                     | stays open, and no act of that work starts                 |
| a restore              | counts as one that may have gone, so the probe runs after you resume | waits until you resume                                                       | the conversation's goes on                               | gone. The next act starts one                              |
| a year's expiry        | The places kept with a ruling stay, because only results expire      | nothing to expire                                                            | nothing to expire                                        | nothing to expire                                          |
| a crash or restart     | The pass is gone. The probe gets the kept places                     | The next round reads `reaches` afresh                                        | The next step connects again                             | found again by its key, or removed                         |
| a silent service       | cut off at `timeLimitMs`                                             | cut off after 60 seconds without an answer, then backs off                   | the runner's own limit                                   | its own limits                                             |
| the same request twice | one send                                                             | Two rounds of one worker never overlap                                       | one step holds the thread                                | one sandbox for one key                                    |
| an older store         | A ruling with no kept places makes the probe's impact the source     | no reach was judged yet, so the first is recorded                            | the same                                                 | the same                                                   |
| a rule that now denies | stops the next attempt                                               | stops the next request within 60 seconds                                     | closes the socket within 60 seconds                      | stops the next act                                         |
| a disconnected account | the attempt's secret is gone, so it is refused                       | `reaches` no longer names it. The write checks that the account still stands | the step ends                                            | not affected                                               |

## Contracts shared with other pieces

| Contract                                                     | Owner                                                     | Who uses it                                                                                                  |
| ------------------------------------------------------------ | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `Impact.contacts`, `FeatureNetwork`, the pass, `openNetwork` | the kernel                                                | every feature and service that goes outside                                                                  |
| Matching contacts, `'any'` and the `reach` check             | rules                                                     | must answer every check kind. The standard starter rule for reads drops its limit to actions that go nowhere |
| `step.network`, `step.forgotten`                             | threads                                                   | runners, and the agent's model requests                                                                      |
| `SealedSecret`                                               | its type moves to the kernel; secrets makes and opens one | the network, pages                                                                                           |
| `answer` with `opened`, `open` with `attempt`                | sandboxes                                                 | web, computer, the model's guest                                                                             |
| Naming the contacts on a card, and "can reach any site"      | the kernel draws the lines; clients show them             | every card                                                                                                   |
| A refused place in nixie's health                            | the kernel                                                | the health page                                                                                              |
| Local origins and denied ranges                              | the distribution's settings                               | the network adapter                                                                                          |

## What other pieces asked for

| Need                                              | Answer                                                                                            |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| The provider's site apart from the person reached | Provided as `contacts`, a list of origins in place of destinations                                |
| `context.network` on an attempt and a probe       | Provided as asked. `context.fetch` is `context.network.fetch`                                     |
| The private range of a named server               | Provided as `within` on the contact, in place of `network.allowing`                               |
| A poll that the rules know and the log doesn't    | Provided as `Worker.reaches`. It replaces `context.reach` and a worker's `checkDestination`       |
| `WorkerContext.act` with a cause                  | Provided as asked                                                                                 |
| A socket for a runner                             | Provided as `step.network.connect`, in place of `step.connect`                                    |
| A public sandbox only under an attempt            | Provided as asked, and a page fetch needs no public sandbox                                       |
| A model at home over http                         | Provided with `within`, under `models.step`                                                       |
| A growing back-off                                | Provided on `backOffMs`                                                                           |
| A feature that opens the network where it likes   | Refused. Name the place in `contacts` or `reaches`                                                |
| A pattern such as `*.shop.example` in `contacts`  | Refused. A card can't name what it covers. Use `checkDestination` for a host you learn on the way |

## Designer's calls and assumptions

- **nixie itself blocks an unnamed place.** Turned down: a review rule for authors. Nobody would see
  a mistake, and the record would say that nothing left.
- **The adapter checks a pass.** Turned down: handing features an already limited `fetch` and
  trusting that no other network is wired. One wrong line in a distribution would undo it.
- **A poll is judged and not recorded.** An outside read is a send when somebody asked for it. A
  poll every 20 seconds would add 4,320 actions a day that nobody asked for.
- **Contacts are apart from destinations.** You approve a person, and shouldn't have to know their
  provider's address. The card still names it.
- **An approval covers only the places on its card.** The rules ignore everything but a deny once
  you have answered, so the kernel makes this check.
- **A poll goes on during a pause.** Arrivals wake nobody until you resume.
- **Reads outside need no question.** That is the standard starter rule. A distribution that wants
  to be asked keeps the limit.
- **Assumes the parts no trial build ran hold too.** One proved the pass, `contacts`, `reaches`, the
  second question about a new place, redirects, and a probe after a crash. The builder first writes
  tests of a sealed secret under a pass, `coveredBy`, a `reach` check under the standard rules, a
  socket, a runner's step, a sandbox, and a vault renewal through `openNetwork`. A part that fails
  comes back to this design before anything builds on it.

## Accepted risks

- **A feature written to deceive can still get out**, because it runs inside nixie. You see it only
  in the feature's code. Lint and review stop the mistake.
- **A page in the browser can contact a site that a rule denies**, as part of a page you allowed.
  The desktop's record shows the pages opened, and the guard keeps your secrets in.
- **A deny takes up to a minute to close an open socket.** Hanging up or stopping the work is at
  once.

## Builder decides

- How a pass is told from a copy.
- How the kernel remembers a worker's last ruling between starts.
- The names of internal functions, files and tests, and the wording of each refusal.

## Out of scope

- How a secret is stored, bound, renewed and typed into a page.
- What each rule says, and how a card looks.
- What a page's sandbox scans for.
