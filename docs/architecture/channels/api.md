# The API

Every client calls nixie's procedures through one API: the web client, the verify CLI and a script
with a bearer token all call the same procedures under `/rpc` on the server's HTTP port. The API is
an oRPC router built from a contract in its own package, which each release publishes to npm, so a
client gets type-checked calls and takes an API change with a version bump. Each procedure behind a
session checks the caller's token itself before it reads or writes.

A page follows one live stream, which carries the records of the thread on screen and names the
topics that changed, so while the stream is open a page learns of a change that a topic covers
without polling. The host commands call a second router on a Unix socket in the data directory,
where the file system decides who may call.

```mermaid
flowchart LR
  web[web client] -->|/rpc| gate[reset gate]
  script[bearer-token client] -->|/rpc| gate
  gate --> checks[shared checks]
  checks --> router[API router]
  router --> log[(event log)]
  log -->|commits and topics| stream[live stream]
  stream -->|records and changed topics| web
  web -->|WebSocket with a ticket| gate
  gate --> watch[watch socket]
  cli[host commands] -->|Unix socket| host[host router]
  host -->|all but the two resets| hostgate[reset gate]
  hostgate --> log
```

A session is the right to call the API from one device, held as a random token. A full session may
call every procedure, though the ones a device's screen calls answer it only once it registered a
device. A device session belongs to a screen that nixie drives, such as a wall display, and may call
only the few procedures its screen needs. A topic is one area of what a client shows, such as
`tasks` or `memory`.

[Devices, sign-in and passkeys](auth.md) owns how a session is made, ended and named, and how a
passkey proves the user is present. [The event log](../core/event-log.md) owns records and write
transactions. [The web client](web-client.md) owns what the client does with the stream.
[Feature switches](../platform/feature-switches.md) owns what a feature that is off answers, and
[releases](../platform/releases.md) owns how the contract package is published.

## The contract

The contract package, in `libs/contract/`, declares every procedure with the Zod schemas of its
input and output and the errors it can answer. A client imports only the contract, never the server,
so declare in the contract every type a client needs to make or read a call.

Declare each error a procedure can answer, with its HTTP status, because a client tells a refusal it
can handle from a server fault by whether the error is declared. Every procedure behind a session
declares `UNAUTHORIZED` with status 401. While a switchable feature is off, each of its procedures
checks the session and then answers `FEATURE_OFF` with status 409. The one exception is the call in
which a device page sets its screen capability: the page makes it before it has a session, so with
the devices feature off it answers `FEATURE_OFF` to anyone, and the page shows that the feature is
off.

Keep each procedure's path free of a `log` segment, because content blockers such as EasyPrivacy
block `/rpc/log/` on every domain. A test refuses a new path with one, and leaves alone a path that
the contract marks deprecated.

## How the contract changes between releases

A browser tab can run an older web client than the server, and a script pins the contract version it
was built against, so every change to an input, an output or an error meets a client already in use.

The contract package commits `openapi.json`, the OpenAPI document the contract generates, and a test
fails when the two differ, so rewrite it with `bun run --cwd libs/contract openapi` whenever you
change the contract. The breaking-change check compares that file at a pull request's head with the
file at its base, ignoring descriptions, summaries and examples. Any other difference fails the
check until the pull request's title marks a breaking change with `!` before the colon, which lists
the change under breaking changes in the release's changelog.

The check can't tell an added optional field from a removed one, so a change that keeps old clients
working still needs the `!`, and keeping them working is the author's job. To retire a procedure,
mark it deprecated and keep serving it until no supported client calls it. To change a shape that
clients send or that stored records hold, accept the old shape beside the new one, as the schedule
schema still accepts the shape from before repeats.

The check never sees the host contract, and needs no such guard: the host commands run from the same
build as the server, so a change to the host contract reaches both sides in one release.

## How a call is authenticated

A call passes through shared checks before oRPC parses it, and then the procedure checks its session
itself. The shared checks can refuse a call with HTTP 403 and never accept one.

With the devices feature on, a device page's frames, images and approved package files answer before
any shared check, because a frame's opaque origin sends no cookie and no client header.
[Device sessions](auth.md#device-sessions) owns how they answer.

Every other call needs a nonempty `x-nixie-client` header. A cross-site form can't send a custom
header, so this check stops a page on another site from calling with the user's cookie. A read-only
token then reaches only the procedures on the read-only list, and a live device session only those
on the device list. Each list names the paths it allows, so a procedure added later stays closed to
both until someone adds it. Add a procedure to the read-only list only when it writes no row. A
cookie of an ended device session counts as no session here, so its browser can still enrol again.

No middleware checks the session, so give each new procedure a caller check that runs before it
writes or answers, and give one to each answer that a feature that is off mounts in its place,
except the device page's capability call that [the contract](#the-contract) names. A procedure
without it serves anyone who sends the header.

A call's token comes from the `Authorization: Bearer` header before the session cookie, because the
web client's server render forwards the browser's cookie as a bearer token.

[Sessions](auth.md#sessions) owns how the server stores a token, when a session lapses, which
refusals it records, and what a read-only token is.

Enrolment needs no session, and the watch socket checks its session outside oRPC:

- Enrolment trades a sign-in code for one session, as [devices, sign-in and passkeys](auth.md)
  describes.
- The watch socket, which streams a computer's desktop to the browser, is a WebSocket outside oRPC,
  because a browser's WebSocket can't send the client header. It opens only with a short-lived,
  one-use ticket that a full session minted, sent with that live session's cookie. The upgrade
  spends the ticket before it checks the session, so an upgrade that fails the session check leaves
  no ticket to try again. A bearer token never counts, so a ticket copied out of the browser opens
  nothing. An open watch closes when its session is revoked or lapses.

## Client action IDs

Most calls that change state take a client action ID, a UUID the client makes. The server stores the
action's result under that ID with the caller, the procedure and a hash of the input. A retry that
matches all four, from a session still live, never applies the action twice, and gets the stored
result, even a refusal, where the procedure keeps one. The same ID with a different caller,
procedure or input hash gets `CLIENT_ACTION_ID_REUSED` with status 409. So a client that lost an
answer sends the same call again with the same ID, and makes a new ID for a second action. A call
that issues a credential, an enrolment code or a session token, answers a retry with a fresh one in
place of the first, while the first could still be used, because the server keeps only the hash of
the first.

The shared action code writes the ID's row before the action runs and the result after, so a row
with no result means the action's effects may have landed without a result, and a retry runs it
again with a flag that says so. Make each such action safe to run a second time after a crash
part-way: read what the first try left before you write. When an action writes records, store its
result in the same write transaction, so the two commit together. Two tries of one ID that overlap
run one after the other, and the second reads the first's result when one was stored. A memory
change writes its row only in its own transaction, so it leaves no row without a result.

Leave a lasting secret, such as an OAuth client secret, out of the input hash, because its stored
hash would confirm a guess at it. For the same reason, hash free text only beside a value nobody can
guess. Enrolment hashes the sign-in code with the device name, because the code is short-lived.

## The live stream

A client follows nixie through `live.follow`, in a page form or a device form. The device form
streams what a device's screen shows. The input schemas are strict objects, so a call can't mix the
two forms, and a device session that asks for the page form gets `FORBIDDEN`.

A page stream can carry three events: `opened`, once it listens for commits; the records of the
thread on screen, in sequence order and as the client shows them, after a forget or an expiry has
removed what the client should no longer show; and `changed`, which names the topics that changed.

A page stream starts after the last event ID when the client sends a valid one, else after the
sequence the client asks for, else at the head of the log, and never past the head. The server reads
the head before it checks the session, so a revoke that commits during the check lies past the head,
where the stream reads it. A stream ends with `UNAUTHORIZED` at the record that revokes its own
session, so even a page with no thread reads every revoke record. When you change where a stream
starts, keep both rules: a start past the head, or a head read after the check, lets a revoked
session keep its stream.

After its first check, a page stream checks its session again only at a revoke record, so it
outlives a session that lapses at the idle limit. It moves no last seen time, so the session still
lapses on time and its next call is refused.

Topics are never stored. A `changed` event reaches only the streams open when the change commits, so
a client that reconnects must read every topic again. A long replay sends the waiting topics between
records, so a change during it need not wait for the replay to end.

The contract holds both the server's keepalive interval and the web client's idle limit. Keep the
idle limit a few keepalives long, so one lost keepalive never drops a healthy stream, and keep it so
across a release, because a tab open from before the release keeps its old idle limit. An open
stream never counts as the user being present for push notifications. Only a recent `sessions.shown`
call from any client counts, which a client sends while nixie is on screen.

## Record kinds and live topics

Each module that owns a record kind gives the topics that kind changes.
[Waking readers](../core/event-log.md#waking-readers) owns how the server registers those maps and
when the log publishes a topic to each open page stream.

Give every new record kind an entry, an empty list when it changes nothing a client shows, and a
test fails for a module's kind with no entry, except a kind under `nixie.`. A kind with two entries
stops the server at start, so each kind has one owner of its topics. A feature that is off registers
none of its kinds, because it writes none of their records.

Each topic in the contract is one of the web client's query-key roots, and a test makes every other
root of the contract either take a topic or join the list of roots that no topic follows. Add a
topic to both together, because a client reads again only the queries under the topics it is told
about.

## Host commands

The host commands are the commands that the server's own program takes on the host to change a
running server, such as a reset, a memory edit or a passkey revoke. They call the host router over a
Unix socket at `run/control.sock` in the data directory, and the router implements the host contract
in the contract package.

The host router checks no session, no client header and no passkey, because only a process that can
open the socket file reaches it. The server creates a missing socket folder with mode `0700` and
never changes the mode of one that exists, so the folder's actual permissions decide who reaches the
socket. Keep the socket in a folder that only the server's own user can open, and never expose the
host router on a TCP port. Because only that user reaches the socket, each host error keeps its
message, and one the host contract doesn't declare answers as `INTERNAL_SERVER_ERROR`.

An export or a reset can run longer than Bun's idle timeout, so the socket has none.

## While nixie resets

A reset closes a gate in front of `/rpc`, the watch socket and the host router once its own checks
pass, waits for calls in flight to finish, and leaves the gate closed. From then until the server
restarts, every call through the gate is refused with `nixie is resetting`: HTTP 503 on the HTTP
port, and `SERVICE_UNAVAILABLE` on the host router. The two reset procedures on the host router are
outside the gate, so a reset can run while the gate is closed, and each refuses once a reset of the
other kind has started, until the server restarts. A call counts as in flight only until its answer
starts, so an open live stream or watch socket never holds up a reset.
