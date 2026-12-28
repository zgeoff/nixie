# Features and operations

A reminder can wake the conversation even in a build that leaves out mail, tasks or the web client.
The reminders feature knows how to deliver a message to a thread. The distribution gives it the
destination, so it never has to know what runs the conversation.

```mermaid
flowchart TB
    Distribution -->|Chooses operations| Capability
    Distribution -->|Connects ports| Features
    Caller --> Capability --> Kernel
    Kernel -->|Checks and runs| Operation
    Features -->|Declare| Operation
    Features -->|Use| Services[Shared services]
```

An operation is one kind of work the kernel can run. An [action](../policy/actions.md) is one
request to do that work. The [code layout](../code-layout.md) shows which dependencies a build can
leave out.

## Layers

The kernel knows how to ask the user and record an answer. The distribution chooses
[when to ask](../policy/rules.md). Putting a cautious default into the kernel would make it apply
even in a distribution with a different policy. Putting it into a feature would let two features
treat the same risk differently.

A shared service can run code supplied by a feature, such as the work due at a
[scheduled time](../assistant/times.md). That code still acts within the feature's own scope. The
service declares what access it needs to the feature's transactions. A service can guard the action
before policy sees it, for example by checking that a device still has a session.

## Operations

A capability gives a caller access to a set of operations. The standard distribution names the
callers for each operation it installs at startup. A missing row stops startup. Tools that a
connected server supplies later inherit the callers the distribution chose for the
[tool server feature](../assistant/tools.md#when-an-outside-tool-changes). Leaving a button off a
page or a tool out of a model request doesn't remove the caller's authority.

The feature knows whether a request makes sense, what it changes and whether the change can be
undone. It checks the request before the rules judge its impact. A rule can allow sending a message
to a particular address without reading the message itself. Unless the feature distinguishes fields
a rule can inspect, the policy treats the input as content.

The assistant needs instructions for using a [tool](../assistant/tools.md). The user needs to know
what this particular action would do. The feature supplies both accounts. A change to the second one
can invalidate an answer to a [card](../policy/cards-and-answers.md), even if the model would still
make exactly the same call.

Short IDs cross feature boundaries because the user can quote an ID from one thread in another. Each
subject type has a distinct prefix across the installation. Tool names need to be unambiguous within
the capability that exposes them.

## Wiring between features

A port is a function the distribution supplies to a feature. A call through a port doesn't start an
action of its own, so it can't stand in for a user request that needs a ruling. For example, the
distribution can route an incoming message through a write port. The receiving feature records the
message and delivers it to the [thread](../assistant/threads.md) in the same transaction. A crash
can't leave a recorded arrival with no wake-up.

A feature that needs its own state appends events and builds its view from them. Even when several
features use the same service, each keeps its own
[events and derived attachments](../platform/event-log.md#derived-attachments). Removing one feature
doesn't give another access to its history.

## Configuration

The server needs deployment settings before it can [open the store](starting.md). The user can
change [feature settings](../platform/settings-and-versions.md) while the server runs, so those
changes go through operations and leave a history. A credential has a separate lifetime. The
[secrets service](../policy/secrets.md) can renew a sign-in even when the feature isn't using it.

The [guide to adding a feature](../../runbooks/add-a-feature.md) follows the work from a package to
a running distribution.
