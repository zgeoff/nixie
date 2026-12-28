# The conversation and its transcript

The user has one conversation across devices. Even before the user writes, another feature can leave
a message there. The conversation keeps the messages, while the assistant works from a transcript
that can start over many times.

```mermaid
flowchart LR
    User[User] -->|Post| Thread[Conversation thread]
    Feature[Feature] -->|News| Thread
    Thread -->|Unread messages| Turn[Turn]
    Turn -->|Context and input| Transcript[Transcript]
    Transcript --> Request[Model request]
    Request -->|Reply| Thread
    Request -->|Summary| Opening[New transcript]
    Opening --> Request
```

A [thread](threads.md) holds the work between visits. A turn lasts from the input the assistant
takes up to the point where it finishes or stops. The [agent](agent.md) can ask the model several
times in one turn. The user can inspect individual requests through
[request copies](request-copies.md).

## Who said what

A task can send a message to the conversation, and nixie can report a failure on that task's behalf.
Both messages can refer to the same task. The conversation keeps who wrote each one separately from
the work it describes. Otherwise the user could mistake a report from nixie for an answer from the
task.

The thread records which parts of a post the user typed and which they pasted. Text a feature
delivers carries no such evidence. A feature that needs to know whether the user typed something can
check the original message even when the model quotes the same words back.

## When the user cuts in

If the assistant is writing an answer, a message that cuts in interrupts the turn and starts
another. If a tool is at work, the turn continues. The agent can bring the message into the next
request once the tool calls have answers. That keeps the calls beside their results even when the
user changes direction.

Stopping a turn and stopping a [send](../policy/sends.md) have different effects. The conversation
records the sends the user stopped by ID. Before another attempt, nixie refuses those sends even if
the user's rules would allow them. The record needs none of the message text, so forgetting a
message cannot revive a stopped send.

## When the history grows

The transcript starts with the instructions, tools and context that apply when it opens. Those can
change while a turn is under way. The agent keeps the prompt and tool definitions it began the turn
with, so an edit between a call and its answer cannot give the call a different meaning.

As the transcript fills, the agent can ask the model for a summary. It leaves out the messages that
woke the current turn so the assistant still has the original request to answer. A blank or
unfinished summary cannot replace the history. A successful summary opens another transcript and
leaves the user's conversation in place.

A change of model, provider, prompt or tool definitions can also open a transcript. The agent can
carry over the last summary and recent messages that fit. If a turn has to move to another model,
its own calls and results travel with it. The assistant can still
[look up earlier results](asks-and-reads.md) from the same thread across transcript boundaries.
