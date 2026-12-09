# Client API

Clients use the API to read conversations and task state, send messages and answer approvals.
Clients and the server share a contract for those calls, including the failures a client can handle.
The server checks the caller's credential and its scope separately from the contract, so a device
paired as a screen can follow its own display without gaining access to the conversation.

```mermaid
flowchart LR
    Client["Client"] --> Entry["HTTP entry"]
    Entry -->|RPC| Scope["Client header and scope checks"]
    Scope --> RPC["Contract procedure"]
    Contract["Shared contract"] -.-> Client
    Contract -.-> RPC
    RPC --> Credential["Check credentials where required"]
    Credential --> Work["Read, change or live stream"]
    Entry --> Route["Browser resource and WebSocket routes"]
```

A procedure is a named API call in the contract. A session is the identity nixie associates with a
token from enrolment. Its scope limits what the client can do with that token.

For pairing and revocation, see [sign-in and passkeys](./auth.md). For how the browser keeps its
view current, see [the web client](./web-client.md).

## The shared contract

Clients call oRPC under `/rpc` using types from `@heynixie/contract`. Change the shared oRPC
contract and Zod schemas in `libs/contract` when a call's shape changes. The router in
`modules/api/src/api` implements that contract, and a test checks that the committed OpenAPI
document matches it. CI treats changes to the generated shape as breaking, including added
procedures. The server mounts the router from `apps/server/src/server`.

Declaring `UNAUTHORIZED` tells the client what failure to handle. Check the caller's credential in
each handler that requires one. Keep a procedure in the contract when a feature switch replaces its
handler with a typed `FEATURE_OFF` refusal. Host commands use a separate contract and router, with
access governed by the local control socket.

## Credentials and scope

Before checking a token, the RPC entry returns HTTP 403 for procedure calls without a nonempty
`x-nixie-client` header. The header blocks cross-site form submissions and carries no authority. The
server prefers the `Bearer <token>` authorization value to the `nixie_session` cookie, even if the
bearer token fails verification. Server-rendered web requests forward the browser's cookie as a
bearer token, so rendering carries the caller's authority. An unmatched request that passes the
entry checks gets HTTP 404. During a server reset the HTTP entry can return HTTP 503 before
dispatch.

Nixie verifies an enrolled session by looking up its token hash and checking revocation and idle
expiry. The handler returns `UNAUTHORIZED` (HTTP 401) if verification fails. Nixie limits how often
it records failed token checks, grouping unknown tokens under one ID and expired or revoked sessions
under their own IDs. A request without a token skips that write. Successful verification can refresh
the session's last-seen time. Enrolment checks a code instead and puts the resulting token in the
body or a host-only cookie with `Secure`, `HttpOnly` and `SameSite=Lax`, as requested.

The RPC entry uses separate lists of permitted paths for live device sessions and configured
read-only tokens. RPC calls outside the applicable list get HTTP 403, so adding a procedure grants
neither credential access to it. A device session can act on its own screen and sign out. A
read-only token can read conversation pages and task lists or details. Deployment settings hold its
hash and govern its lifetime without a session row. The scope check applies to live device sessions,
so a browser with a stale token can enrol again. Some procedures demand more proof from a full
session, such as a passkey for an [approval](../policy/approvals.md).

## Writes and retries

For message sends and task controls, recheck inside the write transaction that the session is live.
A revoke can commit after the handler authenticates the request. For each successful send or task
control, store the result under the client-supplied ID. Return `CLIENT_ACTION_ID_REUSED` (HTTP 409)
when a retry fails to match the stored action. Store the sequence in the same transaction as the
message so a retry can return the sequence without sending twice. Match enrolment retries against
the normalized input. While the code is unexpired and the session remains unrevoked, a matching
retry rotates the token for that same session.

## Live streams

A client can start the page form of `live.follow` from the sequence returned by a conversation read
to catch writes that landed in between. The stream sends records for the requested thread and change
notices that tell the client what to read again. On reconnect, a valid last event ID takes
precedence over the requested cursor. Use the log head from before the session check to cap the
starting cursor, so a revoke that commits after the check stays in range, even when the client asks
to start ahead of the log. For a revoked session, the server returns HTTP 401 before opening a page
stream or sends `UNAUTHORIZED` when the stream reaches the revocation record.

Both forms of `live.follow` share a path, so the procedure must refuse the page form to a device
session. The device form finds the screen from the authenticated identity. While a device stream
stays open, nixie can refresh the device session's last-seen time. Full sessions rely on other calls
for ongoing activity.

## Browser resource and WebSocket routes

The server handles the computer's WebSocket beside the RPC router because the browser cannot add the
client header to the upgrade. The upgrade requires a one-use ticket and the matching live full
session cookie. If a failed upgrade uses up the ticket, retry with a fresh one. An open socket
closes on revocation or idle expiry. See [the assistant's computer](../connectors/computer.md).

When the devices feature is on, the API serves frames and their images by ticket before the RPC
header check. An unknown or replaced ticket gives HTTP 404. The same route group serves files from
approved public packages without credentials. Those files come from the stored list for the named
package version.
