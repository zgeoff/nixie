# Features and operations

A feature is a part of nixie that an installation can leave out, such as mail or the notebook. An
operation is something a feature lets a caller do, such as set a trigger. The user and the assistant
can ask for the same operation and get different answers about whether they're allowed to do it.

```mermaid
flowchart LR
    User[User] -->|Set a trigger| Kernel[Kernel]
    Assistant[Assistant] -->|Set a trigger| Kernel
    Kernel -->|Check the request| Threads[Threads]
    Kernel -->|Ask for a ruling| Policy[Policy]
    Kernel -->|If allowed| Save[Save trigger and schedule]
    Save -->|When due| Conversation[Conversation]
```

A request to set a trigger for Friday is one [action](../policy/actions.md). The kernel is the part
of the server that checks and records actions. It can hold a request open while the user answers a
[question](../policy/cards-and-answers.md).

## Layers

A distribution is a choice of features, the connections between them and the policy they follow. The
standard distribution uses the [user's rules](../policy/rules.md) to decide when to ask. If every
feature made that choice for itself, the user could have to set the same limit separately for mail
and texts.

The feature knows what its actions mean. The notebook can tell whether the user can undo a change.
Mail knows which addresses will receive a message. Each feature gives the kernel enough information
to judge the action before it happens. An adapter handles the details of talking to a particular
outside service, such as a mail provider.

Shared services take care of work that means the same thing across features. For example, time
triggers and scheduled threads both need to know when
[a local time comes due](../assistant/times.md). The clock can tell them when Friday starts.

## Operations

The operations available to a caller form its capability. A rule can restrict what the assistant
does with that capability. It can't give the assistant an operation it lacks. Hiding a button or
leaving a [tool](../assistant/tools.md) out of a model request doesn't withdraw access either.

An actor identifies who did the work. A distribution can name actors at installation or create them
later, even if it leaves out agents. Creating an actor gives it no operations. The distribution
chooses who can see a question, who can answer it and when an earlier approval covers a contact.

Each agent has its own identity and tool access. In the standard distribution, each agent gets an
actor when the user creates it. If the user starts a thread without choosing an agent, nixie uses
the default agent. Changing the default leaves existing inboxes, calls and approvals with the agents
that took them on. A call keeps the agent it opened with and uses that agent's tool access. Each
approval stays with the agent that asked.

When the user narrows an agent's tool access, the kernel withdraws approval requests under the old
grant and stops sends that can still be cancelled. If the kernel has asked whether a send went out,
the question stays open. Retiring the actor ends its work for good. Its ID stays in the history, so
giving another agent the same name transfers nothing.

In the standard distribution, each operation available at startup needs an explicit choice of
callers. If that choice is missing, the server refuses to start. A
[connected tool server](../assistant/tools.md#when-an-outside-tool-changes) can supply tools later.
Those tools inherit the callers the distribution chose for the whole feature.

The feature checks whether the request makes sense before the rules judge its impact. A rule can
allow mail to a particular address without reading the message. The rules can inspect only the parts
of the request the feature identifies as suitable for that purpose. The rest counts as private
content.

The assistant needs to know how to use a tool. The user needs to know what this particular action
would do. The feature supplies both accounts. A change to the second one can invalidate an approval
even if the model would still make exactly the same call.

When a feature supplies both an impact assessment and a card description, the kernel asks for the
assessment first. It passes the same parsed input object to both.

The user can quote a short ID from one [thread](../assistant/threads.md) in another. Each kind of
item has a distinct prefix across the installation, so a note and a message can't share an ID.

## Wiring between features

The rules need to know whether an address is the assistant's own, and only the mail feature knows.
The distribution supplies a way to ask it. That narrow connection is called a port. The rules can
use it without gaining the ability to read mail.

Some work has to change two parts together. When a trigger for a time fires, nixie has to mark the
timer handled and put the note on the thread in one change. Otherwise a crash could leave a handled
timer with no post in the thread. The two parts share that one change while keeping separate
[histories](../platform/event-log.md).

## Configuration

The server needs deployment settings before it can [open the store](starting.md). The user can
change [feature settings](../platform/settings-and-versions.md) while the server runs, so those
changes go through operations and leave a history. A credential has a separate lifetime. The
[secrets service](../policy/secrets.md) can renew a sign-in even when the feature isn't using it.
