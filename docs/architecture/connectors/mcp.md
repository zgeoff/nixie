# MCP servers

nixie acts as the client for external Model Context Protocol (MCP) servers, including servers the
user runs. The assistant calls tools through the proxy. The proxy pins the form the assistant sees
and checks each call against that pin before sending it. The proxy holds a tool for review when it
detects wider input. A server entry in the config is the user's approval of that server, and the
user signs in with OAuth. Policy decides whether the assistant can make a particular call.

```mermaid
flowchart LR
    Config["Server configuration"] --> SignIn["OAuth sign-in"]
    SignIn --> Listing["Tool listing"]
    Listing --> Pin["Tool pin"]
    Pin --> Registry["Tool registry"]
    Assistant["Assistant"] --> Registry
    Registry --> Policy["Call policy"]
    Policy --> Proxy["MCP proxy"]
    Pin --> Proxy
    Proxy --> Server["MCP server"]
```

A tool pin is the hash of the stored tool form, which includes the tool's name, text, schemas and
annotations. A listing is the catalog the server reports. Policy uses the effects and arguments in
the tool's declaration to judge the call.

Read [tool calls](./tool-calls.md) for how the registry offers tools to the assistant and records
calls. Read about the [decision point](../policy/decision-point.md) for how nixie uses a tool's
declaration to decide a call.

## Server configuration and sign-in

At startup the proxy compares the configured access with the active server settings in the event
log, and applies each difference at once, because the config entry is the user's consent. A new URL
or OAuth client ID needs a new grant, and the user signs in again. If the change drops a scope, the
proxy discards the grant. When the user removes a server, the proxy drops the server's credential
references and keeps its pins for comparison if the server returns. A server that an earlier release
held after the user declined its proposal stays held until its entry differs from the declined
facts. A server whose proposal lapsed with no answer applies at start. The
[approval system](../policy/approvals.md) binds an answer to the operation still attached to the
server or tool.

The proxy refuses to start sign-in for a server that is held or removed. It checks that the OAuth
discovery response matches the configured resource and the expected issuer. It also checks that the
issuer supports PKCE with S256. On return, the proxy consumes the pending sign-in and requires a
code and the discovered issuer. The proxy keeps the verifier in memory, so the user must start
sign-in again if the sign-in expires or the proxy restarts. The proxy records the issuer and the
token and revocation endpoints with the credential references. If discovery turns up a different
binding, the user must sign in again. The [credential store](./credentials.md) holds the grant and
attaches the token to requests to the MCP server's origin. Keep discovery, listing and calls on the
[checked outbound request path](./outbound-requests.md). The configured private range applies to the
MCP server's host, and the discovery fetcher disables redirects.

## Tool pins

The proxy lists and calls tools over Streamable HTTP with a client that declines requests for input
from the server. It rejects the whole listing if it exceeds the limits or repeats a name among
parsed forms. A tool stays hidden if its name, schemas or declaration fail registry checks. The
proxy registers each tool as `<serverID>.<tool>` and checks for collisions in the names the
assistant receives.

The event log keeps the form in erasable fields, and the tool's projection keeps the pinned hash
apart from the latest listed hash. The proxy pins the first usable form without a tool proposal.
When the tool form changes, the proxy moves the pin and records a notice if it can determine that
the input schema accepts no wider input. Descriptions, annotations and output schemas affect the
hash. The proxy compares only input schemas to check for widening. When the comparison detects wider
input, the proxy stops the tool on its old pin and proposes the candidate hash. The proxy lifts the
hold when the server lists the usable pinned form again. The proxy refuses approval if the proposal
has detached or the candidate form is unreadable. If the user declines the proposal or it lapses,
the proxy keeps the unchanged candidate on hold. The host can request another proposal.

When a successful listing omits a pinned tool, the proxy removes the tool from the registry and
keeps its pin for comparison. When listing fails, the proxy keeps the pins and stops calls during
backoff. Before a task reads the registry, the proxy refreshes any server listings due for the
task's tools. The proxy shares any listing in progress. The proxy can list again during a call when
the next try is due. If a grant needs sign-in, the proxy clears backoff without recording a server
failure. The proxy tracks listing success in memory, so after a restart it needs a successful
listing before it can send a call.

Compare with the pins visible in the listing's write transaction. When the proxy moves, drops or
restores a tool form in use during listing, the server can record a note for the conversation and
open tasks that hold the tool. Record the notes with the listing change. Tasks receive the notes at
their next step without being woken. If [forgetting](../core/forgetting.md) makes a pinned form
unreadable, the catalog drops its cached definition on refresh. A later listing can pin a different
usable form because the proxy has lost the form it would compare.

## Effect declarations

The proxy uses the override in the active [definitions snapshot](../core/definitions.md) as the
exposed tool's declaration. Without an override, the proxy declares a read if the hints are valid
and the read-only hint is true. With neither hint, the proxy defaults to a write that can delete and
send. The proxy hides the tool if either the read-only or destructive hint is malformed. These
effects are inputs to policy. A server entry and the legacy `trusted` setting confer no call
permission.

Check the override's argument names against the form and its recovery tool against the server's
listing. If the override no longer matches after a listing or a definitions change, the proxy can
keep the pinned definition visible in the registry so it can explain why it refuses the call.

## Calls and results

When an assistant call reaches the proxy's checks, the proxy refuses a stopped tool before policy
can ask the user to approve the call. The call carries the pin and, for an override, the snapshot
that supplied the declaration. If the proxy lists the tools again or the definitions change, the
version that policy saw can become invalid. Before sending, check the pin again after opening the
MCP session, when a concurrent listing could have moved it. After sending the request, check the
reply against the form loaded for the call, even if the pin moves again.

For a successful reply with an output schema, the proxy requires matching structured content.
Without one it uses text and supported images. An MCP error can carry server text even when the pin
expects structured output. Treat server results and error text as outside content.

MCP has no standard paging, so the proxy cuts the joined text of a result with no output schema, and
the text of a server's error, at `resultTextChars` in the `mcp` section of the config, 100,000 by
default. The proxy keeps the first characters and ends with one line that gives the total, such as
`[the server returned 412,000 characters; the first 100,000 are shown]`. The assistant cannot read
past the cut. The proxy never cuts structured content, which the
[size check](./tool-calls.md#the-calls-scope-and-result) bounds instead.

The [action queue](../core/actions.md) uses the proxy's connector for calls with queued effects. The
runner asks for approval again before the first attempt if the tool's pin moved, and decides the
call again under the rules in force otherwise. For a call with a recorded pin, a changed pin or
declaration snapshot blocks automatic recovery. Through an override, nixie can fill an idempotency
key with the action ID or use a read tool to check whether the effect happened. Omit the generated
key from the assistant's input schema and the tool's policy declaration. For a recovery check, use
the queued arguments and a tool that declares only a read. An invalid or image-only check is
inconclusive. A timeout or a reply outside the output schema can leave a queued call's outcome
unknown because the server may already have acted.
