# Outside access

- **Decision records:** [0059](../../decisions/0059-the-rules-are-the-consent.md),
  [0067](../../decisions/0067-the-kernel-owns-sends.md),
  [0076](../../decisions/0076-settings-and-secrets-are-two-stores.md)
- **Read with:** [sends](sends.md), which owns how an attempt starts, repeats and ends, and
  [a sandbox's network](../../architecture/sandbox-network.md)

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
  reaches[background work's reaches] --> rules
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
| Sends every request through one checked way out                           | changed     | `it sends nothing when the send check refuses`. Model requests join it                                                                                                                     |
| Refuses a private or local address, whatever name led to it               | kept, built | `it refuses a host with one non-public address among public ones`                                                                                                                          |
| Connects to the address it checked                                        | kept, built | `it forwards a plain request to the address it checked and scans its whole URL`                                                                                                            |
| Reaches a home machine you named, only inside the range you gave          | kept        | `it reaches the paired host on an address inside its range`, `it refuses the paired host when it resolves outside the range`, `it refuses another host that resolves to a private address` |
| Fails an action whose provider reports other destinations than it checked | kept        | `it fails an action whose provider reports another destination set`. The attempt compares with `context.destinations`, because the network sees only the provider's site                   |
| Fails an action that a rule now denies                                    | kept, built | `it fails an action that a rule now denies, and names the rule in the outcome`                                                                                                             |
| Refuses a redirect to a site that a rule denies                           | kept        | `it refuses a hop to a site that a deny rule covers, and names the rule`                                                                                                                   |
| Refuses a reply past 32 MiB, counted after decompression                  | kept        | `it refuses a response larger than 32 MiB`, `it refuses a compressed response that expands past 32 MiB`                                                                                    |
| Asks nobody before it reads a public page                                 | kept        | The standard starter rules change, because today's cover only reads inside nixie                                                                                                           |
| Reaches a model at home over plain http                                   | kept        | `within`, or a local origin, below                                                                                                                                                         |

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

  // Left out, https at each destination of kind 'host'. 'any' is a sandbox that may contact any site.
  // It gives context.network nothing.
  contacts?: readonly Contact[] | 'any';
}

// An origin: a scheme, a host and a port. A path or a wildcard fails the action. wss is written as
// its https origin, and ws as its http one.
type Contact = string | { origin: string; within: string }; // within: '192.168.1.0/24'

// The destination of a site is always { kind: 'host', id: 'shop.example' }, with no scheme or port.
// A payment frame is { kind: 'payment-frame', id: 'https://pay.example' }.
```

### The network of an attempt

```ts
const secret = kit.uses.account.seal(ref);
const reply = await context.network.fetch('https://api.mail.example/messages', { secret });
// reply.status → 302, because nothing follows a redirect

const found = reply.headers.get('location');
const ruling = await context.checkDestination(found); // → { kind: 'allow', reason }

// A read changed nothing, so nothing was sent. After a change, add { mayHaveChanged: true }.
if (ruling.kind !== 'allow') throw new SendRefusedError(`the mailbox moved: ${ruling.reason}`);

await context.network.fetch(found, { secret }); // refused before the allow, and refused after a deny
```

```ts
// The kernel module.
interface FeatureNetwork {
  fetch: (
    url: string,
    init?: RequestInit & { secret?: SealedSecret; maxBytes?: number },
  ) => Promise<Response>;
  connect: (
    url: string,
    init?: { headers?: Headers; signal?: AbortSignal; secret?: SealedSecret },
  ) => Promise<NetworkSocket>;
}

// The network adapter's, and also AsyncDisposable. It carries bytes as well as text.
interface NetworkSocket extends AsyncDisposable {
  send: (data: string | Uint8Array) => void;
  messages: AsyncIterable<string | Uint8Array>;
  close: () => void;
}

interface AttemptContext<S extends Scope> {
  // …existing fields
  destinations: readonly Destination[]; // whom the rules let this attempt reach, to compare with
  network: FeatureNetwork; // a probe has it too, without checkDestination
  checkDestination: (found: string | Destination) => Promise<DestinationRuling>; // a URL, now
}

// Thrown by the network when no connection opened. The message names the place and the reason.
class PlaceRefusedError extends SendRefusedError {
  readonly place: string;
}

// For a service that an attempt hands its context to, such as secrets and sandboxes. Throws for an
// object the kernel didn't make, and once the attempt has ended.
checkAttempt(context); // → { actionID, destinations, contacts, signal }
```

### The pass, between the kernel and the adapter

```ts
// The distribution's plan.
interface HostPlan {
  // …existing fields
  network?: PassNetwork; // left out, no work reaches anything
}

// Made in the distribution: withSecrets(openNetwork({ localOrigins, deniedRanges, … }),
// secretsService.unsealing). Nothing it returns can be called without a pass.
interface PassNetwork {
  fetch: (pass: NetworkPass, url: string, init?) => Promise<Response>;
  connect: (pass: NetworkPass, url: string, init?) => Promise<NetworkSocket>;
}

// The kernel module exports the check and no way to make a pass.
// takeBack says that no connection opened. Until then the request counts as one that left.
// within lists each range the address may be in, with null for a public one.
// noteHeard says that a request is leaving, that its reply began or that more bytes of it came.
checkNetworkPass(pass, url); // → { within, signal, noteHeard, takeBack }, or PlaceRefusedError
```

### Work with no action

A worker's round, a runner's step and a service's own request name their places as `reaches`.
[The network of background work](background-network.md) has the contract. Its network, its pass and
its refusals are the ones here.

### Sandboxes that go outside

[A sandbox's network](../../architecture/sandbox-network.md) says how a page's requests come back to
the host and leave through the attempt's network, and who builds the proxy that a public sandbox
leaves through.

### Requests that carry a secret

The secrets design owns how a secret is stored, bound and renewed. A request relies on this much:

- The secrets layer checks the pass, then that the secret is bound to that place, and only then
  reads the value. The adapter checks the pass again before it connects.
- The value never enters the pass, an event or an error.
- What comes back has the value scrubbed, in the forms that [secrets](secrets.md) lists. A reply
  streams as it arrives, also when it names no content type.
- A `PlaceRefusedError` keeps its type on the way out through the secrets layer.
- A secret goes over plain http only to a local origin, or to an origin whose `within` is a single
  address, such as `192.168.1.20/32`. In a wider range, home DNS could name another machine. The
  secrets layer keeps no range of its own, and reads the pass's.
- The secrets service opens the network for `secrets.sign-in`, `secrets.renew` and `secrets.revoke`,
  in the name of the feature that holds the secret. A feature never names the token site.

## Four features against the contract

**Mail** names your correspondent as the destination and the provider as the contact. Its poll, in
[the network of background work](background-network.md), cites the action that connected the
mailbox.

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
- The adapter checks the pass first, then the address it resolves, then connects to that address. It
  sets `Host` itself, and refuses one from a caller.
- When the work ends, its pass ends. Every request, reply body and socket still open is cut off, and
  a network that a feature kept refuses.
- Two pieces of work never share a pass.
- Secret renewals, model requests and notices leave through a pass too. The secrets service takes no
  network of its own, and asks `openNetwork` for one.
- The adapter sets no time limit of its own on a reply. `timeLimitMs` and the agent's
  `silentAfterMs` end a silent one.
- The adapter connects to the address it checked, and takes no proxy from its environment. When a
  host adds a credential through a proxy, give nixie a local origin that passes the requests on.
- `fetch` gives up on a reply past `maxBytes`, 32 MiB when left out, counted after decompression. It
  sends nothing when `maxBytes` is no whole number, because no reply reaches `Infinity`. Every
  request keeps the limit, with a secret or without. A socket ends at 16 MiB in one message or
  unread in all, at 10,000 unread messages, or at a handshake past 30 seconds.

### What counts as sent

- A request has left unless the adapter proves that no connection opened. A lost reply and a request
  still open at the end have both left.
- A name that doesn't resolve, or a connection that fails before it opens, is a refusal that can
  clear, so the send tries again on its schedule. Today it ends the send at once.
- A place that isn't on the pass, a private address and a denied range are refusals that can't
  clear.
- After an earlier request of the attempt left, a refusal by the network or by secrets, such as a
  renewal that failed, makes the attempt unknown. A `SendRefusedError` that the feature throws
  itself is believed. It throws one without `mayHaveChanged` only when the reply proves that nothing
  was done. A change that was redirected may have been done.

### Judging places

- The kernel works out the contacts and parses them before the rules see them. A bad one fails the
  action. One that goes bad by a later attempt is a refusal that can't clear.
- When a destination names a site, the action writes it in one form: lower case and ASCII, with no
  user name, path, escape or dot at the end, and an IP address in its short form. A `host` has no
  port, and a `payment-frame` or an `origin` leaves out the usual one and starts with `https` or
  `http`, also for a socket. The kernel fails an action that writes a `host`, a `payment-frame` or a
  URL of the kind `origin` in any other form, and never rewrites the destination. So the rules, the
  card, the record and the attempt all use the same text.
- When an action names contacts and no destinations, those hosts are its destinations. So a rule
  about actions that go nowhere never covers it, nor one that says `'any'`.
- A send needs a destination, or `contacts` written out, `[]` and `'any'` included. An operation
  that writes a destination itself needs a send. One with contacts alone doesn't: it names places
  that its feature looks at from then on.
- [Rules](rules.md) owns how a rule matches a place. A rule that lists hosts never allows `'any'`,
  and an ask or a deny on one host doesn't catch it. In an allow, a bare host covers plain https on
  the usual port with no range. Any other place needs its origin and range in the rule.
- The card names each contact that isn't one of the destinations the action wrote, with its origin
  and range. A contact counts as one of them only when it is plain https on the usual port, with no
  range. When an action writes contacts alone, the card names them all. For `'any'` the card says
  that the action can contact any site.
- The kernel keeps the card's words when the action names any contact, as for a destination. The
  contacts are part of the card's version, so a change makes an open card stale, even a change from
  one site that the card names to another.
- A ruling and a card that copy a contact keep a link to what the action read it from. A forget of
  that source erases the copies too.

### Holding to what was approved

- An attempt reaches the contacts of the check that started it.
- An approval covers the places its card named. The same origin with another `within` is another
  place. When a later check finds a new one, the kernel asks again and sends nothing, even when the
  rules now allow it. A deny still wins, also one that was there before you approved.
- Only contacts are compared. A feature checks in its attempt whether whom it reaches has changed.
- An edit on the card approves the places of the edited action.
- The allowed places are kept, sealed, with each ruling. A probe reaches only those, after a restart
  too, and the rules judge each again first: a deny wins, and an ask doesn't stop it. A list that
  can't be read adds no place.

### Redirects and places found on the way

- The network never follows a redirect, whatever the request says.
- `checkDestination` judges the place found, in place of the destinations and the contacts. It
  records the ruling, and adds the place on an allow. A `Destination` that isn't a host adds none.
- An approval never covers a place that was found, and after a forget none is added.
- A feature that stores or repeats a found URL scans it for secrets first.

### Private addresses and plain http

- `within` allows an address in that private range and no other, for that origin alone. It never
  allows a loopback or link-local address, or one in the denied ranges.
- An origin in `NIXIE_LOCAL_ORIGINS` may resolve to loopback or to one of the machine's own
  addresses, with no `within` and over plain http. Over plain http it reaches no other machine. The
  rules still judge it, and `NIXIE_EGRESS_DENY` still wins. So `openNetwork` takes the two settings
  apart.
- Plain http to a public address needs an origin that says `http://`, and carries no secret.

### What arrives in the middle

[Sends](sends.md#what-arrives-in-the-middle) says what each does to a send. This table says what
happens to its network.

| Arrives                         | An attempt that is out               | A probe                                                         |
| ------------------------------- | ------------------------------------ | --------------------------------------------------------------- |
| a forget of the action          | goes on, and gets no new place       | none starts. One that is out is cut off                         |
| a stop of the work              | goes on, and gets no new place       | goes on                                                         |
| a pause                         | goes on                              | the next one waits                                              |
| a restore, a crash or a restart | its pass is gone                     | gets the kept places. After a restore it waits until you resume |
| a stop of nixie                 | goes on for 30 seconds, then is cut  | the same                                                        |
| a silent service                | cut off at `timeLimitMs`             | cut off at its limit                                            |
| the same request twice          | one send                             | one probe                                                       |
| a rule that now denies          | stops the next attempt               | stops that place                                                |
| a disconnected account          | the secret is gone, so it is refused | the same                                                        |

## Contracts shared with other pieces

| Contract                                                                           | Owner                                                     | Who uses it                                                                                 |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `Impact.contacts`, `FeatureNetwork`, the pass, `PlaceRefusedError`, `checkAttempt` | the kernel                                                | every feature and service that goes outside                                                 |
| Matching contacts, and `'any'`                                                     | [rules](rules.md)                                         | every check. The standard starter rule for reads drops its limit to actions that go nowhere |
| `SealedSecret`                                                                     | its type moves to the kernel. Secrets makes and opens one | the network, pages                                                                          |
| Naming the contacts on a card, and "can contact any site"                          | the kernel draws the lines. Clients show them             | every card                                                                                  |
| `NIXIE_LOCAL_ORIGINS` and `NIXIE_EGRESS_DENY`                                      | the distribution's settings                               | the network adapter                                                                         |

## Designer's calls and assumptions

- **nixie itself blocks an unnamed place.** Turned down: a review rule for authors. Nobody would see
  a mistake, and the record would say that nothing left.
- **The adapter checks a pass.** Turned down: handing features an already limited `fetch`. One wrong
  line in a distribution would undo it.
- **Contacts are apart from destinations.** You approve a person, and shouldn't have to know their
  provider's address. The card still names it.
- **An approval covers only the places on its card.** The rules ignore everything but a deny once
  you have answered, so the kernel makes this check.
- **Reads outside need no question.** That is the standard starter rule, for new installs only. An
  older store keeps the rule it has, and its polls and model requests wait until you change it. A
  script can so send text to a service you connected without asking you, in the reads it makes, and
  each script makes at most 1,000 calls.
- **What a trial build showed.** It proved the pass, a second question about a new place or range,
  redirects, a probe after a crash, and what counts as sent. Some of its test files didn't pass the
  type check, and the secrets service still held a network with no pass. The builder writes the
  first test of each other part under "Done when".

## Accepted risks

- **A service can send back the secret it holds in a form the scrub misses,** also in a part of the
  reply that a feature needs. The model and nixie's records can then hold it, and you may not
  notice. The scrub guards against accidents. A service that means harm already has the secret, so
  give each one a secret of its own. A feature stores and forwards only the parts of a reply it
  needs.
- **A secret sent over plain http can be read by anyone who can listen on your network, or who takes
  over the one address you gave.** You may not notice a listener. The page where you add such a
  place says so before you save it. Https avoids it.
- **A feature written to deceive can still get out**, because it runs inside nixie. You see it only
  in the feature's code. Lint and review stop the mistake.
- **A provider with two accounts of yours is one place.** Which account a poll reads is the
  feature's to check, and you see what it brings in.

## Builder decides

- How a pass is told from a copy, the wording of each refusal, and internal names.

## Out of scope

- How a secret is stored, bound, renewed and typed into a page.
- What each rule says, and how a card looks.
- A feature that opens the network where it likes. Name the place in `contacts` or `reaches`.
- A pattern such as `*.shop.example` in `contacts`. A card can't name what it covers. Use
  `checkDestination` for a host you learn on the way.

## Build order

Build [sends](sends.md) first. Then:

1. `contacts` in the kernel together with the matching in [rules](rules.md), in one change. Until
   rules match them, a deny misses a contact.
2. The pass, the attempt's network, `checkDestination`, the kept places, the check of approved
   places and `checkAttempt`.
3. The adapter takes passes, in the same change that moves the secrets service to `openNetwork` and
   builds [the network of background work](background-network.md). The two can't be split.
4. Model requests, last and alone, once local origins work. The scripted models of the tests listen
   on loopback, so every conversation depends on it.

## Done when

- No feature or service holds a network that works without a pass. The checking proxy is the one
  exception.
- A request to a place not named fails before a name is looked up.
- A caller's `Host` header is refused.
- A contact that changes its origin, port or range asks again, and an open card about it goes stale.
- A deny added after a lost answer stops the probe at that place, unless you did the action
  yourself, because the [rules](rules.md) never judge your own actions.
- A send whose name doesn't resolve for a minute still goes. One to a private address fails at once.
- An attempt that lost its first reply and is then refused a place ends as unknown.
- A probe after a restart reaches the kept places and no other.
- An action with `contacts: 'any'` or `[]` and no destination sends.
- A sealed secret under a pass goes only to its bound place, and a renewal goes through
  `openNetwork`.
- A turn works against a model at a local origin, and stops when `NIXIE_EGRESS_DENY` covers it.
- A feature whose provider would reach other people than `context.destinations` sends nothing.
