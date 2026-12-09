# Model gateway

When the spending stop is enabled, nixie sends the assistant's sandboxed model calls through a
gateway on the host. The gateway checks spend before forwarding calls and prices chargeable replies.
It counts each charge against both the route and the provider, so switching models cannot bypass a
limit shared by those routes. The account that pays for the call comes from the credential used
upstream.

```mermaid
flowchart LR
    Runtime["Model runtime in a sandbox"] <--> Broker["Sandbox broker"]
    Broker <--> Gateway["Model gateway"]
    Gateway -->|"Request with upstream credential"| API["Model API"]
    API -->|"Reply and usage"| Gateway
    Gateway <-->|"Read limits and record spend"| Counts["Counter store"]
    Server["nixie server"] <-->|"Status and changes on the control listener"| Gateway
```

A model profile selects the model and credential for a turn. The gateway matches the profile ID to a
route with a fixed upstream API, model and prices. A provider in the gateway is the configured group
of routes that share a spending limit. The counter store is the gateway's file of accumulated
charges, limits raised for the current day and sandbox counts.

[Sandboxes](../connectors/sandboxes.md) describes grants, which let a sandbox use a credential
through the broker. [Spending](./spending.md) describes how the server acts on the gateway's status,
how the user approves a raise and how nixie charges a turn.

## Model routes

The session runners in `modules/sessions/src/` put the sandbox name and profile ID at the front of
the request path when the spending stop is on. On sandbox creation, the imp adapter in
`adapters/sandbox-imp/` checks the grant's host and, with the gateway enabled, its upstream. It
scopes the grant to the sandbox and route together, so a guest cannot use that grant to pick another
sandbox's count or another route's prices. The imp adapter retires kept sandboxes whose grants fail
the route scope or upstream check. With the spending stop off, the runners add no sandbox or profile
prefix.

With the spending stop on, keep the profile URL at the origin so the gateway can read the sandbox
name first. The server rejects profile paths, profile prices and model credentials in its secrets
file. Set prices on the gateway route and configure the broker secret on the deployment. A gateway
with sandbox counting off expects the route in the first path segment. The server sends the sandbox
name first, so its routed model calls need sandbox counting and a registered count.

Keep the proxy's method and path allowlist tied to what the gateway can price, including supported
helpers such as counting tokens on a Messages route. The proxy in `apps/model-gateway/src/proxy/`
refuses unknown routes and calls outside the selected API. It also rejects background responses,
model substitutions, fallback routing, premium tiers and provider-run entries in the tool list,
because these can spend outside the route's prices or reply usage. If the caller supplies a provider
selection, require the route's configured pin with fallbacks disabled. Reject duplicate JSON keys so
the upstream parser reads the same values the gateway checked in the forwarded body.

## Billing account

On an API-key route the gateway forwards the broker's credential, which selects the upstream
account. It refuses a request carrying both supported credential headers so a guest cannot add a
competing credential. Put routes that share an account limit under the same provider ID. The gateway
counts by that configured ID, so changing credentials under the same ID keeps the accumulated count.
The upstream account's own limit, when available, backs up the host's estimate of spend.

On a ChatGPT plan route the broker presents a route key, and the gateway replaces it with an access
token for the signed-in account. The gateway checks the route key before consulting the login, and
refuses model-list requests so callers cannot use the login for discovery. It refuses a non-null
service tier on a plan route because a faster tier can spend bought credits outside the route's
prices. Count plan spend at the route's configured prices. The server refuses to start a plan turn
if its last login read lacks an active login with an account ID and plan type. The gateway checks
for a usable token again when the call arrives. The guest gets the account ID and plan type. The
login tokens stay on the host.

The gateway's login code in `apps/model-gateway/src/login/` keeps the refresh token in the route's
login file and holds the access token in memory. Plan admission waits for a refresh in flight after
finding an active login. Save a rotated refresh token before using its access token, and check that
the same login still owns the file before saving, so a late refresh cannot undo a sign-in or
sign-out. A login marked refused requires sign-in. The gateway refuses calls for a login marked as
failing and keeps trying to refresh it. The gateway can refresh after an upstream authentication
refusal, but it returns that refusal to the caller and leaves the retry to the caller.

## Reply charges

Price final token usage at the route's rates, including cache and long-prompt rates. A Messages
stream needs the stop event as well as the usage events because its deltas carry running usage. A
Responses stream can settle from the terminal event with complete usage even when Codex stops
reading there. Pass streamed bytes through while reading usage, and wait for any charge started by
stream completion before closing the stream.

A broken connection can hide a billed reply. When a reply may have spent and final usage is missing,
estimate what you can from the request size, output bound and highest route rates. For a bounded
estimate on a direct Anthropic route, price reported input classes when the reply provides them. An
upstream error status or a stream carrying only an error adds no charge on the normal response path.
Share the charge guard between cancellation, completion and graceful shutdown so a reply counts at
most once. At the drain deadline, settle replies still tracked by the charge guard before closing
connections.

If a reply may have spent and the gateway has neither final usage nor a bound, it marks the count
lost. An external image or provider-held prompt can defeat the request-size bound without making the
request itself invalid. A charge the gateway cannot store has the same effect as an unpriceable
reply. The gateway refuses upstream admission when the counter file is unreadable or marked lost.
The process blocks admission while it writes the mark. If the write fails, the process stays blocked
even after the store recovers. A persisted mark survives restart and period resets. Reconcile the
count before clearing the mark.

## Spending counters

The gateway serializes changes to its counter file and replaces the file as a unit. Keep the
provider and route day and month charges and the charge for a registered sandbox name in the same
write, so concurrent replies cannot overwrite one another or leave the totals out of step. Route and
provider counters store whole millionths of a US dollar, and a registered sandbox can also stop on
tokens. The gateway counts into the periods in force when it records spend and applies calendar
resets even on status reads, so a quiet gateway can report a fresh day. The server refuses to start
if the gateway reports a different time zone, because the two would disagree on period boundaries.

Provider limits are required, so a route without its own limit still has a spending stop. A limit
stops admission for the route, provider group or sandbox it covers. The gateway checks accumulated
charges without reserving spend for calls under way, so concurrent requests can cross a limit. Keep
the scope of a limit refusal in the response and try to record it against the registered sandbox so
the server can tell what stopped the step.

The server uses `adapters/spend-model-gateway/` to read status and make changes on a separate
control listener that requires its own bearer token. A day raise applies to one route or provider
with a configured limit. The gateway keeps the larger of competing raises and enforces the cap on
control requests. A host override for the current day takes precedence. A count correction replaces
one named period without changing its limit or the other counts. Reject changes for ended periods so
delayed requests cannot change a fresh count. Pass the sandbox limit revision when patching from a
read so a delayed patch cannot overwrite a newer limit or change a sandbox registered again under
the same name.
