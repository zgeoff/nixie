# One agent can work in many threads

In this proposal, you can ask your assistant to check ferry fares every Friday in the thread where
you planned a trip. Try another model in a separate thread and you still work with the same agent.
For an independent opinion, ask another agent with limited permissions and shared memory turned off.
You can edit the system prompt and inspect the input behind a reply beside the conversation.

Use these examples to review the proposed behaviour. Names are provisional. Follow the
[design discussion in Linear](https://linear.app/zgeoff/issue/GEO-3088) for the choices that remain
open.

## Who does the work

You start with one default agent and no preset persona. Each thread keeps its own history. The agent
never receives another thread's history automatically.

```mermaid
flowchart LR
  you[You] --> trip[Trip thread]
  you --> trial[Trial thread]
  friday[Friday schedule] --> trip
  trip --> assistant[Default agent]
  trial --> assistant
  trip -->|Ask for a second opinion| review[Review thread]
  review --> reviewer[Reviewer]
  reviewer -->|Report the total| trip
```

## Try a model or switch agents

```ts
const trial = await threads.open({ model: candidate });
await threads.changeModel({ threadID: trip.id, model: candidate });
await threads.changeAgent({ threadID: trial.id, agentID: anotherAgent.id });

const reviewer = await agents.create({ name: 'Reviewer', persona: null, memory: false });
await work.start({
  agentID: reviewer.id,
  brief: 'Check the total of $96 for three $28 fares and one $10 booking fee.',
  reportTo: trip.id,
});
```

When you change the model in the trip thread, you keep the same agent and history. The trial stays
separate. You can also replace the agent in a thread. Earlier messages and actions keep their
original authors.

The reviewer works in a new thread. With the figures in the brief, the reviewer can report the
corrected total of $94 to the trip thread without reading your conversation.

You can configure an agent's persona, instructions, preferred model and permissions. Turn shared
memory on or off for each agent. With memory off, the agent cannot read or write shared memory.

Clone the agent to try different instructions, then retire the clone when you're done. A clone gets
a new identity. If both agents can write to shared memory, either can affect what the other learns.

An agent starting work continues as itself unless it names another agent. Agents can exchange
messages across threads. Your distribution can require your approval before an agent creates another
agent. An agent cannot gain permissions for the work by delegating it or taking it over.

## Leave work running

You can schedule a check in the same thread each Friday or start a fresh thread for each check. In a
standing instruction, tell the agent what to check, when to start and where to send the result.
Between Fridays, leave a message on the standing instruction. The agent receives it once, when the
next check starts, even if that check opens a fresh thread.

You can keep chatting while the agent checks fares. You can interrupt a reply, stop the current
check or cancel future checks separately.

## What the agent learns about nixie

In the prompt editor, choose an agent and a thread. Preview the full system prompt, trace each part
to its source and try edits before saving. You can change the shared explanation of nixie separately
from the agent's persona, its instructions and the details of the current work.

For example, an agent might read these words about nixie.

> You can work in several threads at once. Each thread has its own working context. You don't
> automatically see what happens in your other threads, but you can read their records when you have
> permission.
>
> Each time you work, nixie assembles the context available to you and sends it to a model.
> Different threads can use different models.
>
> Your identity, persona and access to shared memory are independent of those threads and models.
>
> Other agents may also exist in nixie. Each has its own identity and configuration.

An agent can inspect the parts of its prompt it has permission to read and propose edits. The agent
can tell from the prompt who wrote a message. A message from the same agent in another thread grants
no authority to act on your behalf.

## Inspect a reply

With **Show what the model was sent** on, you select a reply in the conversation on the left and
read the saved input or a labelled reconstruction as plain text on the right. You can step through
requests behind that reply without piecing together the context yourself.

When you can open a [saved request](../architecture/assistant/request-copies.md), you get the full
request body in order, with secrets nixie knows removed. That includes the system prompt, tools,
memory, summaries, messages and tool results sent in that request.

Without a copy, nixie labels the reconstruction and marks any gaps. It uses only records you can
still read and never restores forgotten text. Editing today's prompt never rewrites yesterday's
request.

## Scope

One agent speaks in a thread at a time. This sketch leaves out three things.

- Several agents talking together
- Private memory per agent
- A visual redesign of the client
