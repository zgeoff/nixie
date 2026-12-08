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
needs. A topic is one area of what a client shows, such as `tasks` or `memory`, and each topic is
the root of the web client's query keys for that area.

[Devices, sign-in and passkeys](auth.md) owns how a session is made, ended and named, and how a
passkey proves the user is present. [The event log](../core/event-log.md) owns records and write
transactions. [The web client](web-client.md) owns what the client does with the stream.
[Feature switches](../platform/feature-switches.md) owns what a feature that is off answers, and
[releases](../platform/releases.md) owns how the contract package is published.

## The contract

The contract package, in `libs/contract/`, declares every procedure with the Zod schema of its input
and output and the errors it can answer. A procedure that the contract declares and the server
doesn't implement fails the type check. A client imports only the contract, never the server, so
declare in the contract every type a client needs to make or read a call.

Declare each error a procedure can answer in its error map, with its HTTP status, because a client
tells a refusal it can handle from a server fault by whether the error is a declared one. Every
procedure behind a session declares `UNAUTHORIZED` with status 401. While a switchable feature is
off, each of its procedures checks the session and then answers `FEATURE_OFF` with status 409,
naming the feature. `devices.setCapability` is the exception: a device page asks it before it has a
session, so with the devices feature off it answers `FEATURE_OFF` to anyone, and the page shows that
the feature is off.

Keep each procedure's path free of a `log` segment. Content blockers such as EasyPrivacy block
`/rpc/log/` on every domain, so a browser with one never reaches such a procedure. A test refuses a
new path with one, and leaves alone a path that the contract marks deprecated.

## How the contract changes between releases

A browser tab can run an older web client than the server, and a script pins the contract version it
was built against. So treat every change to an input, an output or an error as a change that a
client already in use will meet.

The contract package keeps `openapi.json`, the OpenAPI document that the contract generates, and a
test fails when the committed file differs from the contract. Rewrite it with
`bun run --cwd libs/contract openapi` whenever you change the contract. The breaking-change check
compares that file at a pull request's head with the file at its base, with every description,
summary and example removed, so reworded text is no change. Any other difference fails the check
until the pull request's title marks a breaking change with `!` before the colon, and the release's
changelog then lists the change under breaking changes.

The check sees only that the shape changed. It can't tell an added optional field from a removed
one, so a change that keeps old clients working still needs the `!`, and keeping them working is the
author's job. To retire a procedure, mark it deprecated and keep serving it until no supported
client calls it. To change a shape that clients send or that stored records hold, accept the old
shape beside the new one, as the schedule schema still accepts the shape from before repeats.

The host contract is not in `openapi.json`, so the check never sees it. The host commands run from
the same build as the server, so a change to the host contract reaches both sides in one release.

## How a call is authenticated

A call passes through checks that every call shares, before oRPC parses it, and then the procedure
checks its session itself. The shared checks can refuse a call with HTTP 403 and never accept one.

A device page's frames, images and approved package files answer before any shared check, because
the frame's opaque origin sends no cookie and no client header. A frame or an image answers by the
ticket in its path, and a package file, which holds only public npm code, needs no ticket. Only the
devices feature serves these paths.

Every other call needs a nonempty `x-nixie-client` header. A cross-site form can't send a custom
header, so this check stops a page on another site from calling with the user's cookie. A read-only
token then reaches only the procedures on the read-only list, and a live device session only those
on the device list. Each list names the paths it allows, so a procedure added later stays closed to
both until someone adds it. Add a procedure to the read-only list only when it writes no row. A
cookie of an ended device session counts as no session here, so its browser can still enrol again.

Each procedure behind a session runs the caller check before any protected work, and no middleware
does it for the procedure. So write that check first in each new procedure, and in each answer that
a feature that is off mounts in its place: a procedure without it serves anyone who sends the
header. The page stream reads the log head before its check, for the reason in
[the live stream](#the-live-stream).

The token comes from the `Authorization: Bearer` header, or from the session cookie when no bearer
token comes. The bearer token wins because the web client's server render forwards the browser's
cookie as a bearer token.

The server stores only the SHA-256 of each token and looks a token up by its hash, so a stolen
database grants no session. A session is live until it is revoked or sits idle past the idle limit.
A call, or a device session's open device stream, moves the session's last seen time, about once per
interval, so a busy client writes no row on most calls. A token of no live session gets
`UNAUTHORIZED` and writes an `identity.refused` record, at most one per interval for each session,
and one per interval for every unknown token together, so a stranger who sends fresh random tokens
can't flood the log.

A read-only token is a token whose SHA-256 the deployment config lists. nixie never issues one, and
no row holds it. Its calls write nothing, not even a last seen time or a refusal, and the token
never lapses. To revoke one, remove its hash from the config.

Enrolment and the watch socket also skip the session check:

- Enrolment trades a one-use sign-in code for a session, as [devices, sign-in and passkeys](auth.md)
  describes.
- The watch socket, which streams a computer's desktop to the browser, is a WebSocket outside oRPC,
  because a browser's WebSocket can't send the client header. It opens only with a short-lived,
  one-use ticket that a full session minted, sent with the cookie of that same session, still live.
  The upgrade spends the ticket before it checks the session, so a failed attempt leaves no ticket
  to try again. A bearer token never counts, so a ticket copied out of the browser opens nothing. An
  open watch closes when its session is revoked or lapses.

A passkey, which some procedures need on top of the session, is a check inside the procedure.

## Client action IDs

Most calls that change state take a client action ID, a UUID the client makes. The server stores the
action's result under that ID with the caller, the procedure and a hash of the input. A retry with
the same ID, caller, procedure and input, from a session still live, gets the stored result, a
refusal the action returned included, whatever the state is by then. The same ID with any of those
different gets `CLIENT_ACTION_ID_REUSED` with status 409. So a client that lost an answer sends the
same call again with the same ID, and makes a new ID for a second action. The calls that issue a
credential, an enrolment code or a session token, answer a retry with a fresh one, because the
server keeps only the hash of the first.

The shared action helper writes the ID's row before it runs the action and the result after, so a
row with no result is an action that stored no result, though its effects may have landed, and a
retry runs it again with a flag that says so. Make each such action safe to run a second time after
a crash part-way: read what the first try left before you write. When an action writes records,
store its result in the same write transaction, so the two commit together. Two tries of one ID that
overlap run one after the other, and the second reads the first's result when one was stored. A
memory change writes its row only in the change's own transaction, so it leaves no row without a
result.

Leave a lasting secret, such as an OAuth client secret, out of the input hash, because its stored
hash would confirm a guess at it. Hash free text only beside a value nobody can guess, because a
hash of free text alone confirms a guess at the text. Enrolment is the exception that hashes a
secret: it hashes the sign-in code with the device name, because the code is short-lived.

## The live stream

A client follows nixie through `live.follow`, in a page form or a device form. The device form
streams what a device's screen shows. The input schemas are strict objects, so a call can't mix the
two forms, and a device session that asks for the page form gets `FORBIDDEN`.

A page stream sends `opened` once it listens for commits, then each record of the thread on screen
in sequence order, and a `changed` event naming the topics that changed since the last one. A page
with no thread gets no `record` events. Each record arrives as the client shows it, after a forget
or an expiry has removed what it should no longer show.

A page stream starts after the last event ID when the client sends a valid one, else after the
sequence the client asks for, else at the head of the log, and never past the head. The server reads
the head before it checks the session, so a revoke that commits during the check lies past the head,
where the stream reads it. A stream ends with `UNAUTHORIZED` at the record that revokes its own
session, and a page with no thread still reads every revoke record for this reason. Keep both rules
when you change where a stream starts: a start past the head, or a head read after the check, lets a
revoked session keep its stream.

A page stream does not end when its session lapses at the idle limit, because after its first check
it ends only at a revoke record. An open page stream moves no last seen time, so the session still
lapses on time and its next call is refused.

Topics are never stored. A `changed` event reaches only the streams open when the change commits, so
a client that reconnects can't learn what changed while it was away, and must read every topic
again. A replay of many records sends the waiting topics between records, so a change during a long
replay need not wait for the replay to end.

The contract holds both the server's keepalive interval and the web client's idle limit. Keep the
idle limit a few keepalives long, so one lost keepalive never drops a healthy stream, and keep it so
across a release, because a tab open from before the release keeps its old idle limit. An open
stream never counts as the user being present for push notifications. Only a recent `sessions.shown`
call counts, from any client, which the client sends while nixie is on screen, so an open stream
alone never holds back a push.

## Record kinds and live topics

Each module that owns a record kind gives the topics that kind changes, and the server registers
every module's map with the log when it starts, beside the map the log registers for its own kinds.
When a write transaction appends a record, the log marks the topics of its kind, and the writer
tells its subscribers, each open page stream among them, once the transaction commits. A rollback
drops its topics, so a client sees a topic change only after a read can see the change.

Give every new record kind an entry, an empty list when it changes nothing a client shows. A test
fails for a module's declared kind with no entry, and leaves out the log's own kinds and the
`nixie.` kinds. A kind with two entries stops the server at start, so each kind has one owner of its
topics. A feature that is off registers none of its kinds, because it writes none of their records.

A write that appends no record, such as a connection check that only updates a table, marks its
topics by hand inside its write transaction, and they join the same commit. A change that no write
makes, such as the model gateway's spending stop or a call that drops, publishes its topics as soon
as the server notices it, which for the spending stop is at its next poll.

Each topic in the contract is one of the web client's query-key roots, and a test makes every other
root either take a topic or join the list of roots that no topic follows. Add a topic to both
together, because a client reads again only the queries under the topics it is told about.

## Host commands

The host commands are the commands that the server's own program takes on the host to change a
running server, such as a reset, a memory edit or a passkey revoke. They call the host router over a
Unix socket at `run/control.sock` in the data directory, and the router implements the host contract
that the contract package holds beside the API's.

The host router checks no session, no client header and no passkey. Only a process that can open the
socket file reaches it, so the file system is the whole check. The server makes the socket's folder
with mode `0700` when it creates the folder, and leaves the mode of a folder that exists alone. Keep
the socket in a folder that only the server's own user can open, and never expose the host router on
a TCP port. Because only that user reaches the socket, each host error keeps its full reason. A
thrown error whose code the host contract doesn't declare answers 500 with its message, and an oRPC
error passes through as it is.

An export or a reset can run longer than Bun's idle timeout, so the socket has none.

## While nixie resets

A reset closes a gate in front of `/rpc`, the watch socket and the host router once its own checks
pass, waits for calls in flight to finish, and leaves the gate closed. From then until the server
restarts, every call through the gate gets a 503 with `nixie is resetting`. The two reset procedures
on the host router are outside the gate, so a reset can run while the gate is closed, and each
refuses while a reset of the other kind runs. A call counts as in flight only until its answer
starts, so an open live stream or watch socket never holds up a reset.
