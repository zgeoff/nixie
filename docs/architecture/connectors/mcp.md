# MCP servers

An external MCP server reaches the assistant only through nixie's proxy, as
[decision 0009](../../decisions/0009-mcp-proxy.md) says. Each field of a result that the proxy
passes on reaches the assistant marked as untrusted, and images go beside it, unmarked, when the
result isn't an error and the turn's image budget has room for all of them. The user lists servers
in the config file, and each server's ID prefixes its tools' names. The config load refuses an ID
from a fixed list of nixie's tool prefixes, and the conversation's start refuses one that clashes
with a tool it registers, so an outside tool never takes a built-in tool's name. The policy judges
each call the assistant makes by the tool's declaration, and the proxy checks each call's arguments
against the tool's pin, so a server that changes a tool can't widen what an approved call sends.

A declaration names a call's effects, and the arguments that hold its destinations, amount and
content. A pin is the tool's form as a listing gave it: its name, title, description, annotations,
and input and output schemas.

[Tool calls](tool-calls.md) owns the registry that serves the proxy's tools, and
[the decision point](../policy/decision-point.md) judges each call the assistant makes.
[Actions](../core/actions.md) owns the queue that runs a queued call, and what a result from the
proxy means. [Approvals](../policy/approvals.md) owns proposals, and
[Definitions](../core/definitions.md) the snapshots that hold the override files.
[Credentials](credentials.md) owns the stored grants, and [Outbound requests](outbound-requests.md)
the private range a server may reach.

## Grants

Each server signs in with OAuth and holds at most one grant, and the user never picks a connection
or an account for it. A server waits for the user to sign in while it has no grant, while its grant
needs consent, and once its authorization server, token URL or revocation URL differs from what the
grant was signed in under, because nixie never refreshes such a grant.

Forgetting a grant sends no revocation to the server. It deletes the key that sealed the token, so
the sealed token stays in the database and nothing can open it. A token that arrives after the
forget, from a sign-in or a refresh under way, is revoked when the server has a revocation URL. The
forget writes no finish record, so it brings no backup forward, and an older key snapshot can open
the token until a later backup set removes it, as
[forgetting and backups](../core/forgetting.md#forgetting-and-backups) describes.

## Server settings

A new server, and a config change that widens its URL, client ID, scopes or the private range it may
reach, holds the server until the user approves a proposal that shows the URL, the client ID, the
scopes and any private range. A new URL or client ID counts as widening. A change that only narrows
applies at once, and drops the grant when a scope goes, because a refresh asks for no scopes, so it
can't ask for the narrower set. A config that goes back to the approved settings restores a held
server with no proposal. nixie opens no second proposal for the settings of an open or declined one,
until the server is removed or its config goes back to the approved settings.

A server removed from the config loses its access when the removal commits, and nixie forgets its
stored credential after that, so a crash between the two leaves the credential stored, and no later
start forgets it. Removing the whole `mcp` section turns the proxy off and removes no server, so
each server keeps its grant until a start with the section finds the server gone from it.

## Declarations

An override file in the user's definitions gives a tool's declaration when one exists. Otherwise the
tool's MCP annotations give it, with the standard's defaults for a missing hint, so a tool that
doesn't say it only reads counts as one that writes and sends, and deletes unless it says it
doesn't. A read-only or destructive hint that isn't a boolean makes the proxy hide the tool, so a
gap fails closed. An override can't rescue such a tool, because the proxy checks every form under
its annotations before it reads an override. An override that names an argument the tool lacks, or a
check tool the server doesn't list, stops calls to the tool until the override fits again, while the
tool stays listed under its annotations.

## Pins

```mermaid
stateDiagram-v2
  [*] --> Exposed: first listing of an accepted form
  [*] --> Hidden: name or form refused, no pin
  Exposed --> Exposed: new form, no wider input
  Exposed --> Stopped: new form, maybe wider input
  Stopped --> Exposed: user approves
  Exposed --> Unfit: override stops fitting
  Unfit --> Exposed: override fits again
  Exposed --> Dropped: listing drops the tool
  Dropped --> Exposed: pinned form returns, override fits
  Dropped --> Unfit: pinned form returns, override unfit
```

The proxy pins a tool at the first listing whose form it accepts: a name that clashes with no other
tool, schemas that compile, and hints that are booleans. A form it refuses leaves the tool hidden,
and a returned or changed form has to pass the same checks.

- A new form whose input accepts nothing the pinned one refused moves the pin and leaves a notice
  for the user, even when its annotations changed, so the policy judges later calls by the new
  annotations, unless an override that fits declares the tool.
- A new form that the proxy can't show is no wider stops the tool, and its first listing opens a
  proposal. A later listing of the same form opens none unless a listing dropped the tool in
  between, and the user asks for another with `nixie mcp allow` while the tool still waits.
- A listing that drops a tool keeps its pin, and a later listing that brings the pinned form back
  exposes it again, unless its override no longer fits.

A forget that erased the pinned form is the exception: any different form that the proxy accepts
replaces the pin, because nothing is left to compare it with, and the pinned form itself keeps the
pin.

## Queued calls

The action runner asks the user again, unless the policy denies the call, when a queued call's tool
has changed version since the call was decided. The proxy's connector checks again, for a change
that lands after the runner's check, and its arguments go to the server only when the current pin
accepts them. The connector compares the hashes of the pin and of the definitions snapshot, so for a
tool with an override, any edit to the definitions counts as a change.

When the connector finds such a change, a first attempt sends nothing and returns refused and
retryable, so the queue retries it while attempts are left. A later attempt returns ambiguous,
because an earlier one may have sent. A pin that the proxy finds moved when it clears the call or
opens its session refuses that attempt for good. A recovery runs only while the override comes from
the snapshot that the first attempt ran under, and otherwise a check returns inconclusive and a
second send returns ambiguous, so a key or a check that a later override adds never settles an
earlier attempt.

An override can declare how a queued call settles. An idempotency key names an argument that the
proxy fills with the action's ID when the queued action runs, so the override can't also name that
argument as a destination, an amount or content. A check names another tool of the same server, and
the proxy runs it with the call's own arguments and no policy decision, only when that tool's
current declaration names nothing but a read and its current pin accepts the arguments. An error or
a result of only images is inconclusive, and goes to the user. A result whose every top-level value
is empty, such as a blank string, null, an empty list or an empty object, counts as not found, which
can send the call again, so name a read whose empty result means the write never landed. Any other
result settles the action as found, with the check's result. A tool whose override declares neither,
like a tool with no override, settles nothing: the proxy never sends it a second time, and an
unknown outcome goes to the user.
