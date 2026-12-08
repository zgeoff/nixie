# The model gateway

The model gateway is a separate process on nixie's host that stands between imp's broker and the
model APIs. It forwards each model request that a sandbox's harness sends to it, counts the cost of
each reply against day and month limits, and refuses the next request once a limit is reached. A
looping turn therefore stops at its next model call, as
[decision 0012](../../decisions/0012-spending-stop.md) chose. The gateway forwards only to endpoints
whose replies carry usage it can read or spend nothing, so it can charge each reply it forwards.
When it loses the count of a reply anyway, it writes a lost mark to its store and refuses new model
requests until an operator removes the mark.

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
route's ID is the ID of the model profile that uses it, the deployment config's entry for one model
that a harness runs, which [Model profiles](#model-profiles) covers. A provider groups routes, and
its limits bind every route of it. The broker is the part of imp that adds a credential to a guest's
outbound request, so the guest never holds the key, and a grant is the broker's permission for one
sandbox to use one secret. A lost mark records that the gateway's count has fallen behind the spend
by an unknown amount. The [sandboxes doc](../connectors/sandboxes.md) owns grants and the broker,
and the [credentials doc](../connectors/credentials.md) owns where a model credential is kept.

[Spending](./spending.md) owns the spending stop, raises, and how a task's dollar limit is drawn
from the gateway's count. [Conversation turns](../core/conversation-turns.md) owns the turn-input
log that the gateway's captures feed. [Deployment](../platform/deployment.md) owns the server's
process and config.

## Where the gateway runs

Each release attaches the gateway as the compiled binary `model-gateway-linux-x64`, which an
operator starts on the host with `model-gateway serve --config <file>`, as
[Deployment](../platform/deployment.md) explains.

The model listener takes model requests, and the control listener, behind a bearer token, takes the
server's reads and changes of the counts. The gateway keeps its live counts in its own file, so the
server reads a live count only through the control listener. The task log keeps the copies of those
reads that the server prices a task run from, as [Spending](./spending.md) explains.

The gateway fails closed. A bad config, an empty token file or a capture folder it can't write stops
it at start, and while it is down every model request the broker sends to it fails, so nothing
reaches the model API uncounted. A stop waits for the streamed replies under way until a deadline
within systemd's default stop timeout. It then charges each reply still open by the same rules as
any other reply, and finishes writing the charges before it exits.

## Model profiles

A profile names its harness, the base URL the harness sends to, the model and the credential. The
credential is a `deployment:` reference, which the secrets file holds or else the host holds in imp,
or a `stored:` key that the user saves from the admin page, which can arrive after the server
starts, as the [credentials doc](../connectors/credentials.md) explains. Without the `spendStop`
section, the profile can also hold prices, and the config requires them on each profile that a task,
a worker or a selectable model runs on. With it set, the gateway route that shares the profile's ID
holds the rest: the upstream, the provider, the prices that charge each reply, and the plan login
when the route charges a ChatGPT plan. A Codex profile reaches a plan route by setting
`chatgpt_login` with its base URL at `https://chatgpt.com`, and its turns fail to start until the
gateway holds a usable login for that route. The gateway refuses a model call that names any model
but its route's, and the server never compares a profile's model with its route's, so set the
profile's model to its route's model, or every model call on that profile fails.

The config maps each role, such as the conversation or tasks, to a profile. Only the conversation
role is required. An unset role runs on the conversation's profile, except the worker role, whose
absence removes the tool that starts a worker. A selectable model is a named choice, with a
description, that a task start or a worker call can pick in place of the role's profile, and one
with `ask` set is offered to neither. The config refuses a role or a selectable model whose
profile's harness lacks what that role needs, and refuses a check on a profile outside Claude.

The server reads the config once, at start. A conversation turn runs on the conversation's profile,
and a call's turns on the call role's. A task started with a selectable model keeps that model's
profile ID, a definition's version keeps the name of its selectable model, and each task run looks
that up in the config the server started with. A task with neither runs on the task role's profile
in that config. To change profiles, keep these true:

- Keep each profile ID and each selectable model's name that a stored task or definition holds,
  because a task run whose profile or model is gone fails.
- Rename a profile together with what is named after it: the gateway route, when the `spendStop`
  section is set, and the secret the host holds in imp, whose name the server derives from the
  profile's ID, its auth header and its base URL's host.
- Expect a change to the task role to move every task that chose no model, except a call task, which
  runs on the call role's profile.

## Turning the gateway on

The server routes requests through the gateway and checks it only when the deployment config has a
`spendStop` section. Decision 0012 says every model request passes through the gateway, and
[decision 0057](../../decisions/0057-every-optional-feature-has-a-switch.md) gives it no switch, so
a deployment without that section breaks both. The gateway is meant to be mandatory, and
[the issue to require it](https://linear.app/zgeoff/issue/GEO-2976) tracks the work.

The `spendStop` section names the gateway's control URL, the secrets-file entry that holds its
control token, and the model URL at which the broker reaches it. With it set, the server keeps each
model request from reaching the model API past the gateway's count:

- It refuses to start while the secrets file holds a `model_credentials` entry, because a credential
  nixie holds could reach the provider without the gateway.
- It refuses to create a sandbox whose grant names no route, or whose secret in imp sends anywhere
  but the origin of the gateway's model URL. A key the server adds to imp itself names no upstream
  and fails this check, so the host holds each model credential in imp as a secret that sends to the
  gateway.
- It limits each grant to its own sandbox and route, so the broker adds the key on no other path.
- It sends each sandbox's requests to the profile's base URL followed by the sandbox's ID and the
  profile's ID, and refuses to start while a base URL has a path, because the gateway reads the
  sandbox's ID from the first path segment.
- It registers each sandbox that holds a model grant before the sandbox's first request, and tries
  to remove the registration after the sandbox is destroyed. A failed removal, or an imp lost
  outside nixie's destroy, leaves the entry. With `countBySandbox` on, the gateway refuses a sandbox
  it holds no entry for, so a sandbox that failed to register can't spend.
- It refuses a profile that sets prices, because the gateway prices each reply from its route, and a
  second table would drift.

The gateway must run with `countBySandbox` on. The server never checks it, and a gateway with it off
reads the sandbox's ID as a route ID and refuses each model request on the server's paths, with a
404 or a 403.

A gateway that doesn't answer at start, or answers with its lost mark standing, lets the server
start, and the spending stop holds the model work it covers until the gateway answers or an operator
removes the mark, as [Spending](./spending.md) explains. The gateway must count its periods in
nixie's `time.default_zone`, or the two reset the day at different midnights. A gateway that answers
in another zone stops the server's start, and the spend watcher counts a later answer in another
zone as no answer, so the stop stands until the zones match.

## Without the spendStop section

With no `spendStop` section, the server registers no sandbox, makes none of the checks above, and
changes the profile's base URL only to add a capture tag. When that base URL names a model API,
nothing outside the sandbox reads the reply, so only the usage the harness reports counts it. When
it names a gateway route, that gateway counts and limits as its own config sets, but the server
reads no counts from it, so the spending stop, raises and the client's spend view are off.

Either way, a task's dollar limit comes from the runner's own tally of the usage the harness
reports, priced at the profile's prices. That usage comes from inside the sandbox, beside the
untrusted content the turn reads, which is why decision 0012 put the count on the host. The
deployment config therefore requires prices on each profile that a task, a worker or a selectable
model runs on, and refuses a profile with `chatgpt_login`, because only the `spendStop` section lets
the server read the gateway's plan logins.

## Which model calls pass through

The gateway counts only the model calls that a harness inside a sandbox makes. The server calls
image generation, audio and the voice provider for calls itself, each with its own credential, so a
model call that a change adds outside a sandbox goes uncounted unless the change sends it to a
gateway route.

## What the gateway forwards

The gateway forwards a request only when its method and path name an endpoint whose reply carries
usage it can read or spends nothing. It refuses every other request, such as a message batch or a
stored response, because their replies spend without carrying usage.

Within an endpoint, the gateway refuses the whole request when its body sets a field it knows could
bill more than the route's model at the route's prices, such as another model, an OpenRouter
fallback, a faster service tier, a tool the model API runs and bills itself, or a background
response. When a model API adds a field that bills above the route's prices, add a refusal for it,
because the gateway passes it otherwise.

The gateway forwards the raw bytes of the body it checked, so it refuses a JSON body that names a
key twice, which the model API could read the other way. It asks the model API for an uncompressed
reply, so it can read the usage as the reply passes.

## Counting a reply

The gateway checks its counts before it forwards a request, and adds a reply's cost after the reply
ends. A reply under way runs to its end after a limit is reached, and several replies that start
under a limit can each pass it, so a count can end above its limit. One write adds a reply's dollars
to its route's and its provider's day and month, and to its sandbox while the sandbox has an entry,
so the counts never disagree about a reply. A route with no limits of its own is bound by its
provider's and its sandbox's limits. The day and month reset in the zone that the gateway's config
names, and a reply counts in the period in which the store writes its charge, so a reply that ends
just before midnight can count in the next day.

The gateway charges each reply in one of 4 ways:

- A reply that ended with its whole usage is charged that usage at the route's prices.
- A reply that spent nothing is charged nothing. A reply with an HTTP error status is charged
  nothing, whatever its body says, and the caller gets that status. An error inside a stream that
  began with a success status can still be charged.
- A reply that may have spent and lacks its whole usage, such as a broken stream, a connection that
  failed after the request left, or a reply cut off at a stop, is charged an estimate: the body's
  bytes plus a fixed allowance as input tokens and the output limit as output tokens, at the route's
  highest rates. The estimate stays above the spend only while the route's prices match the
  provider's, and it can reach a limit and refuse the next request.
- A reply that may have spent and has no bound marks the count lost. A request that fetches an image
  by URL or continues a stored response has no input bound, and a message call with no output limit
  on a route with none has no output bound. A response route must set an output limit. The gateway
  forwards such a request, and only a reply that loses its usage marks the count.

While a lost mark stands, the gateway's count check refuses every new model request on every route,
and requests it admitted before run on. The gateway also refuses while it writes the mark, and until
it restarts if that write fails, so a running gateway never forgets a lost count. That refusal lives
in memory, so a crash before the store's new file replaces the old one leaves no mark. Removing a
mark from the store restores service with no restart, unless that refusal in memory still holds. A
failed write of a reply's charge marks the count lost too, and a store the gateway can't read
refuses every model request with a 503.

The gateway records a refusal at a limit in the sandbox's entry, when the sandbox still has one, so
the server can tell that a step ended at the limit. When that write fails, the caller still gets the
refusal, and the server can't tell why the step ended. No refusal message holds a dollar figure.

## The account a request charges

On a route that holds no plan login, the gateway passes on the caller's credential. For a sandbox
that is the key the broker adds, so the account charged is the one whose key the imp secret holds.
The gateway refuses a request that holds both an `authorization` and an `x-api-key` header, because
the broker sets one and passes the other on, and a guest could otherwise send its own key beside the
broker's.

A plan route charges a ChatGPT subscription in place of an API key. The gateway holds the plan's
login in a file on the host and sends its access token upstream in place of the route key the
request carries, after it checks that key, so a caller without the key never reaches the plan. On a
plan route, it refuses the model list and a request that sets a service tier, and counts each reply
at the route's prices, so the plan's spend still reaches the limits. The server reads each login's
state and account through the control listener, never its tokens. The
[ChatGPT plan login runbook](../../runbooks/chatgpt-plan-login.md) has the operator's steps.

## Capturing turn inputs

The gateway can write a sealed copy of each model request's exact body to a capture spool, a host
folder that nixie reads. It captures only when its config has a capture section, and only a message
or response call it admitted whose path carries a capture tag after the route. nixie adds the tag
when it opens a capture for a step that the turn-input log covers. A step whose capture fails to
open, or that opens while an erasure holds captures closed, goes on with no tag, and the gateway
forwards its calls uncaptured. The gateway seals each body to the public key in the tag, so only the
holder of the matching private key can open the capture. nixie keeps its private key sealed under a
record key, and a guest that swaps the key in its tag makes its own capture unreadable to nixie.

The gateway removes the tag before it sends the request on, so the model API never sees it. A
capture never changes or delays a request: the writes run behind it, and a failed capture tries to
leave a miss file that names the reason. Each start of the gateway numbers the requests of each
capture from 1 with no gap, under a random writer ID, so nixie finds a request missing below the
highest number it holds. It finds a missing last request only when the turn's call frames outnumber
the requests it holds. A body stays under a temporary name until the model API answers with a
status, so nixie never takes in a request the model may not have received.

nixie asks each capture source once, at nixie's start, whether it can capture into the source's
spool. A step that the turn-input log covers on a gateway that comes up later logs a miss until
nixie restarts, unless an erasure hold or a failed miss write leaves no record. The server sends
that ask to the source's base URL itself, not through the broker, so a capture works only when the
profile's base URL is an address of the gateway that the server can reach. A source matches a step
when the two base URLs share their scheme, host and port, and the source's path is a whole-segment
prefix of the step's path.
