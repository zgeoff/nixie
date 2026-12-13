# Model gateway

When the spending stop is enabled, nixie sends the assistant's sandboxed model calls through a
gateway on the host. The gateway checks spend before forwarding calls and prices chargeable replies.
It counts each charge against both the route and the provider, so switching models cannot bypass a
limit shared by those routes. The upstream provider bills the account tied to the credential.

```mermaid
flowchart LR
    Runtime["Model runtime in a sandbox"] <--> Broker["Sandbox broker"]
    Broker <--> Gateway["Model gateway"]
    Gateway -->|"Request with upstream credential"| API["Model API"]
    API -->|"Reply and usage"| Gateway
    Gateway <-->|"Read limits and record spend"| Counts["Counter store"]
    Server["nixie server"] <-->|"Status and changes on the control listener"| Gateway
```

Use a model profile to select the model and credential for a turn. The gateway matches the profile
ID to a route with a fixed upstream API, model and prices. A provider in the gateway is a configured
group of routes that share a spending limit. The gateway stores accumulated charges, limits raised
for the current day and sandbox counts in one file.

Use the diagram to trace a call in the code before changing model routes, upstream credentials or
spending checks for sandboxed calls.

With a grant, a sandbox can use a credential through the broker. See
[Sandboxes](../connectors/sandboxes.md). For how the server acts on the gateway's status, how the
user approves a raise and how nixie charges a turn, see [Spending](./spending.md).

## Model routes

With the spending stop on, the session runners put the sandbox name and profile ID first in the
request path. When creating a sandbox, the imp adapter checks the grant's host. If the gateway is
on, the adapter checks the grant's upstream too. Scope each grant to both the sandbox and the route
so a guest cannot use it to charge another sandbox's count or pay another route's prices. The imp
adapter retires kept sandboxes whose grants fail the route scope or upstream check. With the
spending stop off, the runners omit the sandbox and profile prefix.

With the spending stop on, keep the profile URL at the origin so the gateway can read the sandbox
name first. The server rejects profile paths, profile prices and model credentials in its secrets
file. Set prices on the gateway route and configure the broker secret on the deployment. Enable
sandbox counting and register a count for the server's routed model calls. With counting off, the
gateway expects the route in the first path segment, where the server puts the sandbox name.

Keep the proxy's method and path allowlist tied to what the gateway can price, including supported
helpers such as counting tokens on a Messages route. The proxy refuses unknown routes and calls
outside the selected API. It also rejects background responses, model substitutions, fallback
routing, premium tiers and provider-run entries in the tool list, because these can spend outside
the route's prices or reply usage. If the caller selects a provider, require the caller to use the
provider pinned on the route and to disable fallbacks. Reject duplicate JSON keys so the upstream
parser reads the same values the gateway checked in the forwarded body.

## Billing account

On an API-key route, the gateway forwards the broker's credential. The upstream provider bills the
account tied to that credential. The gateway refuses requests carrying both supported credential
headers so a guest cannot add a competing credential. Put routes that share an account limit under
the same provider ID. The gateway counts by that ID, so changing credentials under the same ID keeps
the accumulated count. When the upstream account has its own limit, that limit still applies if the
host estimates too little spend.

On a ChatGPT plan route, the broker presents a route key, and the gateway replaces it with an access
token for the signed-in account. The gateway checks the route key before consulting the login, and
refuses model-list requests so callers cannot use the login for discovery. It refuses a non-null
service tier on a plan route because a faster tier can spend bought credits outside the route's
prices. Count plan spend at the route's configured prices. The server starts a plan turn only if the
last login status it read shows an active login with an account ID and plan type. The gateway checks
for a usable token again when the call arrives. The guest gets the account ID and plan type. The
login tokens stay on the host.

The gateway keeps the refresh token in the route's login file and holds the access token in memory.
If the gateway finds an active login with a refresh underway, it waits for the refresh before
forwarding the call. Save a rotated refresh token before using its access token. Before saving,
check that the file still contains the same login so a late refresh cannot undo a sign-in or
sign-out. Sign in again if the login is marked refused. The gateway refuses calls for a login marked
as failing and keeps trying to refresh it. After an upstream authentication refusal, the gateway can
refresh the token. The gateway returns the refusal, and the caller decides whether to retry.

## Reply charges

Price final token usage at the route's rates, including cache and long-prompt rates. For a Messages
stream, wait for the stop event as well as the usage events because the deltas carry running usage.
For a Responses stream, use the complete usage from the terminal event to record the charge even
when the guest stops reading there. Pass streamed bytes through while reading usage. If stream
completion starts a charge, wait for it before closing the stream.

The upstream provider can bill a reply even if the connection breaks. If the provider may have
charged for a reply and final usage is missing, use the request size, output bound and highest route
rates to estimate the charge. When estimating an upper bound on a direct Anthropic route, use the
rates for any input classes reported in the reply. On the normal response path, the gateway skips
charges for an upstream error status or a stream carrying only an error. Share the check that
prevents duplicate charges across cancellation, completion and graceful shutdown. At the drain
deadline, settle replies still tracked by that check before closing connections.

Mark the count lost if the provider may have charged for a reply and the gateway has neither final
usage nor an upper bound. A valid request can include an external image or a prompt stored by the
provider, in which case request size alone may give no upper bound. Mark the count lost whenever the
gateway cannot store a charge. The gateway stops forwarding calls when it cannot read the counter
file, while writing a lost-count mark and while the file carries the mark. If the write fails, the
gateway keeps refusing calls even after the file becomes writable again. The gateway keeps a saved
mark across restarts and period resets. Reconcile the count before clearing the mark.

## Spending counters

The gateway serializes changes to its counter file and replaces the whole file at once. In one
write, update the daily and monthly charges for the provider and route and update the charge for the
registered sandbox. This keeps concurrent replies from overwriting each other or leaving the totals
out of step. The gateway stores route and provider charges in whole millionths of a US dollar. You
can also set a token limit for a registered sandbox. The gateway records spend in the periods that
are current at the time of the write. The gateway applies calendar resets even on status reads, so
status shows the current period even when no requests come in. The server refuses to start if the
gateway reports a different time zone, because the two would disagree on period boundaries.

Set a limit for each provider so that every route has a spending stop even if it has no limit of its
own. When a route, provider or sandbox reaches its limit, the gateway refuses further calls in that
scope. The gateway checks accumulated charges without reserving spend for calls underway, so
concurrent requests can cross a limit. Name the limit that stopped the call in the response and try
to record that limit against the registered sandbox so the server can tell what stopped the step.

The server uses its gateway client to read status and make changes on a separate control listener
that requires its own bearer token. Raise the current day's limit for one route or provider at a
time, and only if it has a configured limit. The gateway keeps the larger of competing raises and
enforces the cap on control requests. A host override for the current day takes precedence. When
correcting a count, replace it for the named period and preserve its limit and all other counts.
Reject changes for ended periods so delayed requests cannot change a fresh count. When a patch uses
a sandbox limit you read earlier, pass the revision from that read so the patch cannot overwrite a
newer limit or change a sandbox registered again under the same name.
