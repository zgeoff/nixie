# nixie architecture

nixie records work on the server so the user can see what happened and the server can recover after
a restart. The assistant uses a sandbox and asks the server to run tools. The server decides what
the assistant can do and uses its records to answer client requests.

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

Start at the server's wiring and trace what your change touches. Check package boundaries in
[Code layout](./code-layout.md), then read the linked subsystem docs for rules to preserve.

## From a message to a reply

When the user sends a chat message, the [API](./channels/api.md) acknowledges the stored input
without waiting for the [conversation turn](./core/conversation-turns.md) to start. If the client
retries with matching input, it can recover the acknowledgement without queuing the message again.
The [web client](./channels/web-client.md) follows committed records by sequence, so it can catch up
on a reply after reconnecting.

[Triggers](./core/triggers.md) can start or wake work while the browser is closed. During a
[voice call](./channels/calls.md), the server can start a turn when the speech layer passes a
request to the assistant. The server can wake work through configured rules when a message arrives
by [text](./connectors/texts.md), in [Gmail](./connectors/google.md), or in the
[assistant's mailbox](./connectors/mailbox.md).

Keep waits in [task state](./core/tasks.md) so the server can resume work without keeping the
process that ran the last step. At step commit, check that the runner still holds its claim so a
replaced runner cannot commit. An [action](./core/actions.md) can reach an outside service before
nixie records the outcome. If a crash leaves the outcome uncertain, keep it unknown until the server
can confirm the outcome or retry the action safely.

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

On Compose and Kubernetes, serve the web server and API from one origin so the browser can use the
same session. Scale the web server independently of the database writer. Keep the writer on local
storage because its lock protects processes on one host. See [deployment](./platform/deployment.md).

Keep the [sandbox](./connectors/sandboxes.md) tool route tied to its guest so the server can apply
the permissions for that work. The test build can use local processes in place of microVMs. To
change how the server steers the [assistant's computer](./connectors/computer.md) or supervised
[coding sessions](./connectors/coding.md), use the server interface for that work. The server keeps
both interfaces separate from the conversation guest.

## Records, keys, and definitions

The server keeps the [event log](./core/event-log.md) in its main database. Messages, task and
action state, approvals, and account metadata share the writer. A projection is a table derived from
records. For projections maintained on append, keep the record and the projection update in the same
transaction so readers see one committed change. See [the database](./core/database.md).

The server can leave ciphertext in the log when it deletes the key from the key store. When changing
where the assistant's context is stored, account for that copy in
[forgetting](./core/forgetting.md). A sandbox can hold session state. The
[backup job](./platform/backups.md) publishes eligible staged snapshots of both databases to
separate repositories. When the server deletes a key from the live database, have the job remove
older key snapshots from the backup repository too.

The server records the [definitions](./core/definitions.md) it puts in force. It keeps
[memory](./core/memory.md) as facts with optional evidence.

## Authority, credentials, and spending

The server grants each client its own scope at [sign-in](./channels/auth.md). It checks that scope
on writes and ends a live feed when it revokes the session. When the host checks a tool call against
[policy](./policy/decision-point.md), it considers the caller's scope, the tool's effects, and the
user's [rules](./policy/rules.md). The client reads the
[tool call record](./connectors/tool-calls.md). Bind an [approval](./policy/approvals.md) to the
operation the user saw. Before attempting a queued call with stored policy inputs, recheck policy
because rules can change while work waits.

Resolve [connections](./connectors/connections.md) at the point of use so a call respects a
disconnection. Bind [credentials](./connectors/credentials.md) to the intended service and keep
their values out of the assistant's input. Keep [MCP tool](./connectors/mcp.md) calls bound to the
pinned declaration because the tool can change at its server. Connect to the checked address for
[public web requests](./connectors/outbound-requests.md) so a later DNS answer cannot redirect the
request.

For limits on gateway routes, consult the [model gateway](./policy/model-gateway.md) because it
keeps its usage counters and plan logins outside nixie's database. A deployment that calls the
provider directly can account for turns using profile prices. Preserve
[turn charges](./policy/spending.md) when changing an exit path, including when a turn completes
without a reply.

## Features and releases

Use the server's [feature switches](./platform/feature-switches.md) to decide which tools,
background work, and client controls to expose. The database can still hold a feature's records
after you turn it off. Before rolling back to an older [release](./platform/releases.md), check that
the release supports the database's reader version.
