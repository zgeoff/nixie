# The API

Every client reaches nixie through one API: the web client, the verify CLI and a script with a
bearer token all call the same procedures under `/rpc` on the server's HTTP port. The API is an oRPC
router built from a contract in its own package, which each release publishes to npm, so a client
gets type-checked calls and takes an API change with a version bump. Each procedure behind a session
checks the caller's token itself before it reads or writes.

A page follows one live stream, which carries the records of the thread on screen and names the
topics that changed, so a page learns of a change that a topic covers without polling. The host
commands call a second router on a Unix socket in the data directory, where the file system decides
who may call.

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
call every procedure except the few that answer only a device, and a device session belongs to a
screen that nixie drives, such as a wall display, and may call only the few procedures its screen
needs. A topic is one area of what a client shows, such as `tasks` or `memory`.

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

A call passes through checks that every call shares, before oRPC parses it, and then the procedure
checks its session itself. The shared checks can refuse a call with HTTP 403 and never accept one.

A device page's frames, images and approved package files answer before any shared check, because a
frame's opaque origin sends no cookie and no client header. A frame or an image answers by the
ticket in its path, and a package file, which holds only public npm code, needs no ticket.

Every other call needs a nonempty `x-nixie-client` header. A cross-site form can't send a custom
header, so this check stops a page on another site from calling with the user's cookie. A read-only
token then reaches only the procedures on the read-only list, and a live device session only those
on the device list. Each list names the paths it allows, so a procedure added later stays closed to
both until someone adds it. Add a procedure to the read-only list only when it writes no row. A
cookie of an ended device session counts as no session here, so its browser can still enrol again.

No middleware checks the session, so write the caller check first in each new procedure, and in each
answer that a feature that is off mounts in its place: a procedure without it serves anyone who
sends the header.

A call's token comes from the `Authorization: Bearer` header before the session cookie, because the
web client's server render forwards the browser's cookie as a bearer token.

The server stores only the SHA-256 of each token and looks a token up by its hash, so a stolen
database grants no session. A session is live until it is revoked or sits idle past the idle limit.
A call, or a device session's open device stream, moves the session's last seen time about once per
interval, so a busy client writes no row on most calls. A token of no live session gets
`UNAUTHORIZED` and an `identity.refused` record, at most one per interval for each session and one
per interval for all unknown tokens together, so a stranger who sends fresh random tokens can't
flood the log.

A read-only token is one whose SHA-256 the deployment config lists, and nixie never issues one. Its
calls write nothing, not even a last seen time or a refusal, and it never lapses, so revoke one by
removing its hash from the config.

Enrolment and the watch socket also skip the session check:

- Enrolment trades a one-use sign-in code for a session, as [devices, sign-in and passkeys](auth.md)
  describes.
- The watch socket, which streams a computer's desktop to the browser, is a WebSocket outside oRPC,
  because a browser's WebSocket can't send the client header. It opens only with a short-lived,
  one-use ticket that a full session minted, sent with that live session's cookie. The upgrade
  spends the ticket before it checks the session, so a failed attempt leaves no ticket to try again.
  A bearer token never counts, so a ticket copied out of the browser opens nothing. An open watch
  closes when its session is revoked or lapses.

## Client action IDs

Most calls that change state take a client action ID, a UUID the client makes. The server stores the
action's result under that ID with the caller, the procedure and a hash of the input. A retry that
matches all four, from a session still live, gets the stored result, even a refusal, whatever the
state is by then, and the same ID with any of the other three different gets
`CLIENT_ACTION_ID_REUSED` with status 409. So a client that lost an answer sends the same call again
with the same ID, and makes a new ID for a second action. A call that issues a credential, an
enrolment code or a session token, answers a retry with a fresh one, because the server keeps only
the hash of the first.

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

A page stream sends `opened` once it listens for commits, then each record of the thread on screen
in sequence order, and a `changed` event naming the topics that changed since the last one. Each
record arrives as the client shows it, after a forget or an expiry has removed what it should no
longer show.

A page stream starts after the last event ID when the client sends a valid one, else after the
sequence the client asks for, else at the head of the log, and never past the head. The server reads
the head before it checks the session, so a revoke that commits during the check lies past the head,
where the stream reads it. A stream ends with `UNAUTHORIZED` at the record that revokes its own
session, so even a page with no thread reads every revoke record. When you change where a stream
starts, keep both rules: a start past the head, or a head read after the check, lets a revoked
session keep its stream.

After its first check, a page stream ends only at a revoke record, so it outlives a session that
lapses at the idle limit. It moves no last seen time, so the session still lapses on time and its
next call is refused.

Topics are never stored. A `changed` event reaches only the streams open when the change commits, so
a client that reconnects must read every topic again. A long replay sends the waiting topics between
records, so a change during it need not wait for the replay to end.

The contract holds both the server's keepalive interval and the web client's idle limit. Keep the
idle limit a few keepalives long, so one lost keepalive never drops a healthy stream, and keep it so
across a release, because a tab open from before the release keeps its old idle limit. An open
stream never counts as the user being present for push notifications. Only a recent `sessions.shown`
call from any client counts, which a client sends while nixie is on screen.

## Record kinds and live topics

Each module that owns a record kind gives the topics that kind changes, and the server registers
every module's map with the log at start, beside the log's own. When a write transaction appends a
record, the log marks the topics of its kind, and the writer tells its subscribers, each open page
stream among them, once the transaction commits. A rollback drops its topics, so a client sees a
topic change only after a read can see the change.

Give every new record kind an entry, an empty list when it changes nothing a client shows, and a
test fails for a module's kind with no entry. A kind with two entries stops the server at start, so
each kind has one owner of its topics. A feature that is off registers none of its kinds, because it
writes none of their records.

A write that appends no record, such as a connection check that only updates a table, marks its
topics by hand inside its write transaction, so they join the same commit. A change that no write
makes, such as the model gateway's spending stop or a call that drops, publishes its topics as soon
as the server notices it.

Each topic in the contract is one of the web client's query-key roots, and a test makes every other
root either take a topic or join the list of roots that no topic follows. Add a topic to both
together, because a client reads again only the queries under the topics it is told about.

## Host commands

The host commands are the commands that the server's own program takes on the host to change a
running server, such as a reset, a memory edit or a passkey revoke. They call the host router over a
Unix socket at `run/control.sock` in the data directory, and the router implements the host contract
in the contract package.

The host router checks no session, no client header and no passkey, because only a process that can
open the socket file reaches it. The server creates the socket's folder with mode `0700`, and leaves
the mode of a folder that already exists alone. So keep the socket in a folder that only the
server's own user can open, and never expose the host router on a TCP port. Because only that user
reaches the socket, each host error keeps its full reason, even one the host contract doesn't
declare.

An export or a reset can run longer than Bun's idle timeout, so the socket has none.

## While nixie resets

A reset closes a gate in front of `/rpc`, the watch socket and the host router once its own checks
pass, waits for calls in flight to finish, and leaves the gate closed. From then until the server
restarts, every call through the gate gets a 503 with `nixie is resetting`. The two reset procedures
on the host router are outside the gate, so a reset can run while the gate is closed, and each
refuses while a reset of the other kind runs. A call counts as in flight only until its answer
starts, so an open live stream or watch socket never holds up a reset.
