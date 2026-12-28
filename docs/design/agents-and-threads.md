# One agent can work in many threads

In this proposal, you can ask your assistant to check ferry fares every Friday in the thread where
you planned a trip. Try another model in a separate thread and you still work with the same agent.
For an independent opinion, ask another agent with limited permissions and shared memory turned off.
You can edit the system prompt and inspect the input behind a reply beside the conversation.

Follow [one Friday check through a restart](work-in-a-thread.md) to review the proposed
architecture. The
[decision to separate conversation and work](../decisions/0081-conversation-and-work.md) holds even
with one agent. Names are provisional. We track
[open choices in Linear](https://linear.app/zgeoff/issue/GEO-3088).

Read [the proposed default prompts and tools](work-in-a-thread/agent-interface.md) together.

## Who does the work

See the [implementation proposal](work-in-a-thread/README.md) for the contracts, experiments and
decision behind these examples.

You start with one default agent and no preset persona. Each thread keeps its own history. The agent
never receives another thread's history automatically.

```mermaid
flowchart LR
  you[You] --> trip[Trip thread]
  you --> trial[Trial thread]
  friday[Friday schedule] --> trip
  trip --> assistant[Default agent]
  trial --> assistant
  trip -->|Delegate to a new thread| review[Review thread]
  review --> reviewer[Reviewer]
  reviewer -->|Report the total| trip
```

## Try a model or switch agents

```ts
// Client calls. Only the user can target another chat for a model change.
const trial = await conversation.open({ model: candidate });
// → { id: 'trial', chatWorkID: 'experiment' }
await work.changeModel({ workID: trip.chatWorkID, model: candidate });
await conversation.switchAgent({ threadID: trial.id, agentID: anotherAgent.id, share: [] });

// To get a separate review as in the diagram, delegate instead of switching.
// Use the ID from the completed creation, after any approval.
const reviewer = { agentID: 'reviewer' };
await work.start({
  agentID: reviewer.agentID,
  blind: true,
  brief: 'Check the total of $96 for three $28 fares and one $10 booking fee.',
  report: { threadID: trip.id },
});
// → { workID: 'fare-review', threadID: 'review-thread' }
```

Changing the trip chat's model keeps the same agent and history. The trial and Friday check keep
their own model choices. You can also switch agents in a thread. Earlier messages and actions keep
their original authors.

In the diagram you delegate the review. The reviewer works in a new thread and reports the corrected
total of $94 to the trip thread. In the [Friday example](work-in-a-thread.md#walkthrough) you switch
agents to keep talking to the reviewer in the trip thread. In both examples, the reviewer starts
fresh. For a blind review, supply the original figures and question yourself. A brief written by
your usual agent could give away its conclusion.

When you start a thread without naming an agent, your default agent receives the post. When an agent
starts work without naming another agent, it continues as itself. Opening a thread never creates an
agent.

You can configure an agent's persona, instructions, preferred model and permissions. Turn shared
memory on or off for each agent. With memory off, the agent cannot read or write shared memory.

Clone the agent to try different instructions, then retire the clone when you're done. A clone gets
a new identity. If both agents can write to shared memory, either can affect what the other learns.

Agents can exchange messages across threads. Your distribution can require your approval before an
agent creates another agent. An agent cannot gain permissions for the work by delegating it or
taking it over.

## Leave work running

When your assistant starts work as itself, it keeps the tools it can already use unless you or the
assistant narrow the assignment. By default, immediate work wakes the caller when it finishes. The
agent can continue working, reply or end silently. It can also stay silent when you write to it.

You can [pick up an overnight comparison](work-in-a-thread/continuity.md) by asking which sailing
the assistant would take. If you ask the assistant to keep the answer for later, it can use the
result next time you write without interrupting you when the answer arrives.

You can schedule a check in the same thread each Friday or start a fresh thread for each check. In a
standing instruction, tell the agent what to check, when to start and where to send the result.
Between Fridays, leave a message on the standing instruction. The agent receives it once, when the
next check starts, even if that check opens a fresh thread.

You can keep chatting while the agent checks fares. You can interrupt a reply, stop the current
check or cancel future checks separately.

## What the agent learns about nixie

In the [prompt editor](work-in-a-thread/prompts.md), choose an agent and a thread. Preview the full
system prompt, trace each part to its source and try edits before saving. You can change the shared
explanation of nixie separately from the agent's persona, its instructions and the details of the
current work.

For example, an agent might read these words about nixie.

> You can work in several threads at once. Each piece of work has its own context. You don't
> automatically see what happens in your other threads, but you can read their records when you have
> permission.
>
> Each time you work, nixie assembles the context available to you and sends it to a model.
> Different threads can use different models.
>
> Changing threads or models doesn't change your identity. A piece of work can limit your use of
> persona or shared memory.
>
> Other agents may also exist in nixie. Each has its own identity and configuration.

The same explanation applies when an agent starts work in the background. Use the brief to tell the
agent what to do. Never use it to change the agent's identity or how it describes itself.

An agent can inspect the parts of its prompt it has permission to read and propose edits. The agent
can tell from the prompt who wrote a message. A message from the same agent in another thread grants
no authority to act on your behalf.

## Inspect a reply

Turn on [Show what the model was sent](work-in-a-thread/prompts.md#inspect-the-input). Select a
reply in the conversation on the left. Read the saved input or a labelled reconstruction as plain
text on the right. You can step through requests behind that reply without piecing together the
context yourself.

When you can open a [saved request](../architecture/assistant/request-copies.md), you get the full
request body in order, with secrets nixie knows removed. That includes the system prompt, tools,
memory, summaries, messages and tool results sent in that request.

Without a copy, nixie labels the reconstruction and marks any gaps. It uses only records you can
still read. Editing today's prompt never rewrites yesterday's request. When you
[forget a message](../decisions/0072-forget-is-narrow.md), a saved request or a transcript can still
contain the words of that message.

## Scope

You address one agent at a time in a thread. Other work can still report there. Keep the
conversation page and add controls where you use them. Leave the following out of scope.

- Several agents talking together
- Private memory per agent
- A visual redesign of the client
