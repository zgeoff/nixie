# The conversation and its transcript

The user can return to a conversation thread from any signed-in device. Each thread keeps its
messages across changes to the agent's transcript. Even before the user writes, another feature can
leave a message in the home conversation.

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
[model request inspection](request-copies.md#inspect-a-model-request).

## Who said what

A task can send a message to the conversation, and nixie can report a failure on that task's behalf.
Both messages can refer to the same task. The conversation keeps who wrote each one separately from
the work it describes. Otherwise the user could mistake a report from nixie for an answer from the
task.

When an agent writes to another thread, nixie records the author and the thread it wrote from. Any
reply stays in the recipient's thread. The recipient can send a separate message back.

An agent with permission to read ordinary threads can look up their messages, message authors and
failed turns with their reasons. The lookup wakes nobody. nixie keeps private instructions and raw
tool results with the agent that used them.

When the browser can tell which parts of a message the user pasted, nixie records that distinction.
Without usable information about a paste, the message counts as typed. Text a feature delivers
carries no such evidence. For example, when [opening a web page](../connections/web-pages.md), nixie
can check the original message even if the model quotes an address back.

## When the user cuts in

If the assistant is writing an answer, a message that cuts in interrupts the turn and starts
another. If a tool is at work, the turn continues. The agent can bring the message into the next
request once the tool calls have answers. That keeps the calls beside their results even when the
user changes direction.

When the user interrupts a turn, nixie keeps its pending actions open. If the user approves an
action later, nixie sends the result to the inbox that requested it.

Forgetting a message on its own doesn't stop a queued send. The send can still deliver the words it
already holds. A [transcript or saved request](request-copies.md) can keep those words too, because
nixie [forgets only the selected item](../../decisions/0072-forget-is-narrow.md).

## When the history grows

The transcript starts with the instructions, tools and context that apply when it opens. For
ordinary threads, nixie assembles shared guidance, the agent's instructions and facts about the
thread the same way for prompt previews and turns. Saved edits take effect on the next turn. An open
turn keeps its prompt and tool definitions as long as access still permits their use.

As the transcript fills, the agent can ask the model for a summary. It leaves out the messages that
woke the current turn so the assistant still has the original request to answer. A blank or
unfinished summary cannot replace the history. A successful summary opens another transcript and
leaves the user's conversation in place.

A change of model, provider, prompt or tool definitions can also open a transcript. The agent can
carry over the last summary and recent messages that fit. If a turn has to move to another model,
its own calls and results travel with it. The assistant can still
[look up earlier results](asks-and-reads.md) from the same thread across transcript boundaries.
