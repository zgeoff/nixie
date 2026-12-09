# MCP servers

nixie acts as the client for external Model Context Protocol (MCP) servers, including servers the
user runs. The assistant calls a tool through nixie, which keeps a pin for the form it presents and
checks the call against that pin before sending it. The proxy holds a server or tool for review when
it detects wider access or input. A server approval, an OAuth sign-in, and permission to make a
particular call settle different questions.

```mermaid
flowchart LR
    Config["Server configuration"] --> Approval["Server approval"]
    Approval --> SignIn["OAuth sign-in"]
    SignIn --> Listing["Tool listing"]
    Listing --> Pin["Tool pin"]
    Pin --> Registry["Tool registry"]
    Assistant["Assistant"] --> Registry
    Registry --> Policy["Call policy"]
    Policy --> Proxy["MCP proxy"]
    Pin --> Proxy
    Proxy --> Server["MCP server"]
```

A tool pin is the hash of a stored tool form, which describes its name, text, schemas and
annotations. A listing is the catalog the server reports. A declaration tells policy which effects
and arguments to judge.

[Tool calls](./tool-calls.md) covers how the registry offers tools to the assistant and records
calls. [The decision point](../policy/decision-point.md) covers how nixie decides a call from its
declaration.

## Server approval and sign-in

Find the proxy in `modules/mcp/src` and its wiring in `apps/server/src/part`. At startup the proxy
compares configured access with the facts in use in the event log. A new server or a wider request
puts the server on hold, including calls under its old configuration. A new URL or OAuth client ID,
an added scope, or a private network range that reaches beyond the old range counts as widening.
Narrowing alone takes effect at startup. A narrowing that drops a scope discards the grant. Changing
the URL or client ID requires a new grant after approval. Removing a server drops its credential
references and keeps its pins for comparison if it returns. The
[approval system](../policy/approvals.md) binds an answer to the operation still attached to the
server or tool.

The proxy refuses to start sign-in before server approval. It checks that OAuth discovery names the
configured resource and the expected issuer, and that the issuer supports PKCE with S256. It
consumes the pending sign-in on return and requires a code and the discovered issuer. The verifier
lives in memory, so an expired or restarted sign-in has to start again. The proxy records the issuer
and the token and revocation endpoints with the credential references. If discovery turns up a
different binding, the user must sign in again. The [credential store](./credentials.md) holds the
grant and attaches the token to requests to the MCP server's origin. Keep discovery, listing and
calls on the [checked outbound request path](./outbound-requests.md). The configured private range
applies to the MCP server's host, and the discovery fetcher disables redirects.

## Tool pins

The proxy lists and calls tools over Streamable HTTP with a client that declines requests for input
from the server. It rejects the whole listing if it exceeds the limits or repeats a name among
parsed forms. A tool stays hidden if its name, schemas or declaration fail registry checks. The
registered name is `<serverID>.<tool>`, and the listing checks for collisions in the names the
assistant receives.

The event log keeps the form in erasable fields, and the tool's projection keeps the pinned hash
apart from the latest listed hash. The first usable form gets a pin without a tool proposal. Later
changes move the pin with a notice when the input comparison recognizes the schema as no wider.
Descriptions, annotations and output schemas affect the hash, but the widening check compares input
schemas. When the comparison detects wider input, the proxy stops the tool on its old pin and
proposes the candidate hash. Returning to a usable pinned form lifts that hold. Approval rejects a
detached proposal or an unreadable candidate form. An unchanged stopped candidate still waits after
a decline or lapse, and the host can request another proposal.

A successful listing that drops a pinned tool takes it out of the registry and keeps its pin for
comparison. A failed listing preserves pins and stops calls during backoff. Before a task reads the
registry, the proxy lists the due servers named by its tools and shares any listing already in
flight. A call can list again when the next try is due. A grant that needs sign-in clears backoff
instead of counting as a server failure. The call gate tracks listing success in memory, so after a
restart the proxy needs a successful listing before it can send a call.

Compare with the pins visible in the listing's write transaction. When a listing moves, drops or
restores a form already in use, the server can record the change for the conversation and open tasks
that hold the tool. The notes accompany the listing change and reach tasks at their next step
without waking them. If [forgetting](../core/forgetting.md) makes a pinned form unreadable, the
catalog drops its cached definition on refresh. A later listing can pin a different usable form
because the proxy has lost the form it would compare.

## Effect declarations

An exposed tool's override in the active [definitions snapshot](../core/definitions.md) supplies its
declaration. With valid hints and no override, a true read-only hint declares a read. With neither
hint, the proxy defaults to a write that can delete and send, while a malformed read-only or
destructive hint hides the tool. These effects are inputs to policy. Server approval and the legacy
`trusted` setting confer no call permission.

Check the override's argument names against the form and its recovery tool against the server's
listing. An override can stop fitting after a listing or a definitions change. The proxy can keep
the pinned definition visible in the registry in that state so it can explain why the call is
refused.

## Calls and results

For an assistant call that can reach the proxy's checks, the proxy refuses a stopped tool before
policy can ask the user to approve the call. The call carries the pin and, for an override, the
snapshot that supplied the declaration. A relist or a definitions change can invalidate the version
that policy saw. Before sending, check the pin again after opening the MCP session, when a
concurrent listing could have moved it. Once the request leaves, read the answer against the form
that the call loaded even if the pin moves again.

For a successful reply with an output schema, the proxy requires matching structured content.
Without one it uses text and supported images. An MCP error can carry server text even when the pin
expects structured output. Treat server results and error text as outside content.

The [action queue](../core/actions.md) uses the proxy's connector for calls with queued effects. The
runner can ask again before a first attempt when the pin or declaration changes. For a call with a
recorded pin, a changed pin or declaration snapshot blocks automatic recovery. An override can let
nixie fill an idempotency key with the action ID or use a read tool to check whether the effect
happened. Omit the generated key from the assistant's input schema and the tool's policy
declaration. A recovery check uses the queued arguments and requires a tool that declares read
alone. An invalid or image-only check is inconclusive. A timeout or a reply outside the output
schema can leave a queued call's outcome unknown because the server may already have acted.
