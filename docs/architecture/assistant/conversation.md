# The conversation and its transcript

The user can return to the same thread across devices. The thread keeps its messages and each agent
works from its own transcript. The agent can start a new transcript as the history grows.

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

An agent can post to another thread. The destination records who wrote the post and where it came
from. If an agent ends a turn silently, the thread stays open for later messages.

When an agent writes to another thread, nixie records the author and the thread it wrote from. Any
reply stays in the recipient's thread. The recipient can send a separate message back.

Each participant has its own transcript built from the inputs delivered to its inbox. An agent
joining a thread receives future posts addressed to it and any earlier messages the user or an agent
shares with it. Joining starts no turn. A reply can reach only the memberships that were present
when the turn began and are still present when it posts. If the user tries to send a draft after the
participants have changed, nixie keeps the draft and asks the user to review the participants before
sending again.

An agent with permission to read ordinary threads can look up their messages, message authors and
failed turns with their reasons. The lookup wakes nobody. nixie keeps private instructions and raw
tool results with the agent that used them.

When the browser can tell which parts of a message the user pasted, nixie records that distinction.
Without usable information about a paste, the message counts as typed. Text a feature delivers
carries no such evidence. For example, when [opening a web page](../connections/web-pages.md), nixie
can check the original message even if the model quotes an address back.

## When the user cuts in

A user's post interrupts each recipient's draft. An agent's post interrupts a recipient's draft when
it wakes that inbox within the [wake limit](threads.md#who-gets-the-next-step). If a tool is at
work, the turn continues. The agent can bring the message into the next request once the tool calls
have answers. That keeps the calls beside their results even when the user changes direction.

When the user interrupts a turn, nixie keeps its pending actions open. If the user approves an
action later, nixie sends the result to the inbox that requested it.

Removing a participant stops its work in that thread. Nixie withdraws the participant's pending
approvals and cancels sends that can still be stopped. Published messages stay in the thread. A send
already underway keeps its outcome on the original action.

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
carry over the last summary and recent messages that fit. A change of default
[leaves work in progress on its original account](models.md#work-in-progress). The assistant can
still [look up earlier results](asks-and-reads.md) from the same thread across transcript
boundaries.

When an agent joins a thread, leaves it or is renamed, the other agents keep their transcripts, and
nixie tells each of them about the change at the start of its next turn. A new transcript starts
with the names of the other agents in the thread. The prompt names no other agent, because a changed
prompt opens a new transcript.
