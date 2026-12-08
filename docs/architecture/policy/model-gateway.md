# The model gateway

The model gateway is a separate process on nixie's host that stands between imp's broker and the
model APIs. It forwards each model request that a sandbox's harness sends to it, counts the cost of
each reply against day and month limits, and refuses the next request once a limit is reached. A
looping turn therefore stops at its next model call, as
[decision 0012](../../decisions/0012-spending-stop.md) chose. The idea the rest follows from is that
the gateway forwards only to endpoints whose replies carry usage it can read. When it loses the
count of a reply it forwarded, it writes a lost mark to its store, and refuses every model request
until an operator removes the mark.

```mermaid
flowchart LR
  guest[harness in a sandbox] --> broker[imp's broker]
  broker -->|model listener| gateway[model gateway]
  gateway --> api[model API]
  server[nixie server] -->|control listener| gateway
  gateway -->|sealed request copies| spool[capture spool]
  spool --> server
```

A harness is the agent program in a sandbox that makes a turn's model calls. A route is one model at
one model API: its upstream, its model name, its prices and its provider. With `spendStop` set, a
route's ID is the ID of the model profile that uses it. A provider groups routes, and its limits
bind every route of it. The broker is the part of imp that adds a credential to a guest's outbound
request, so the guest never holds the key, and a grant is the broker's permission for one sandbox to
use one secret. The [sandboxes doc](../connectors/sandboxes.md) owns grants and the broker, and the
[credentials doc](../connectors/credentials.md) owns where a model credential is kept.

[Spending](./spending.md) owns the spending stop, raises, and how a task's dollar limit is drawn
from the gateway's count. [Conversation turns](../core/conversation-turns.md) owns the turn-input
log that the gateway's captures feed. [Deployment](../platform/deployment.md) owns the server's
process and config.

## Where the gateway runs

Each release attaches the gateway as one compiled binary, `model-gateway-linux-x64`, and the
deployment starts it with `model-gateway serve --config <file>`. The Compose recipe and the
Kubernetes manifests in `deploy/` don't start it, so a deployment that wants it runs it on the host
itself. The same binary has the `raise`, `chatgpt-login` and `chatgpt-logout` commands an operator
runs on the host.

The gateway opens 2 listeners. The model listener takes the model requests, and the control listener
takes the server's reads and changes of the counts, behind a bearer token from a file. The gateway
keeps its live counts in a JSON file that its own config names, so the server reads a count only by
asking the control listener. nixie's database keeps only the copies that a task's meter reads, as
[Spending](./spending.md) explains.

The gateway fails closed. A bad config, an empty token file or a capture folder it can't write stops
it at start, and while it is down, every model request that the broker sends to it fails, so nothing
reaches the model API uncounted. A stop waits for the streamed replies under way, so their cost
reaches the count, and gives up within systemd's default stop timeout. A reply still open at the
deadline is cut off and charged by the rules in [Counting a reply](#counting-a-reply).

## Turning the gateway on

The gateway is optional in the code: the server routes requests through it and checks it only when
the deployment config has a `spendStop` section. Decision 0012 says every model request passes
through it, and [decision 0057](../../decisions/0057-every-optional-feature-has-a-switch.md) lists
it among the core parts that have no switch. A deployment without that section breaks both.

The `spendStop` section names the gateway's control URL, a reference to its control token in the
secrets file, and the model URL at which the broker reaches it. With it set, the server does these
things, each of which keeps a model request from reaching the model API past the gateway's count:

- It refuses to start while the secrets file holds a `model_credentials` entry, because a credential
  nixie holds could go to the provider without the gateway.
- It refuses to create a sandbox whose grant names no route, or whose secret in imp sends anywhere
  but the origin of the gateway's model URL. A key the server adds to imp itself, such as a stored
  key, sends to the model API, so it fails this check. In practice, the host holds each model
  credential in imp, as a secret that sends to the gateway.
- It limits each grant to its own sandbox and route, so the broker adds the key on no other path. It
  retires a kept sandbox whose grants lack that limit, and its caller replaces the sandbox.
- It sends each sandbox's model requests to the profile's base URL followed by the sandbox's ID and
  the profile's ID. It refuses to start while a profile's base URL has a path, because the gateway
  reads the sandbox's ID from the first path segment.
- It registers each sandbox that holds a model grant with the gateway before the sandbox's first
  request, and removes the registration after the sandbox's destroy succeeds. A removal that fails
  leaves the entry in the gateway's store and logs a warning. A worker run registers its own
  sandbox, with the worker run's limit. The gateway refuses a request from a sandbox it holds no
  entry for, so a sandbox that failed to register can't spend.
- It refuses a profile that sets prices, because the gateway prices each reply from its route's
  prices, and a second table would drift from them.

The gateway must count by sandbox for the paths the server builds. The server never checks this
setting, and a gateway with `countBySandbox` off reads the sandbox's ID as a route ID and answers
each model request on those paths with a 404.

A gateway that doesn't answer at start lets the server start, and a gateway that answers with its
lost mark standing does too. In both cases, the spending stop holds the model work it covers until
the gateway answers or an operator removes the mark, as [Spending](./spending.md) explains. The
gateway must count its periods in nixie's `time.default_zone`, because the two would otherwise reset
the day at different midnights. A gateway that answers at start in another zone stops the server's
start, and the spend watcher treats a later answer in another zone as no answer, so the stop stands
until the zones match.

## Without the spendStop section

With no `spendStop` section, the server knows of no gateway. It sends each request to the profile's
base URL unchanged, registers no sandbox, and makes none of the checks above. The broker sends each
request wherever the profile's base URL and the imp secret point, so the account and the count
depend on the host's setup:

- When the base URL names a model API, the request reaches it with the credential the broker adds,
  and no process outside the sandbox counts the reply.
- When the base URL names a gateway and a route, that gateway counts and limits per route, with
  sandbox counting off. The server reads no counts from it, so the spending stop, raises and the
  client's spend view are off.

Either way, a task's dollar limit comes from the runner's own tally: it prices the usage that the
harness reports for each call at the profile's prices, and ends the turn once the tally reaches what
the task has left. That usage comes from the harness inside the sandbox, beside the untrusted
content the turn reads, which is why decision 0012 put the count on the host. The deployment config
therefore requires prices on each profile that a task, a worker or a selectable model runs on when
`spendStop` is unset. It also refuses a profile with `chatgpt_login`, because only the `spendStop`
section lets the server read the gateway's plan logins.

## Which model calls pass through

The gateway counts the model calls that a harness inside a sandbox makes: the conversation's turns,
task steps, the checker and worker runs. The server calls some model APIs itself, each with its own
credential and none through the gateway: image generation, audio and the voice provider for calls. A
change that adds a model call outside a sandbox adds a call the gateway never counts.

## What the gateway forwards

The gateway forwards a request only to an endpoint whose reply it can count. Each route speaks one
model API, and the gateway knows a fixed table of its endpoints: the message or response call, the
token count, and the model list. It refuses every other path, such as a message batch or a stored
response, because their replies spend without carrying the usage the gateway reads.

Within an endpoint, the gateway passes every body field except the ones it knows could bill more
than the route's model at the route's prices. It refuses a body that names another model, and fields
such as an OpenRouter fallback, a faster service tier, a tool that the model API runs and bills
itself, or a background response, whose reply holds no usage. When a model API adds a field that
bills above the route's prices, add a refusal for it, because the gateway passes it otherwise.

The gateway forwards the raw bytes of the body it checked, so it refuses a JSON body that names a
key twice, because the model API could read the other value. It asks the model API for an
uncompressed reply, so it can read the usage as the reply passes.

## Counting a reply

The gateway reads its counts before it forwards a request, and adds a reply's cost after the reply
ends. A reply under way runs to its end after its route reaches a limit, and several replies that
start under a limit can each pass it, so a count can end above its limit. One write adds a reply's
dollars to its route's day and month, its provider's day and month, and its sandbox while the
sandbox still has an entry, so the counts never disagree about a reply. A route with no limits of
its own is bound by its provider's limits and its sandbox's limit. The periods reset at midnight and
at the month's start in the zone that the gateway's config names, so a reply that ends after
midnight counts in the new day.

The gateway charges each reply in one of 4 ways:

- A reply that ended with its whole usage is charged that usage at the route's prices.
- A reply that spent nothing is charged nothing. The gateway charges nothing for a reply with an
  HTTP error status, whatever its body says, and the caller gets that status.
- A reply that may have spent and has no whole usage, such as a stream that broke, a connection that
  failed after the request left, or a reply cut off at a stop, is charged an estimate. The estimate
  is an upper bound on the request's cost at the route's highest rates, so the count never falls
  behind the spend, and an estimate can reach a limit that the real cost would not.
- A reply that may have spent and has no bound marks the count lost. A request that fetches an image
  by URL, or that continues a stored response, has no input bound. A message call that sets no
  output limit on a route that sets none either has no output bound. A response route must set one,
  so a response call always has an output bound. The gateway forwards such a request, and only a
  reply that loses its usage marks the count.

A lost mark refuses every model request on every route at admission until an operator removes it
from the store, because the count has fallen behind the spend by an unknown amount. Requests already
admitted run on. The gateway refuses while the mark is still being written, and keeps refusing until
it restarts if the write fails, so a running gateway never forgets a lost count. The refusal while
the mark is written lives in memory, so a crash before the store's new file replaces the old one
leaves no mark. A mark in the store refuses through the store alone, so removing it restores service
with no restart. A failed write of a reply's charge marks the count lost too, and a store the
gateway can't read refuses every model request with a 503.

The gateway records a refusal at a limit in the sandbox's entry when the request names a sandbox
that still has one, so the server can tell that a step ended because of the limit. A failed write of
that record is only logged, and the caller still gets the refusal. No refusal message holds a dollar
figure.

## The account a request charges

On a route that holds no plan login, the gateway adds no credential. The broker adds the provider's
key, and the gateway passes it on, so the account charged is the one whose key the imp secret holds.
The gateway refuses a request that holds both an `authorization` and an `x-api-key` header, because
the broker sets one and passes the other on, and a guest could otherwise send its own key beside the
broker's. With `spendStop` set, the broker adds a sandbox's key only on that sandbox's own route
path, so a guest that writes another sandbox's path gets no key from the broker.

A plan route charges a ChatGPT subscription in place of an API key. The gateway holds the plan's
login in a file on the host, refreshes its access token, and sends that token upstream in place of
the route key that the request carries. It refuses a request that lacks the route key before it uses
the login, so only a caller that holds the key reaches the plan. On a plan route, it refuses the
model list and any service tier that is set, and counts each reply at the route's prices, so the
plan's spend still reaches the limits. The server reads each login's state and account details
through the control listener, never its tokens, and keeps the answer in memory. The
[ChatGPT plan login runbook](../../runbooks/chatgpt-plan-login.md) has the operator's steps.

## Capturing turn inputs

The gateway can write a sealed copy of each model request's exact body to a capture spool, a host
folder that nixie reads. The gateway captures only when its config has a capture section, and only a
request whose path carries a capture tag after the route. nixie adds the tag when it opens a capture
for a step that the turn-input log covers, and a step whose capture fails to open goes on with no
tag. The tag holds the capture's ID and a public key, and the gateway seals each body to that key
with a fresh key pair of its own. The gateway can't read back what it wrote, and only nixie, which
keeps the private key sealed under a record key, can open a capture. A guest that swaps the key in
its tag only makes its own capture unreadable to nixie.

The gateway removes the tag before it sends the request on, so the model API never sees it. A
capture never changes or delays a request: the writes run behind it, and a capture that fails tries
to leave a miss file that names the reason, such as a full folder or a queue of pending writes at
its limit. Each start of the gateway takes a random writer ID and numbers the requests of each
capture from 1 with no gap, so nixie can find a missing request numbered below the highest one it
received. A body stays under a temporary name until the model API answers with a status, so nixie
never takes in a request the model may not have received. The gateway copies only the message and
response calls, and only a request it admitted.

nixie asks each configured source whether it can capture to its folder once, at nixie's start, by a
request to the source's base URL. A gateway that comes up after nixie's start isn't asked again
until nixie restarts, and each step on that source that the log covers logs a miss in the meantime.
A source matches a step when the two base URLs share their scheme, host and port, and the source's
path is a whole-segment prefix of the step's path. The server sends its ask to the source's base URL
itself, not through the broker. A capture therefore works only when the profile's base URL is an
address of the gateway that the server can reach.
