# One agent can work in many threads

You ask your assistant to compare ferry fares while you plan a trip. Open **Ferry fares** and write
to the assistant doing the comparison. Keep talking in **Trip** at the same time. Each thread has
its own history. You use the same message box and controls in both.

## Open the check

```text
Trip                                      Ferry fares     Waiting for approval

You    Compare Saturday's sailings.       Assistant   I need approval to read the booking.
       I'll work out where to stay.                    [Review request]

       Ferry fares · Waiting  [Open]      You         Include a bike both ways.

You    How far is the inn from the pier?  Assistant   I'll include it.

[Message…]                                [Message…]
```

Open Ferry fares from Trip or your thread list. You can read the history without interrupting the
check. The assistant receives your messages while it waits. Only you can approve the read on the
approval card.

After approval, the assistant finishes the comparison. The status beside your original request in
Trip links to the answer. Only you see this control. It adds no post or model input. A week later
you open Ferry fares and ask why the evening boat cost more. The assistant can answer from that
history. It doesn't automatically fetch prices again, send a second report to Trip or change what
next Friday's check will do.

**Finished** describes the check. You can keep using the thread for as long as you like.

## Who does the work

You start with one default agent and no preset persona. When you open a new thread, your default
agent receives your first message unless you pick another. When the agent starts a thread, it
continues as itself unless it chooses another agent. Nobody creates a new identity just by opening a
thread.

```mermaid
flowchart LR
  trip[Trip] -->|start a check| fares[Ferry fares]
  fares -->|wake requesting agent| trip
  you[You] -->|write directly| fares
  you -->|keep planning| trip
  you -->|ask another agent| review[Independent review]
  review -->|only you see the report| trip
```

Follow the [Friday walkthrough](work-in-a-thread.md#walkthrough) through a restart or read the
[tools and default prompts](work-in-a-thread/agent-interface.md). The
[design brief](https://linear.app/zgeoff/issue/GEO-3088) tracks the proposed names and choices. The
[decision to separate history from execution](../decisions/0081-conversation-and-work.md) still
applies.

## Try a model or switch agents

```ts
// Client calls. Try a model elsewhere, then use it in Trip.
const trial = await threads.create({ message: 'Compare these routes.', model: candidate });
await threads.changeModel({ threadID: trip.id, model: candidate });
// An agent can change only its current thread, using nixie.threads.changeModel({ model }).

// Switch who answers in the trial, sharing only the selected quote.
await threads.switchAgent({ threadID: trial.threadID, agentID: reviewer.id, share: [quote] });

// Or ask the reviewer separately. Use the ID from the approved creation.
await threads.create({
  agentID: reviewer.id,
  blind: true,
  message: 'Check the total of $96 for three $28 fares and one $10 booking fee.',
  report: { threadID: trip.id },
});
// → { threadID: 'review', startMessageID: 'quote', returnOn: 'none' }
```

Changing the model in Trip keeps your agent and history. The trial keeps its own settings. Switching
agents changes who receives your next message. Earlier messages and actions keep their authors. You
can switch back.

For an independent opinion, supply the original figures yourself. A brief written by your usual
agent could give away its conclusion. Open the review thread to discuss the corrected total of $94
directly. Only you see the private report in Trip.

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

A schedule can start a fresh thread each Friday or reuse one thread. If you keep chatting in Ferry
fares until Friday's check comes due, the check arrives in that same thread on schedule. If you've
switched agents, the scheduled agent still does the check. Use **Reply** on the check to write to
that agent directly.

Write in Ferry fares for an answer now. Choose **Leave for next check** on the schedule to send a
note once next Friday. Edit the schedule to change every future check.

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
