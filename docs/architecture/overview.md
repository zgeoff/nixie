# nixie architecture

nixie records work on the server so the user can see what happened and the server can recover after
a restart. The assistant uses a sandbox and asks the server to run tools. The server decides what
the assistant can do and answers the user's client from the records it keeps.

```mermaid
flowchart LR
    User["The user"] -->|message| API["API"]
    API -->|accepted input| Inbox["Task inbox"]
    Inbox --> Runner["Task runner"]
    Runner -->|turn| Guest["Assistant in a sandbox"]
    Guest -->|tool request| Tools["Host tools and policy"]
    Tools -->|result or pending work| Guest
    Tools -->|call records| Log["Event log"]
    Guest -->|reply| Runner
    Runner -->|turn records| Log
    Log -->|visible records and changes| Client["Web client"]
```

A task is a piece of work the server keeps across restarts. Its inbox holds messages and events for
the runner. A turn is one invocation of the assistant on a thread, such as the ongoing conversation.
The event log is the server's ordered record of what happened.

Start in `apps/server/src/part/` to see where the server joins the parts.
[Code layout](./code-layout.md) describes the package boundaries.

## From a message to a reply

When the user sends a chat message, the [API](./channels/api.md) acknowledges the stored input, so
the request can return before the [conversation turn](./core/conversation-turns.md) starts. A
matching retry can recover that acknowledgement without queuing the message again. The
[web client](./channels/web-client.md) follows committed records by sequence, so it can catch up on
a reply after reconnecting.

[Triggers](./core/triggers.md) can start or wake work while the browser is closed.
[Voice calls](./channels/calls.md) can start a turn when speech is handed off, and arrivals from
[texts](./connectors/texts.md), [Gmail](./connectors/google.md), and the
[assistant's mailbox](./connectors/mailbox.md) can wake work through configured rules.

Keep waits in [task state](./core/tasks.md) so the server can resume work without keeping the
process that ran the last step. The runner must still hold its claim when it commits a step, so a
replaced runner cannot commit over it. An [action](./core/actions.md) can reach an outside service
before nixie records the outcome. If a crash leaves that outcome uncertain, keep it unknown until
there is a safe basis to settle it or send it again.

## Server, sandboxes, and services

```mermaid
flowchart LR
    Browser["Browser"] --> Origin["Shared web origin"]
    Origin --> Web["Web server"]
    Origin --> Server["nixie server"]
    Web -->|API| Server
    Server -->|outbound control and tool relay| Imp["imp host and credential broker"]
    Imp <-->|guest wire and grants| Guest["Guest microVMs"]
    Imp -->|direct model route| Provider["Model provider"]
    Imp -.->|gateway model route| Gateway["Model gateway"]
    Gateway --> Provider
    Server -.->|spend control| Gateway
    Server -->|connector calls| Services["Outside services"]
    Server -.->|staged snapshots| Backup["Backup job"]
    Backup --> Restic["Restic repositories"]
```

Compose and Kubernetes put the web server and API behind one origin so the browser can use the same
session. Scale the web server independently of the database writer. Keep the writer on local storage
because its lock protects processes on one host. See [deployment](./platform/deployment.md).

Keep the [sandbox](./connectors/sandboxes.md) tool route tied to its guest so the server can apply
the permissions for that work. The test build can use local processes in place of microVMs. The
server steers the [assistant's computer](./connectors/computer.md) and supervised
[coding sessions](./connectors/coding.md) through separate interfaces, so a change to the
conversation guest cannot stand in for a change to either.

## Records, keys, and definitions

The server keeps the [event log](./core/event-log.md) in `nixie.db`. Messages, task and action
state, approvals, and account metadata share the writer. A projection is a table derived from
records. For projections maintained on append, keep the record and the projection update in the same
transaction so readers see one committed change. See [the database](./core/database.md).

The server can leave ciphertext in the log when it deletes the key from `keys.db`. When changing
where the assistant's context is stored, account for that copy in
[forgetting](./core/forgetting.md). A sandbox can hold session state. The
[backup job](./platform/backups.md) publishes eligible staged snapshots of both databases to
separate repositories and still has to remove older key snapshots after the server deletes a key
from the live database.

The server records the [definitions](./core/definitions.md) it puts in force. It keeps
[memory](./core/memory.md) as facts with optional evidence.

## Authority, credentials, and spending

[Sign-in](./channels/auth.md) gives a client its own scope. The server checks that scope on writes
and ends a live feed if the session is revoked. When the host checks a tool call against
[policy](./policy/decision-point.md), it considers the caller's scope, the tool's effects, and the
user's [rules](./policy/rules.md). The client reads the
[tool call record](./connectors/tool-calls.md). Bind an [approval](./policy/approvals.md) to the
operation the user saw and recheck policy before attempting a queued call that has stored policy
inputs, since rules can change while work waits.

Resolve [connections](./connectors/connections.md) at the point of use so a call respects a
disconnection. Bind [credentials](./connectors/credentials.md) to the intended service and keep
their values out of the assistant's input. An [MCP tool](./connectors/mcp.md) can change at its
server while nixie holds an older declaration, so keep calls bound to the pinned declaration. Carry
the checked address through to the connection for
[public web requests](./connectors/outbound-requests.md) so a later DNS answer cannot redirect the
request.

The [model gateway](./policy/model-gateway.md) keeps its usage counters and plan logins outside
nixie's database, so the server consults it for limits on gateway routes. A deployment that calls
the provider directly can account for turns using profile prices. Preserve
[turn charges](./policy/spending.md) when changing an exit path, including when a turn completes
without a reply.

## Features and releases

Use the server's [feature switches](./platform/feature-switches.md) to decide which tools,
background work, and client controls to expose. When a feature goes off, the database can still hold
records from when it was on. An older [release](./platform/releases.md) can refuse a database whose
reader version it cannot support, so a rollback depends on the database as well as the release
image.
