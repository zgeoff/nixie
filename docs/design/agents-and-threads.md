# One agent can work in many threads

You ask your assistant to compare ferry fares while you plan a trip. The assistant opens a thread
called **Ferry fares** and works there. You can write in that thread at any time, and keep talking
in **Trip** at the same time. Every thread works the same way, whether you or an agent opened it, at
once or on a schedule. Each thread has its own history, and an agent keeps its identity, tools and
rules in all of them.

Today nixie runs scheduled and delegated work as [tasks](../architecture/assistant/tasks.md), each
with its own brief, limits and ending. This design has no tasks. An agent gets things done by
answering messages, using its tools, setting reminders and scheduling new threads.

## Open Ferry fares

```text
Trip                                      Ferry fares     Waiting for approval

You    Compare Saturday's sailings.       Rowan   I need approval to read the booking.
       I'll work out where to stay.                [Review request]

Rowan  I'm comparing them in              You     Include a bike both ways.
       Ferry fares.  [Open]
                                          Rowan   I'll include it.
You    How far is the inn from the pier?

[Message…]                                [Message…]
```

Open Ferry fares from Trip or from your thread list. Reading it interrupts nothing. Rowan can answer
you there while the booking request waits. Only you can approve the request, on its card.

After you approve, Rowan reads the booking and compares the fares in Ferry fares. Rowan can send the
best fare to Trip as an ordinary message, or say nothing there. Nixie never copies an answer from
one thread to another.

A week later, open Ferry fares and ask why the evening boat cost more. Rowan answers from the same
history. The thread never finishes or closes to new messages.

## Who does the work

You start with one agent and no preset persona. Your default agent answers a new thread unless you
pick another. When an agent opens a thread, the same agent works there unless it names another.
Opening a thread never creates an identity.

An agent can do whatever you can, in any thread and on a live call, as far as its tools and your
rules allow. It can add or remove agents in a thread, withdraw its own waiting requests, change its
own model in any thread, and set or cancel a reminder during a call. Only you can view stored
passwords and keys, add or remove passkeys, and approve an agent's requests.

```mermaid
flowchart LR
  you[You] -->|plan| trip[Trip]
  you -->|write directly| fares[Ferry fares]
  trip -->|Rowan opens a thread| fares
  fares -->|Rowan sends a message if useful| trip
  reminder[Friday reminder] -->|note to Rowan| fares
  you -->|ask Slate| review[Fare review]
```

[Follow a reminder through a restart](work-in-a-thread.md#walkthrough), or read the
[tools and default prompts](work-in-a-thread/agent-interface.md). Read the reasons in the decision
to [work in ordinary threads without tasks](../decisions/0081-conversation-and-work.md).

## Invite another agent

Choose **Add agent** in Trip to bring in an agent you use elsewhere, or ask Rowan to. Both agents
can answer, work at the same time or say nothing. When you post, an agent that is still writing
always stops to read your post first. It does the same for another agent's post until the agents
reach the [wake limit](work-in-a-thread/multiplayer.md#when-two-agents-speak-at-once), which stops
them waking each other without end.

```text
Trip                                Rowan · Slate     [+ Add agent]

You     Can we picnic by the lake tomorrow?
Rowan   The park notice says the lakeside shelter is open.
Slate   Rain starts at noon. I'd take the shelter over the ridge.
You     Slate, what about the morning?
Slate   Dry until noon.
```

The last question reaches both agents, and Rowan decides there's nothing to add. If you remove
Slate, the conversation and Rowan's place in it stay as they are. See
[who receives a post and who can act](work-in-a-thread/multiplayer.md).

## Try a model or ask for an independent review

```ts
// Client calls. Try a model in a new thread, then use it for Rowan in Trip.
await threads.create({ message: 'Compare these routes.', model: candidate });
await threads.changeModel({ threadID: trip.threadID, agentID: rowan.agentID, model: candidate });

// Ask Slate in a fresh thread.
await threads.create({
  agentID: slate.agentID,
  message:
    'Check the total of $96 for three $28 fares and one $10 booking fee. Work only from these figures.',
});
// → { threadID: 'review', messageID: 'quote' }
```

Each agent has its own model in each thread. Changing Rowan's model in Trip keeps Rowan's identity
and history, and leaves Slate and the trial alone.

A review is an ordinary thread. Slate starts with your message and nothing from Trip. Write the
message yourself, because a brief from Rowan could give away Rowan's conclusion. Slate can still
look up Trip with a read tool, or know facts from it through shared memory, so ask Slate to work
only from your figures. Open the review to see the corrected total of $94 and discuss it.

## Set up an agent

Choose each agent's persona, instructions, preferred model and tools, and turn shared memory on or
off. With memory off, the agent can neither read nor write shared memory. An agent has the same
tools in every thread, and your rules apply wherever it uses them. After an upgrade, a task becomes
an [ordinary thread](work-in-a-thread.md#existing-installations), where its agent has those same
tools.

Clone an agent to try different instructions, then retire the clone when you're done. A clone gets a
new identity. An agent can ask to create another agent, and your distribution can require your
approval first. When one agent asks another to act, nixie checks the action against your rules, as
it would any other.

## Leave something running

Ask Rowan to check the fares now and each Friday. Rowan starts today's comparison and sets a
reminder for the Fridays. When it comes due, Rowan gets the note in Ferry fares and starts work,
even if you're chatting there. You can see the note in the thread, marked as a reminder. Rowan chose
that thread when setting the reminder.

When each check should start without last week's discussion, ask for a fresh thread each time. Rowan
schedules the thread with its opening message. Each new thread shows that message as Rowan's, with
links to the schedule and to the thread where Rowan wrote it. If you rewrite the message, later
threads show it as yours.

Tell Rowan in Ferry fares when you want something different. You can interrupt a reply, cancel an
action that waits for approval, cancel the reminder or cancel a scheduled thread. Each leaves the
others alone, and threads already opened stay open.

To hear about something with no set time, such as a reply to an email, ask Rowan to wait for it.
Rowan sets a [trigger](work-in-a-thread.md#when-a-trigger-fires), and the news arrives in the thread
where Rowan set it.

[Pick up an overnight comparison](work-in-a-thread/continuity.md) by asking which boat to take.
Rowan can look up what was said in Ferry fares from any thread.

## What the agent learns about nixie

In the [prompt editor](work-in-a-thread/prompts.md), choose an agent and a thread. Preview the full
system prompt, trace each part to its source and try edits before you save. You can change the
shared explanation of nixie separately from an agent's persona and instructions.

For example, an agent might read these words about nixie.

> You can work in several threads at once. Each thread has its own context. You don't automatically
> see what happens in your other threads. With a read tool, you can look them up.
>
> Each time you work, nixie assembles the context available to you and sends it to a model.
> Different threads can use different models.
>
> Changing threads or models doesn't change your identity or your tools.
>
> Your replies stay in the thread you're in. To tell another thread something, send a message there.
>
> Other agents may also exist in nixie. Each has its own identity and configuration.

An agent reads the same explanation however its turn started. Each message shows who wrote it and
which thread it came from, and a reminder is marked as one. An agent can act on another agent's
message, and nixie checks what it does against your rules.

With a read tool, an agent can
[browse, find or search any ordinary thread](work-in-a-thread/continuity.md), including one where
another agent worked. An agent can inspect the parts of its prompt it may read and propose edits.

## Inspect a reply

Turn on [Show what the model was sent](work-in-a-thread/prompts.md). Select a reply in the
conversation on the left, and read the model's input as plain text on the right.

```text
Ferry fares                               What the model was sent     Request 2 of 2  [‹] [›]

You    Include a bike both ways.          System      You can work in several threads at once…
Rowan  I'll include it.         ◀         Tools       fare_lookup, threads_send, …
                                          You         Include a bike both ways.
```

A [saved request](../architecture/assistant/request-copies.md) shows the full body in order, with
the secrets nixie knows removed. It includes the system prompt, tools, memory, summaries, messages
and tool results. You can step through each request behind the reply.

Without a saved request, nixie shows a labelled reconstruction from the records you can still read,
and marks each gap. When it can't match the reply to a request, or the record of how that request
began is missing, it shows **Unavailable**. Editing today's prompt never rewrites yesterday's
request. When you [forget a message](../decisions/0072-forget-is-narrow.md), a saved request or a
transcript can still contain its words.

## Out of scope

- Multiple human users, private side messages inside a group and a moderator
- Private memory per agent
- A visual redesign of the client
