# Sandboxes

nixie runs the assistant's model loops and isolated programs in sandboxes. The server gives a guest
its input and decides what to keep from its output. The imp runtime limits where the guest can
connect, and the server handles tool calls on a route tied to the sandbox. A guest program can exit
while its sandbox and files remain available to the next program.

```mermaid
flowchart LR
    Server["nixie server"] <-->|"program input and output"| Guest["Guest program"]
    Guest -->|"tool calls on guest loopback"| Forward["Reverse forward"]
    Forward -->|"Unix socket for the run"| Server
    Guest -->|"model request with placeholder"| Broker["imp broker"]
    Broker -->|"request with credential"| API["Model endpoint"]
```

A guest is a program that runs in a sandbox, which holds the guest's files and limits its access.
The server starts guests and manages sandboxes through the sandbox adapter. The release adapter uses
imp, a microVM runtime. The imp broker adds a credential only to requests that match a grant. A
guest can use the reverse forward or the broker only if its sandbox has that access.

Before you edit guest startup, access or cleanup, check what the sandbox kind allows. Trace how the
caller keeps or destroys the sandbox.

For what happens after a call reaches the host, see [tool calls](tool-calls.md). See
[outbound requests](outbound-requests.md) for the fetcher's address checks and
[the assistant's computer](computer.md) for desktop access. For how the server resumes a turn, see
[conversation turns](../core/conversation-turns.md).

## Sandbox access

When you add a guest, set its normal access in the sandbox kind rules. When you build a sandbox
spec, take the egress mode and the tool route from the kind. The adapter refuses an egress mode that
disagrees with the kind, an empty host allowlist, or a grant paired with public egress. Pair a host
allowlist with extra grants only if the kind explicitly allows both. Conversation and worker guests
reach their model endpoint through a grant and have closed egress for ordinary requests. For code
the assistant submits, nixie requests a fresh sandbox with closed egress, no grants and no tool
route.

The imp adapter creates a sandbox only if the runtime can enforce the sandbox's egress and exclude
the sandbox disk from runtime backups. Public egress also requires the deployment's host addresses.
The adapter checks the pinned digest when it adds an image. Release builds refuse the local process
adapter, which exercises the interface without isolation.

## The tool route

Bind each reverse forward to one sandbox. Choose the Unix socket on the server using the sandbox's
recorded owner so a guest cannot redirect a tool call by naming a different destination. A network
route to the host would expose other services at the same address, including the imp daemon.

The endpoint serves MCP at its tool path and requires a live bearer token. Keep token checks even
though the forward identifies the sandbox, because stopping a step revokes its token while the
sandbox can stay up. The adapter closes the forward when asked to put the sandbox to sleep. Check
the route after the runtime starts an exec because the runtime can put the sandbox to sleep and
close a forward opened before the exec arrives.

## The wire

The sandbox adapter's streaming interface uses stdin and stdout for length-prefixed messages. Write
diagnostics to stderr so they cannot break framing. The decoder rejects an oversized frame after
reading its header and before allocating its body, and the host stops the program if output framing
raises an error. Apply the frame size limit only to framed messages. For ordinary commands,
including the assistant's code, drain the raw output and cap how much the host retains.

Use the same framing for every guest program. Define the messages for each job in the caller and the
guest. For turns, the host accepts only input that uses capabilities the harness declares. The
harness is the program that runs the model loop. The Claude Code and Codex turn guests require a
valid opening request before they accept live input. The turn reader requires a turn-end or failure
frame even after a clean process exit. Accept a turn-end frame only if it includes a session point
for a resumable harness or omits the session point for a harness that cannot resume.

## Grants

Give the guest placeholders and keep the credential in the broker. Before it creates an imp, the
adapter checks that the named broker secret covers exactly the host in the grant. When nixie uses
the [model gateway](../policy/model-gateway.md) to count requests, point the secret at the gateway's
origin before creating the imp. The adapter binds the grant to the path for that sandbox and
profile. Keep the upstream and path checks together so a guest cannot use that grant to reach an
uncounted endpoint or another profile.

Record the start of an install before writing the broker secret so the adapter can find the secret
by name after an interruption. Store credential names without their values. During cleanup, consider
only the names nixie recorded. Keep names in the adapter's live specs and names for credentials the
host supplies for configured profiles. Keep names added through the current process because a runner
can cache a grant before a sandbox uses it. If sandbox creation fails, allow cleanup to remove those
grant names unless they are in a live spec or the host supplies the credentials for configured
profiles.

## What a stopped guest leaves

Put an imp to sleep to preserve its running state. For code runs, one-off workers, fetches and
renders, arrange to destroy the sandbox even if the program fails. When a fetch uses a sandbox, the
queue can return the result while it tries to destroy the sandbox. The next fetch waits for that
attempt to finish or time out. If the attempt fails, the queue requires a sweep before creating the
next sandbox. The server keeps any result it stored before destruction, such as a file copied out of
a code run.

Record sandbox creation before asking imp to create it and record destruction after removal. The
adapter can then look up the ID after a restart, even if creation or cleanup was interrupted. If imp
reports that the sandbox is gone, the adapter clears the sandbox's live row. If the imp fails the
grant check, the adapter reports the sandbox as retired. Keep retired imps visible for cleanup and
file copies. Copy files with adapter commands that need none of the guest's grants. Reuse a retained
sandbox only if its spec matches and the adapter still accepts it.

On restart, the server tries to remove sandboxes whose recorded owners no longer qualify to keep
them. When checking for outdated images, exempt retained conversation and desktop disks from the
image check so their callers can migrate them. When migrating a conversation session, copy the files
the harness names. Publish the transcript last so the guest cannot resume a partial copy. Keep any
existing transcript in the target because it can be newer than a source transcript that survived a
failed removal. If every session copy fails, the conversation module logs the failure and still
tries to remove the replaced sandboxes. The desktop keeps its source disk if the copy fails
verification. To clear a session while keeping its sandbox, ask the guest to remove its session
state and wait for a purge reply before recording completion.
