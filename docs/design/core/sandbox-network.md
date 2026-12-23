# A sandbox's network

- **Decision records:** [0059](../../decisions/0059-the-rules-are-the-consent.md)
- **Read with:** [outside access](outside-access.md), which owns contacts and the pass, and
  [sandboxes](../../architecture/sandboxes.md), which says how the sandboxes service works

Code in a sandbox isn't nixie's, so nothing it says about where it goes can be trusted. Most
sandboxes have no network, and what they need comes through the host. The browser's desktop needs
the public web. Nothing in v2 checks that traffic yet. This design gives it one way out, a proxy
that nixie holds outside the sandbox. The proxy refuses private addresses and scans what it can read
for your secrets.

## Shape

```mermaid
flowchart LR
  guest[a sandbox with network none] -->|answer| host[the feature on the host]
  host -->|the attempt's network| site
  desktop[a sandbox with network public] --> proxy[the checking proxy, on the host]
  proxy -->|public address, no secret found| site
  proxy -->|anything else| refused
```

## Behaviours

| What v1 does                                                         | v2              | v1 test to carry across, or the reason for a change                                                                                                                                                 |
| -------------------------------------------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scans each plain request of the computer whole before it leaves      | kept, not built | `it refuses a request whose URL the scan refuses and sends nothing upstream`, `it refuses a request whose body holds a secret the URL does not`, `it refuses a request whose header holds a secret` |
| Refuses a body that it can't scan                                    | kept, not built | `it refuses a chunked body, which it cannot scan before it sends`, `it refuses a body larger than it can scan`, at 1 MiB                                                                            |
| Refuses an encrypted tunnel from the terminal                        | kept, not built | `it refuses a CONNECT tunnel when the client may not tunnel`                                                                                                                                        |
| Lets the browser tunnel, because its driver scans each request first | kept, not built | `it tunnels a CONNECT and scans its host`                                                                                                                                                           |
| Refuses a private address, whatever name led to it                   | kept, not built | `it refuses a host that resolves to a non-public address`                                                                                                                                           |

## Contracts

### A sandbox with no network

```ts
const fetchers = sandboxes.disposable({
  name: 'page',
  network: 'none',
  answer: (_key, request, opened) => fetchForGuest(request, opened.network),
  // …
});

await using fetcher = await kit.uses.fetchers.open({ attempt: context });
```

### A sandbox on the public web

```ts
// The action says contacts: 'any', because a page can contact any site.
const desktop = sandboxes.persistent({
  name: 'desktop',
  network: 'public',
  tunnels: 'browser', // the one guest account whose requests a driver scans before they are encrypted
  /* … */
});
await using open = await kit.uses.desktop.open('desktop', { attempt: context });
```

```ts
// The sandboxes module.
type OpenedFor =
  // A Pick, because the context of one feature doesn't fit that of another.
  | { attempt: Pick<AttemptContext, 'network' | 'signal'> }
  | { step: Pick<Step, 'network' | 'stopped'> } // a kind with the network 'none' only
  | { action: ActionID }; // a live connection, such as your own view of the desktop

type Answer = (
  key: string | null,
  request: Request,
  opened: { network: FeatureNetwork } | null,
) => Promise<Response>;

// The port that the sandboxes service declares. The network adapter builds it.
type GuestScan = (request: {
  url: string;
  headers: string;
  body: string;
  isPage: boolean; // from the account in tunnels
}) => { rule: string } | null;

// sandboxes.create({ runtime, guestProxies, scan }). The service passes scan on.
interface GuestProxies {
  start: (options: {
    scan: GuestScan;
    canTunnel: boolean;
    signal: AbortSignal; // ends the proxy, and every connection through it
  }) => Promise<{ port: number }>; // on the host's loopback
}
```

Four pieces share the work, and each owns one part:

| Part                                                                                          | Owner                                              |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| The proxy itself: the address check, the denied ranges, the limits                            | the network adapter                                |
| Starting one for each public sandbox and account, making it the only way out, ending it       | the sandboxes service, through its runtime adapter |
| What counts as a secret                                                                       | [secrets](secrets.md), with `scanText`             |
| The accounts in the guest, and the driver that scans the browser's requests before encryption | the computer feature, with the vault's page checks |

## Constraints

### Opening

- `open` calls `checkAttempt`, and ends what it opened when the attempt ends. Every later call on it
  refuses, also when the attempt hit its time limit. The sandbox itself lives on when its kind is
  persistent.
- A public kind opens only for an attempt whose contacts are `'any'`. To act on a page of a sandbox
  that is already open, naming that page's site is enough.
- With `{ action }`, the kernel checks that the action is the calling feature's own, ended as done,
  hasn't been forgotten, and says `'any'`.
- When a sandbox can't be opened because its host doesn't answer, a script waits and counts no
  failure.
- `opened` is set only for a disposable kind. Those who have a persistent one open share it, so its
  `answer` gets `null`, and its feature finds the network by an ID in the request.

### The proxy

- A runtime never gives a public sandbox a network of its own. The proxy's port is all that the
  sandbox can reach.
- A kind whose runtime can't promise that stays closed, and health says why.
- The proxy resolves the host, checks every address, and connects to the one it checked. The denied
  ranges and the local origins are never reachable through it.
- It scans the address, the headers and the body before it connects. It refuses a chunked body, and
  one past 1 MiB.
- Before the browser's driver lets a request be encrypted, it asks the proxy of its own account to
  scan it. The proxy answers for as long as the sandbox is awake, also between two acts, when no
  attempt has it open. While a fill runs, the fill's own check goes first, as
  [locked secrets](locked-secrets.md) says.
- A request with `isPage`, encrypted or not, is searched for kept values alone, because sites' own
  traffic matches the public shapes of keys. Any other is searched for those shapes too.
- Each guest account has a proxy of its own. Only the proxy of the account in `tunnels` lets an
  encrypted tunnel through, after it scans the host. So `https` from a terminal command fails.
- The browser's driver blocks WebSockets and service workers, which it can't scan.
- When the scan fails or can't answer, the request is refused.
- The proxy keeps no page's words, and logs a refusal by its rule alone.

### What arrives in the middle

| Arrives                       | An open public sandbox                                                | A sandbox with no network |
| ----------------------------- | --------------------------------------------------------------------- | ------------------------- |
| a forget                      | goes on, unless its feature removes it                                | ends with its attempt     |
| a stop of the work            | stays open, and no act of that work starts                            | ends with its attempt     |
| a pause                       | stays open, and no new act starts                                     | its attempt goes on       |
| the end of its attempt        | stays awake for `idleMs`, and its pages go on                         | destroyed                 |
| the attempt's time limit      | refuses that attempt's calls. Another attempt can open it             | destroyed                 |
| a restore                     | gone. The next act starts one                                         | gone                      |
| a crash or restart            | asleep until the next open, with a new proxy. Its connections are cut | destroyed                 |
| a silent site                 | the page's own limit                                                  | the attempt's limit       |
| the same request twice        | one sandbox for one key                                               | two sandboxes             |
| an older store                | the kind is new                                                       | the same                  |
| a rule that now denies a site | stops the next act that names the site                                | stops the next attempt    |

## Contracts shared with other pieces

| Contract                                                 | Owner                                                                           | Who uses it                                                                                                                                                     |
| -------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `open` for an attempt, a step or an action, and `opened` | sandboxes                                                                       | web, computer, the model's guest                                                                                                                                |
| `GuestProxies`                                           | sandboxes declares it, the network adapter builds it, the distribution wires it | the runtime adapters                                                                                                                                            |
| `checkAttempt`                                           | [outside access](outside-access.md)                                             | sandboxes                                                                                                                                                       |
| `scanText`                                               | [secrets](secrets.md)                                                           | the proxy. One line of the distribution calls it on the address, the headers and the body, with `shapes` for all but a page, and gives its `{ rule }` as `scan` |

## Designer's calls and assumptions

- **The proxy is on the host.** The guest is what it guards against. Turned down: a filter inside
  the sandbox, and leaving the choice to each runtime.
- **The proxy takes no pass.** `'any'` names no place that a pass could hold. It is the one way out
  without one, and only the sandboxes service can start it.
- **A public sandbox asks for `'any'` to open.** Turned down: naming one site, because a terminal in
  that sandbox could then contact them all.
- **Assumes a runtime can leave a guest nothing but one forwarded port.** v1's runtime forwarded a
  port of the host this way for tool calls. The builder first tests from inside a guest that a
  direct connection fails while the forwarded port answers. When it can't, the kind stays closed.

## Accepted risks

- **A page in the browser can contact a site that a rule denies**, as part of a page you allowed.
  The desktop's record shows the pages opened, and the scan keeps your secrets in.
- **The scan finds a secret in the forms it knows.** Code that encrypts one first gets it out. The
  terminal reaches no secret, and nixie types one only into a page it checked.

## Builder decides

- The names of the guest accounts, how the port reaches the guest, how the driver asks for a scan,
  and internal names.

## Out of scope

- What the browser's driver does with a page, which the computer feature owns.

## Build order

Build this after the pass and `checkAttempt` of [outside access](outside-access.md).

1. `open` with an attempt or a step, and `opened` for a disposable kind. Page fetches need no more.
2. The proxy, tested on its own with v1's tests above.
3. The runtime test of the only way out, then the public kind.

## Done when

- A page's request leaves under the pass of the attempt that opened its sandbox, and no other.
- After an attempt's time limit, its handle on a shared desktop refuses, and another attempt's
  works.
- A public kind refuses to open for an action that names one site.
- From inside a public sandbox, a direct connection fails, by name and by address.
- Each v1 test in the table passes on the new proxy.
- Between two acts, an open page goes on loading, and a request of it that holds a kept secret is
  refused.
- A terminal's `https` request is refused, and the browser's goes through.
- A kept secret in an address, a header or a body never reaches the site.
- Ending the sandbox closes its proxy and every connection through it.
