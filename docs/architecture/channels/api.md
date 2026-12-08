# Client API

Clients use the API to read conversations and task state, send messages and answer approvals.
Clients and the server share a contract for those calls, including the failures a client can handle.
The server checks the caller's credential and scope separately from the contract. A device paired as
a screen can follow its own display. The server denies that device access to conversations.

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
token from enrolment. The server uses the session's scope to limit what the client can do with that
token.

Before you change a client API call, live stream or browser route, trace the request from the HTTP
entry to its handler. For RPC calls, read the shared contract and check which credentials and scopes
the server accepts.

For pairing and revocation, see [sign-in and passkeys](./auth.md). For how the browser keeps its
view current, see [the web client](./web-client.md).

## The shared contract

Clients call oRPC under `/rpc` using types from the shared contract package. When a call's shape
changes, update the package's oRPC contract and Zod schemas. The server mounts the router that
implements the contract. A test checks that the committed OpenAPI document matches the contract. CI
treats changes to the generated API shape as breaking, including added procedures.

Declare `UNAUTHORIZED` in the contract so the client can handle that failure. Check the caller's
credential in each handler that requires one. Keep a procedure in the contract when a feature switch
replaces its handler with a typed `FEATURE_OFF` refusal. The server uses a separate contract and
router for host commands and controls access through the local control socket.

When a procedure refuses a call, the API answers with the HTTP status for the error's code from
`ERROR_STATUS_MAP` in the contract package, and the host control socket answers from the same table.
Give the table a status for each code the contract declares, or a test fails. When a procedure fails
with an error that has no declared code, the API answers `INTERNAL_SERVER_ERROR` with HTTP 500. For
an oRPC error whose code the table lacks, the API answers 500 and keeps the code. A call with a
method other than POST, PUT, PATCH or DELETE gets `METHOD_NOT_SUPPORTED` with 405 and runs no
procedure. A call without the client header gets a plain-text 403 with no error code, because the
API refuses it before any procedure runs.

## Credentials and scope

Before checking a token, the RPC entry returns HTTP 403 for procedure calls without a nonempty
`x-nixie-client` header. The server requires the header to block cross-site form submissions and
checks credentials separately. The server prefers the `Bearer <token>` authorization value to the
`nixie_session` cookie, even if the bearer token fails verification. When the server renders a page,
it forwards the browser's cookie as a bearer token to act with the caller's authority. An unmatched
request that passes the entry checks gets HTTP 404. During a server reset the HTTP entry can return
HTTP 503 before dispatch.

Nixie verifies an enrolled session by looking up its token hash and checking revocation and idle
expiry. The handler returns `UNAUTHORIZED` (HTTP 401) if verification fails. Nixie limits how often
it records failed token checks, grouping unknown tokens under one ID and expired or revoked sessions
under their own IDs. Nixie skips that write when the request has no token and can refresh the
session's last-seen time when verification succeeds. To enrol, the client sends a code and chooses
whether to receive the token in the body or in a host-only cookie with `Secure`, `HttpOnly` and
`SameSite=Lax`. Nixie checks the code before it returns the token.

The RPC entry uses separate lists of permitted paths for live device sessions and configured
read-only tokens. RPC calls outside the applicable list get HTTP 403. To grant either kind of
credential access to a new procedure, add its path to the corresponding list. A device session can
act on its own screen and sign out. A client with a read-only token can read conversation pages and
task lists or details. Configure the token's hash and lifetime in the deployment settings. Nixie
keeps no session row for the token. A browser with a stale device token can enrol again because the
RPC entry applies the device scope check only to live sessions. For some procedures, the server
requires extra proof from a full session, such as a passkey for an
[approval](../policy/approvals.md).

## Writes and retries

For message sends and task controls, recheck inside the write transaction that the session is live.
A revocation can commit after the handler authenticates the request. For each successful send or
task control, store the result under the client-supplied ID. Return `CLIENT_ACTION_ID_REUSED`
(HTTP 409) when a retry fails to match the stored action. Store the sequence in the same transaction
as the message so a retry can return the sequence without sending twice. Match enrolment retries
against the normalized input. While the code is unexpired and the session remains unrevoked, a
matching retry rotates the token for that same session.

## Live streams

To catch writes between reading a conversation and opening its stream, start the page form of
`live.follow` at the sequence returned by the read. The server streams records for the requested
thread and sends change notices for data the client needs to read again. On reconnect, a valid last
event ID takes precedence over the requested cursor. Use the log head from before the session check
to cap the starting cursor, so a revocation that commits after the check stays in range even when
the client asks to start ahead of the log. For a revoked session, the server returns HTTP 401 before
opening a page stream or sends `UNAUTHORIZED` when the stream reaches the revocation record.

When a device session calls `live.follow`, refuse the page form in the handler because both forms
share a path. For the device form, resolve the screen from the authenticated identity. While a
device stream stays open, nixie can refresh the device session's last-seen time. Clients with full
sessions rely on other calls to keep their sessions active.

## Browser resource and WebSocket routes

The server handles the computer's WebSocket beside the RPC router because the browser cannot add the
client header to the upgrade. To open the socket, send a one-use ticket and the matching live full
session cookie. If a failed upgrade uses up the ticket, retry with a fresh one. The server closes
the socket on revocation or idle expiry. See [the assistant's computer](../connectors/computer.md).

When the devices feature is on, the API serves frames and their images by ticket before the RPC
header check. The server returns HTTP 404 for an unknown or replaced ticket. On the same routes, a
client can fetch files from installed public packages without credentials. The server serves files
from the stored list for the named package version. A package reaches that list through
`device.add_package`, which installs one exact version, never a range or a tag, and stores the files
only when the tarball matches the integrity hash that the registry lists. The call asks unless an
allow rule covers the install, as one in the starter rules does.
