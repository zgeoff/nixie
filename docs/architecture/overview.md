# How nixie fits together

Suppose the user writes, “Ask the pottery studio if the kiln is free on Friday. Tell me when they
reply.” The assistant can draft the message, ask for permission and wait for an answer even if the
user closes the browser. The model works out what to do next. The server decides what the assistant
can do and remembers how far it got.

```mermaid
flowchart TD
    User[User] -->|Request| Conversation[Conversation]
    Conversation --> Agent[Agent]
    Agent -->|History and available tools| Model[Model]
    Model -->|Proposed tool call| Server[Server checks the action]
    Server -->|Needs permission| Card[Question for the user]
    Card -->|Answer| Server
    Server -->|Allowed| Mail[Outgoing mail]
    Mail -->|Outcome| Conversation
    Studio[Reply from the studio] -->|Wakes the conversation| Conversation
```

## From the request to the first reply

The [conversation](assistant/conversation.md) is the history the user can return to on another
device. The model gets a selection of that history called a transcript. The
[agent](assistant/agent.md) is the part of the server that gathers the context, asks the
[model](assistant/models.md) for an answer and acts on its requests. It can go back to the model
several times before the user sees a reply.

A [tool](assistant/tools.md) lets the model ask the server to do something, such as look up the
studio's address. The assistant might find it in [memory](assistant/memory.md) or on a
[web page](connections/web-pages.md). The server can also ask a model
[one question outside the conversation](assistant/asks-and-reads.md), for example to describe what
the assistant is doing while the user waits.

## Who decides whether the mail goes out

The version of nixie the user runs determines which [features and operations](server/features.md)
the assistant has access to. Sending the studio a particular message is one
[action](policy/actions.md). The server checks the recipient against the user's
[rules](policy/rules.md). If the user has to decide, a [card](policy/cards-and-answers.md) shows
what would go out. The user can keep talking to the assistant while that question waits.

Permission to write to the studio doesn't give the model the mailbox password. The server checks
[where the request can go](policy/outside-access.md) and supplies the
[credential](policy/secrets.md) to the mail service. It records the [send](policy/sends.md)
separately from the decision to allow it. If the connection breaks, nixie can look for evidence of
delivery before risking a second message.

## What happens while the user is away

A [thread](assistant/threads.md) holds messages and unfinished work. The conversation can wait for a
[mail reply](connections/mail.md) without keeping the model busy. When a matching reply arrives, the
server wakes the thread. The assistant can report the news in the conversation and the user can get
a [notice](connections/notifications.md) while the browser is closed.

A [task](assistant/tasks.md) gives recurring or separate work its own thread. The user could ask for
a check every Friday morning instead. The server keeps the [schedule](assistant/times.md) and
decides when the next Friday morning falls if the user travels.

## Where the work runs

```mermaid
flowchart LR
    Browser[Browser] --> Server[Server]
    Server --> Store[(Local store)]
    Server --> Host[Sandbox host]
    Host --> Guests[Sandboxes]
    Guests -->|Limited connections| Server
    Server --> Services[Models and outside services]
    Server --> Copies[Local copies]
    Copies --> Backup[Backup job]
    Backup --> Data[Data repository]
    Backup --> Keys[Key repository]
```

With [Compose](../guides/compose.md) or [Kubernetes](../guides/kubernetes.md), one server controls
the [store](platform/storage.md). It can [restart](server/starting.md) and recover work without a
browser connected. The user signs in on a [device](policy/devices.md). The
[browser](connections/web.md) asks the server what changed while it was away.

The server uses [sandboxes](platform/sandboxes.md) to isolate work such as running a
[script](assistant/scripts.md) the model wrote. Each sandbox has
[limits on what it can reach](platform/sandbox-network.md). The user can take over the assistant's
[desktop](connections/computer.md). A [coding session](connections/coding.md) runs on a machine
under a separate service's control.

## What the server keeps

The [event log](platform/event-log.md) records what happened, so the browser can show the work even
if the model never described it. The server uses that history to rebuild
[search](platform/search.md) and to tell when edits from different devices started from the same
[version](platform/settings-and-versions.md). [Files](platform/files.md) can live outside the
database. [Backups](platform/backups.md) have to account for both, including when the user forgets a
message with a photo attached.

If the user forgets the request about the kiln, nixie erases that message. The email and the
studio's answer are [separate records](../decisions/0072-forget-is-narrow.md). They can still
contain the same words. Even a message already queued for delivery can go out after the user forgets
the request that led to it.

## What leaves the server

A model running elsewhere receives the context the agent sends it. The user can keep
[request copies](assistant/request-copies.md) to inspect that context. A
[voice call](connections/calls.md) sends sound to a speech service and has its own thread.

[Connecting an account](connections/connections.md) lets nixie reach an outside service. The action
determines what the service learns. Sending a [photo for editing](connections/pictures.md) discloses
more than asking for a drawing. During a [payment](policy/payments.md), the shop can receive card
details before the browser shows a receipt.
