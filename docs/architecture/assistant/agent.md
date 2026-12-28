# How the assistant takes a turn

The assistant can call a tool, read the result and ask the model again before the user gets an
answer. A restart can fall between any two of those steps. The agent decides what to do next from
the records of the turn, so it can pick up a call the model already made.

```mermaid
flowchart TD
    Input[Unread messages] --> Turn[Open turn]
    Turn --> Context[Context]
    Context --> Request[Model request]
    Request --> Answer[Recorded answer]
    Answer -->|Tool call| Tool[Tool use]
    Tool -->|Result| Context
    Answer -->|Finished| Close[Turn end]
    Request -->|Temporary failure| Wait[Wait]
    Wait --> Turn
```

A [thread](threads.md) gives the agent messages and a place to record its work. The
[transcript](conversation.md) gives the model history. The [event log](../platform/event-log.md)
holds the evidence for the next step even when the model no longer sees that part of the history.

## What the model knows

The agent records the prompt, the starting [tools](tools.md), the status lines and the opening
context in one transaction. A restart cannot leave it with instructions from one opening and the
context of another. A feature can report a change after the tools finish, so the model can learn the
effect of its own work before it decides what to do next.

The agent frames messages from nixie separately from the user's words. For example, the instruction
to summarise the conversation comes from nixie even though it goes to the model as a user message.
nixie cannot infer who authorised an action from the role on a message.

## Where the provider's reply goes

```mermaid
flowchart LR
    Agent[Agent on the host] --> Guest[Provider client in a sandbox]
    Guest -->|Request| Broker[Broker on the host]
    Broker -->|Checked request| Provider
    Provider -->|Response stream| Broker
    Broker -->|Response stream| Guest
    Guest -->|Reply| Host[Host checks each frame]
    Host --> Agent
```

The provider client both prepares requests and parses replies. A malformed reply could change what
that client sends next. The host therefore gives the [sandbox](../platform/sandboxes.md) a stand-in
credential and an address that leads back to the host's broker. The broker accepts one send for that
request from that sandbox. Otherwise the client could repeat a valid request at the user's expense.

The broker rebuilds the body from the fields it checked. Sending the original bytes could let a
provider interpret a repeated field differently. The broker supplies the real credential when the
provider needs one. A model the user runs at home can take requests without a key.

A tool call in a valid reply still needs the caller's permission. The agent asks the kernel to run
it on the host, so the guest never needs a capability for the user's tools.

## The same call after a restart

A provider can give two tool calls the same ID in different answers. The agent combines the request
ID with the tool use ID to identify the call. A later answer that happens to use the same number can
still start a different action.

If a crash left a start with no result, a turn that can continue asks again under the same
[action key](../policy/actions.md). A turn that has to stop can only look up the result. That
distinction keeps recovery from starting work the user just interrupted.

The model can learn from a tool result that a [question](../policy/cards-and-answers.md) is waiting.
The model can do other work or end its turn. The thread can receive the user's answer even after the
request that raised the question has finished.

## When a request cannot finish

The conversation can wait through repeated temporary failures. A new message can cut a retry delay
short, but the same message cannot keep cutting the delay short. A [task run](tasks.md) has a
different limit. Failed requests count against it, and an open turn that belongs to a previous task
run cannot continue under the next one.

A request that exceeds the size limit in bytes would have the same size on every attempt. The agent
ends the turn with that failure. This differs from the model running low on room for tokens, when a
summary can make room for more work.

The [model and its price](models.md) can matter even when the assistant gets no usable answer. The
agent reports the end of a request separately from the turn's outcome. Other features can
[read the work or ask their own questions](asks-and-reads.md).
