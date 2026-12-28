# How the assistant takes a turn

A turn is one stretch of work on a message or a group of messages. The model can ask to use a tool,
read the result and ask for another tool before the user gets an answer. The agent is the part of
nixie that keeps this exchange going. If the server restarts, the agent can pick up a call the model
already made.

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

The agent saves a record of how the exchange began, including the instructions, the starting
[tools](tools.md) and the information the model received about the work. After a restart, the agent
can resume with the same instructions even if the user has edited them since. The model can also
learn what changed as a result of using a tool before it decides what to do next.

The agent frames messages from nixie separately from the user's words. For example, the instruction
to summarise the conversation comes from nixie even though it goes to the model as a user message.
nixie cannot infer who authorised an action from the role on a message.

## A turn with no reply

The assistant can end any turn without more words, even a turn that answers a message from the user.
nixie records that the silence is on purpose, so the client draws no notice for it.

## Where the provider's reply goes

```mermaid
flowchart LR
    Agent[Agent on the server] --> Guest[Provider client in a sandbox]
    Guest -->|Request| Broker[Broker on the server]
    Broker -->|Checked request| Provider
    Provider -->|Response stream| Broker
    Broker -->|Response stream| Guest
    Guest -->|Reply| Host[Server checks each part of the reply]
    Host --> Agent
```

The server keeps the software that talks to the model provider in a
[sandbox](../platform/sandboxes.md). A malformed reply could change what that software sends next.
Its requests therefore go through a broker on the server. The broker accepts a request only from the
sandbox it was meant for and sends it only once. Otherwise the software could repeat a valid request
at the user's expense.

Suppose the software names two models in the same request. The broker could check the first name
while the provider charges for the second. The broker builds the outgoing request from the values it
checked, so the provider sees the same choice. The sandbox uses a stand-in credential. The broker
supplies the real one when the provider needs one. A model the user runs at home can take requests
without a key.

Even a valid request to use a tool still needs permission. The agent asks the server to check and
carry out the [action](../policy/actions.md). The software in the sandbox never needs direct access
to the user's tools.

## The same call after a restart

A model provider can reuse the same label for tool calls in different replies. nixie keeps track of
which request each reply answered. It can then recognise the same call after a restart without
confusing it with a new call in a later reply.

Suppose the server stopped after asking to set a reminder but before recording the result in the
turn. If the turn can continue, the agent can ask again under the same
[action key](../policy/actions.md), so the request can't create a second reminder. If the user
interrupted the turn, the agent can only look up what happened. Trying again could start work the
user just stopped.

The model can learn from a tool result that a [question](../policy/cards-and-answers.md) is waiting.
The model can do other work or end its turn. The thread can receive the user's answer even after the
request that raised the question has finished.

## When a request cannot finish

The conversation can wait through repeated temporary failures. A new message can cut a retry delay
short, but the same message cannot keep cutting the delay short. A [task run](tasks.md) has a
different limit. Failed requests count against it, and an open turn that belongs to a previous task
run cannot continue under the next one.

If the model can't fit any more words into its history, a
[summary](conversation.md#when-the-history-grows) can make room. A separate limit protects the
server from sending too much data at once. When a request exceeds that limit, the agent ends the
turn. Sending the same request again would fail for the same reason.

The [model and its price](models.md) can matter even when the assistant gets no usable answer. The
agent reports the end of a request separately from the turn's outcome. Other features can
[read the work or ask their own questions](asks-and-reads.md).
