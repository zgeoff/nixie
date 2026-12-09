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

A guest program runs inside a sandbox, the environment that holds its files and limits its access.
The sandbox adapter gives the server a common interface for starting programs and managing
sandboxes. The release adapter uses imp, a microVM runtime. A grant lets the imp broker add a
credential to a request that matches the grant. The reverse forward and the broker in the diagram
apply when the sandbox has the corresponding access.

[Tool calls](tool-calls.md) covers dispatch after a call reaches the host.
[Outbound requests](outbound-requests.md) covers the fetcher's address checks, and
[The assistant's computer](computer.md) covers desktop access.
[Conversation turns](../core/conversation-turns.md) covers how the server resumes a turn.

## Sandbox access

When you add a guest, set its normal access in the sandbox kind rules in `modules/sandbox`. The spec
builder takes the egress mode and the tool route from the kind. The adapter refuses an egress mode
that disagrees with the kind, a host allowlist with no hosts, or a grant paired with public egress.
Kinds with host allowlists must admit extra grants before the adapter accepts that combination.
Conversation and worker guests have closed ordinary egress and reach their model endpoint through a
grant. For code the assistant submits, nixie requests a fresh sandbox with closed egress, no grants
and no tool route.

The imp adapter in `adapters/sandbox-imp` refuses to create a sandbox if the runtime cannot enforce
its egress or exclude its disk from runtime backups. Public egress also requires the deployment's
host addresses. The adapter checks the pinned digest when it adds an image. Release builds refuse
the local process adapter in `modules/sandbox/src/process`, which exercises the interface without
isolation.

## The tool route

Keep the route bound to the sandbox. The imp adapter opens the reverse forward for that imp, and the
server picks the Unix socket using the sandbox's recorded owner. The guest cannot pick a different
run by naming it in a request. A network route to the host would expose other services at the same
address, including the imp daemon.

The endpoint in `modules/tools` refuses requests without a live bearer token and serves MCP at its
tool path. Keep token checks even though the forward identifies the sandbox, because stopping a step
revokes its token while the sandbox can stay up. Explicit sleep closes the forward. Keep the route
check after the runtime starts an exec, because runtime idle sleep can end a forward opened before
the exec arrives.

## The wire

The sandbox adapter's streaming interface uses stdin and stdout for length-prefixed messages. Write
diagnostics to stderr so they cannot break framing. The decoder in `libs/wire` rejects an oversized
frame at its header, before allocating its body, and the host stops the program if output framing
throws. Keep this limit separate from ordinary command execution, including the assistant's code,
which drains raw output and caps what the host retains.

The wire shares framing across guest programs, while the caller and guest agree on the messages for
their job. For turns, the host refuses inputs that require a capability the harness, the program
that runs the model loop, does not declare. The turn guests in `guests/conversation` and
`guests/codex` require a valid opening request before they accept live input. The turn reader in
`modules/sessions` requires a turn end or a failure frame even after a clean process exit. For a
turn-end frame, the step requires a session point from a harness with a resumable session and
rejects one from a harness without one.

## Grants

Give the guest placeholders and keep the credential in the broker. Before it creates an imp, the
adapter checks that the named broker secret covers exactly the host in the grant. When nixie uses
the [model gateway](../policy/model-gateway.md) to count requests, the secret must already send to
the gateway's origin, and the adapter binds the grant to the path for that sandbox and profile. Keep
the upstream and path checks together so a guest cannot use that grant to reach an uncounted
endpoint or another profile.

The adapter records the start of an install before it writes the broker secret, so cleanup can find
a name left by an interrupted install. The records identify credentials without storing their
values. Cleanup looks for names the records attribute to nixie and protects names in the adapter's
live specs and configured host-held names. It also protects names added through the current process,
because a runner can cache a grant before a sandbox uses it. A failed create lifts that last
protection for its grant names, so cleanup can remove them if they are unheld.

## What a stopped guest leaves

Sleeping an imp preserves its running state. Code runs, one-off workers, fetches and renders use
disposable sandboxes, so their callers arrange destruction even when a program fails. When a fetch
gets a sandbox, the queue can reply while the next fetch waits for the destroy attempt to finish or
time out. If the queued destroy fails, the queue requires a sweep before creating the next sandbox.
A result the server has already stored, such as a file copied out of a code run, survives sandbox
destruction.

The adapter records creation before asking imp to create the sandbox and records destruction after
removal. That gives a restarted adapter an ID to look up even if creation or cleanup was
interrupted. If imp reports that the sandbox is gone, the adapter clears its live row. If the imp
fails the grant check, the adapter reports it as retired. Keep retired imps visible for cleanup and
file copy, which uses adapter commands without the guest's grants. When selecting a kept sandbox by
spec, require both a matching spec and a sandbox that the adapter still accepts for reuse.

The restart sweep in `apps/server/src/part` tries to remove sandboxes whose recorded owners no
longer qualify to keep them. When current images are listed, the sweep exempts kept conversation and
desktop disks from the image check so their callers can migrate them. When copying a conversation
session, copy the files named by the harness and publish the transcript last so the guest cannot
resume a partial copy. Keep a transcript already present in the target, because it can be newer than
a source left by failed removal. If every attempted session copy fails, the conversation logs the
failure and still tries to remove the replaced sandboxes. The desktop keeps its source disk if the
copy fails verification. When clearing a session in a held sandbox, the server asks the guest to
remove its session state and requires a purge reply before recording completion.
