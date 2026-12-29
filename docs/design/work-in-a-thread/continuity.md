# Picking up where you left off

Your assistant can finish something and decide whether to say so. You can ask about it later, even
if you changed the subject or the assistant shortened its transcript. The assistant finds the answer
in the messages without repeating the work.

## An evening and a morning

In Trip you ask your assistant to compare two Saturday sailings, including the bike. The assistant
opens a thread called Ferry fares and works there. You spend the next hour in Trip debating whether
a tandem counts as one bike.

Overnight the assistant writes both fares in Ferry fares and ends its turn. It sends nothing to
Trip. In the morning you ask in Trip which boat to take. The assistant finds Ferry fares, reads the
comparison and answers.

> I'd take the morning boat. It's $42 with the bike. The evening one looks cheaper at $36, but the
> bike costs another $12.

You can [inspect the input](../agents-and-threads.md) behind that reply. If your question could mean
either the boats or the cabins, the assistant can ask which you mean. Nixie needs no rule for
choosing those words.

## Decisions

- Give each agent in a thread one ongoing context there, however the thread began.
- Send nothing to another thread automatically when an agent stops working. The agent writes there
  with `threads_send`, or stays silent.
- Let an agent end **any** turn silently, including a turn in which you wrote to it.

## Shape

```mermaid
flowchart LR
  you[You] --> trip[Trip]
  trip -->|threads_create| fares[Ferry fares]
  fares -->|reply stays here| history[Saved messages]
  fares -->|threads_send, if useful| trip
  trip -->|find and read| history
  trip -->|answer| you
```

## Contracts

```ts
// In Trip. Without agentID, the same agent works in the new thread.
await nixie.threads.create({
  message: 'Ferry fares\nCompare Saturday sailings including one bike.',
});
// → { threadID: 'fares', messageID: 'request' }

// In Ferry fares, only if the agent decides that Trip should hear now.
await nixie.threads.send({ threadID: 'trip', message: 'Morning boat. $42 with the bike.' });
// → { threadID: 'trip', messageID: 'fare-note' }
```

- Return from both calls once the message is saved. Neither waits for an answer. At the wake limit,
  say in the receipt that the message woke nobody.
- Show the new thread's agent who wrote the first message and which thread it came from, so it knows
  where to write back.
- Deliver a sent message as an [ordinary message](../work-in-a-thread.md) to everyone in the
  destination, with its author and source thread.
- Continue the same context when you write in Ferry fares later. Keep the agent, its model there and
  its earlier messages.
- Keep talking while an approval is pending. The answer goes to the agent that asked, and the
  original action resumes under [its own key](ownership.md#commit-and-replay).

### What a silent finish means

Let the agent call `turn_end_silently({})` last, even with no other tools. Record the turn as
successful. Send no extra text and make no extra model request to demand a reply.

- Keep your message, earlier replies and tool results in the agent's context.
- Leave pending approvals and messages already sent as they are.
- Treat a failed, interrupted or empty provider response as a failure, and show its usual notice. An
  agent that reads the thread sees the failed turn and its reason. The failure wakes nobody.
- Record the silent finish for inspection. Leave no empty bubble or typing indicator in the
  conversation, and tell no other agent.

### Finding earlier work

```ts
// Browse with threads.list({}), or find a thread by its subject.
await nixie.threads.find({ query: 'ferry fares' });
// → { items: [{ threadID: 'fares', subject: 'Ferry fares', messageID: 'r1',
//       participants: [{ membershipID: 'host', agentID: 'usual' }] }], next: null }

await nixie.threads.read({ threadID: 'fares', messageID: 'r1' });
// → { messageID: 'r1', author: { kind: 'agent', agentID: 'usual' }, originThreadID: null,
//     text: 'Morning $42 with the bike. Evening $36, plus $12 for the bike.' }

// Search every ordinary thread. Add threadID or agentID to narrow the search.
await nixie.log.read({ query: 'bike' });
// → { entries: [{ messageID: 'r1', threadID: 'fares', who: 'assistant', sentBy: { thread: 'fares' },
//       atMs: 1790000000000, text: 'Morning $42 with the bike. Evening $36, plus $12 for the bike.',
//       isCut: false }], next: null }
```

- Let an agent with a read tool look up [any ordinary thread](ownership.md#reading-a-conversation).
  Return the newest first when browsing.
- Let the agent [open by ID](ownership.md#opening-a-file) a file you sent or it made, from any
  thread.
- Read the exact message named. Say when a message is unavailable.
- Put no list of recent work in the agent's input. It has its own history, the messages sent to it
  and lookup.
- Reserve room for new messages when assembling a turn. If one is too large, include a short
  reference to it. Keep any message left out unread. A lookup never moves the reading position.

## Recovery

Save each new thread or sent message under the action key of the step that requested it. A retry
returns the same IDs and delivers nothing twice. Mark messages read in the transaction that saves
the turn's input. If reading the context fails, leave them unread. Recheck access when a turn
resumes, and never rebuild missing context from saved provider requests.

## Accepted risks

- **An agent can forget to write back.** Trip then shows no news. You can open Ferry fares, ask in
  Trip or have the agent [set a reminder](agent-interface.md) to look again.
- **An agent can miss earlier work and repeat a lookup.** You see both threads and can point it to
  the first. Before it repeats an action, the agent's
  [usual rules](ownership.md#changes-during-work) still apply.

## Checks for the integrated build

1. Create a thread from Trip, restart, then let the agent reply there and stop. Expect one thread,
   one first message, and no post or wake in Trip.
2. Repeat with a `threads_send` to Trip and restart after it. Expect one post in Trip and one wake
   for each participant there that is idle.
3. Send a direct message and let the agent end silently. Expect the next request to contain your
   message.
4. Talk about the tandem, then compact Trip. Ask which boat to take. Expect the agent to recover
   both fares by lookup without starting another comparison.
5. While an approval is pending, ask an unrelated question, then ask for progress twice. Expect
   answers and one card. Approve after a restart. Expect one action and the result in the same
   context.
6. Invite a reviewer to Trip. Expect the comparison to stay out of the reviewer's input until it
   looks it up. Give a second reviewer no read tool, and expect its lookup to be refused.

## Builder decides

Choose internal query shapes and indexes. Set the context budget in distribution configuration.
