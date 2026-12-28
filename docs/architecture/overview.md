# How nixie fits together

The user can close the browser while the assistant works. The server keeps the conversation, decides
which actions the assistant can take and records what happened. When the user comes back, the
browser can show the work even if the assistant never got to describe it.

```mermaid
flowchart LR
    User[User] -->|Message| Server[Server]
    Server --> Thread[Conversation thread]
    Thread --> Agent[Agent]
    Agent -->|Request| Model[Model]
    Model -->|Tool call| Action[Action]
    Action -->|Result| Agent
    Agent -->|Reply| Log[Event log]
    Log -->|Changes| Browser[Browser]
```

## From a message to a reply

A thread holds work for the assistant. The [conversation](assistant/conversation.md) can span many
requests to a model, even within one reply. The [agent](assistant/agent.md) assembles each request
from the thread and the tools the assistant can use. The user can keep
[request copies](assistant/request-copies.md) to see exactly what went into an answer.

The model asks for a tool by name. The distribution chooses the
[features and operations](server/features.md) behind the tools. The kernel, the part of the server
that runs [actions](policy/actions.md), checks what the caller can reach. The user's
[rules](policy/rules.md) can leave a question on a [card](policy/cards-and-answers.md) while the
conversation continues. For an action that changes something outside nixie, the server tracks the
[send](policy/sends.md) separately so it can recover even if the reply goes missing.

## Where the work runs

```mermaid
flowchart LR
    Browser[Browser] --> Server[Server]
    Server --> Store[(Local store)]
    Server --> Host[Sandbox host]
    Host --> Guests[Sandboxes]
    Guests -->|Forwarded ports| Server
    Server --> Services[Outside services]
    Server --> Copies[Local copies]
    Copies --> Backup[Backup job]
    Backup --> Data[Data repository]
    Backup --> Keys[Key repository]
```

Both [Compose](../guides/compose.md) and the [Pulumi component](../guides/kubernetes.md) give one
server control of the [store](platform/storage.md). The [code layout](code-layout.md) shows which
parts of that process can depend on each other. The server asks a separate host to run
[sandboxes](platform/sandboxes.md), including the ones that run [scripts](assistant/scripts.md). The
[sandbox network](platform/sandbox-network.md) limits what a guest can reach.

The server [checks its installation at startup](server/starting.md) before taking requests. It can
stay available for inspection while work is on hold.

## What survives a restart

A [thread](assistant/threads.md) can wait for a reply or a [scheduled time](assistant/times.md)
without keeping a process alive. A [task](assistant/tasks.md) can finish one piece of work and still
have another due. The assistant can draw on [memory](assistant/memory.md) across those boundaries.

The [event log](platform/event-log.md) lets the server rebuild views of the user's work.
[Search](platform/search.md) can rebuild its index from that history. A [file](platform/files.md)
can have bytes outside the database, so [backups](platform/backups.md) have to account for both. For
[settings and other versioned items](platform/settings-and-versions.md), the server can tell whether
the user edited the version still in force.

## What can leave the server

The [browser](connections/web.md) signs in as a [device](policy/devices.md). A browser can miss an
update or receive a [notice](connections/notifications.md) while closed. A
[voice call](connections/calls.md) has its own live connection, even though the user can pick up the
conversation in text.

The distribution chooses the [models](assistant/models.md) and the [tools](assistant/tools.md) they
can see. A feature can [ask a model a question](assistant/asks-and-reads.md) without starting
another turn. The [transcript comparison](platform/transcript-comparison.md) checks what reaches the
model.

[Signing in to an outside service](connections/connections.md) gives nixie a credential. The
[secrets service](policy/secrets.md) limits where it can go. A
[destination check](policy/outside-access.md) can apply several times while
[reading a web page](connections/web-pages.md). Permission to use a site doesn't settle what the
assistant can send, such as a [photo](connections/pictures.md) or
[card details](policy/payments.md).

Some work continues outside the server. A [mail or text reply](connections/mail.md) can wake a
waiting thread. The user can take control of the [desktop](connections/computer.md), and a
[coding session](connections/coding.md) can keep going while nixie loses contact with it.
