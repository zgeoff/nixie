# Picking up where you left off

When work finishes, your assistant can decide whether to say anything. You can ask about the result
later, even if you changed the subject or the assistant shortened its transcript. The assistant can
find the answer without repeating the work.

## An evening and a morning

You ask your assistant to compare two Saturday sailings, including the bike. The assistant starts a
check. You spend the next hour debating whether a tandem counts as one bike.

Overnight the check returns a comparison to the trip chat. Your assistant wakes, reads it and ends
the turn silently. You get no message. In the morning you ask which boat to take.

> I'd take the morning boat. It's $42 with the bike. The evening one looks cheaper at $36, but the
> bike costs another $12.

You can [inspect the input](../agents-and-threads.md#inspect-a-reply) behind that reply. If the
agent still needs approval to read a booking, it can point to the existing card. If the question
could mean either the boats or the cabins, the agent can ask which you mean. Nixie needs no rule for
choosing those words.

## Decisions

- Return the result of immediate work to the calling assignment and wake it by default. Scheduled
  work returns its result without a wake by default. Preserve explicit settings.
- Let an agent end **any** turn silently, including a turn in which you wrote to it.
- Inherit the caller's permitted tools when the same agent starts work. The
  [assignment limits](ownership.md#changes-during-work) still apply.

## Shape

```mermaid
flowchart LR
  chat[Trip chat] -->|brief| check[Fare check]
  check -->|none| local[Keep outcome on work]
  check -->|next-turn| inbox[Calling assignment inbox]
  check -->|wake| inbox
  inbox -->|wake or next question| reader[Check access]
  reader --> turn[Chat turn]
  turn -->|look up earlier work| reader
  turn -->|reply| history[Trip conversation]
  turn -->|finish silently| endTurn[Turn complete]
```

## Contracts

Use the host to identify the calling agent and the assignment that should receive the result. The
names in these alternative calls are provisional.

```ts
await nixie.threads.create({ message: 'Compare Saturday sailings including one bike.' });
// → { threadID: 'fares', startMessageID: 'request', returnOn: 'wake' }

// If the caller needs no turn now, the answer can wait in its inbox.
await nixie.threads.create({
  message: 'Compare Saturday sailings including one bike.',
  returnOn: 'next-turn',
});
// → { threadID: 'fares', startMessageID: 'request', returnOn: 'next-turn' }
```

| Choice      | What the caller receives                                                                | What you see                      |
| ----------- | --------------------------------------------------------------------------------------- | --------------------------------- |
| `wake`      | The outcome and a wake, subject to existing wake limits                                 | Whatever the agent chooses to say |
| `next-turn` | The outcome without a wake. A turn already in progress can read it on its next request. | No automatic post                 |
| `none`      | No return. Keep the outcome on the work.                                                | No automatic post                 |

A returned result goes to the calling assignment alone and posts nothing. The agent doing the work
can also [write to the caller's thread](../work-in-a-thread.md#write-to-another-thread). That
message reaches you and every participant, and the return choice above has no effect on it. When the
agent has nothing to add to that message, it ends the work silently and the caller receives only the
status. For new work, apply the return choice even when an agent ends work with a reason. With
`none`, send no completion notice to the caller. For existing work, follow the
[upgrade rules](ownership.md#compatibility).

### What a silent finish means

Let the agent call `turn_end_silently({})` last, even with no tools granted for work. Ending a turn
requires no permission. Remove the refusal based on who wrote the input from both the tool
description and the loop. Record the turn as successfully finished. Send no extra text and make no
extra model request to demand a reply.

- Keep the user's original message, any earlier replies and the results of tools that ran. Never
  omit a user message from the next transcript just because the agent stayed silent.
- A turn can finish while the assignment waits for an approval. Complete the assignment only when
  its existing completion rules allow it.
- When the assignment finishes without a final reply, return its completion status under the same
  delivery choice, for example `{ threadID: 'fares', state: 'finished' }`. Never promote an earlier
  progress message to a final reply.
- A failed, interrupted or empty provider response is not an intentional silent finish. Keep failure
  notices, outstanding approvals and previously committed sends independent of the choice to speak.
- Record a silent finish for inspection. Leave no empty bubble, synthetic acknowledgement or stuck
  typing indicator in the conversation.

### Finding earlier work

```ts
// Browse with threads.list({}), or find a thread by its subject.
await nixie.threads.find({ query: 'Saturday sailings' });
// → { items: [{ threadID: 'fares', subject: 'Saturday sailings', state: 'finished', messageID: 'r1' }], next: null }

await nixie.threads.read({ threadID: 'fares', messageID: 'r1' });
// → { messageID: 'r1', text: 'Morning $42 with the bike. Evening $36, plus $12 for the bike.' }

// Search what was said on every ordinary thread. Add threadID to search one thread, or agentID to
// keep to threads that agent takes part in.
await nixie.log.read({ query: 'bike' });
// → { entries: [{ messageID: 'r1', threadID: 'fares', who: 'assistant', sentBy: { thread: 'fares' },
//       atMs: 1790000000000, text: 'Morning $42 with the bike. Evening $36, plus $12 for the bike.',
//       isCut: false }], next: null }
```

- Keep the original request and recipient on the assignment. Use the existing delivery record for
  the final reply reference. Do not pass raw tool results or private files.
- Derive a bounded list of open work and recent outcomes linked to this assignment when assembling
  turn input. Give the agent the subject, current state and a reference. Keep changing facts out of
  the system prompt. No diary, polling loop or briefing model is needed.
- Use that list to limit only what arrives automatically. An agent with a read tool can
  [look up any ordinary thread](ownership.md#reading-a-conversation), including results that were
  never returned to it. Leave out [what only you can see](ownership.md#reading-a-conversation)
  before counting, ranking or paging. Return the newest changes first when browsing.
- Resolve the exact message named in a read. Distinguish an unavailable result from unfinished work.
  Include the waiting reason and a reference to the card when
  [an approval is pending](ownership.md#a-concrete-tool-check).
- Reserve room for the user's input. Use a short reference when a result is too large. Keep omitted
  deliveries unread. A search never moves the reading position. The original result remains
  discoverable after an unrelated turn or compaction.

## Recovery

Start work under the step's existing action key. Save the recipient at start. On retry, return the
same thread and assignment. Deduplicate each return by completed assignment and recipient, including
a status with no message. Mark deliveries as read in the same transaction that saves the turn input.
If a context read fails, leave them unread.

When [membership changes](multiplayer.md#contracts-for-review), keep the result with the original
recipient. Show the user a link back beside the original request, outside every agent's context. On
a follow-up, let the agent look up other threads with its own read tools. If the recipient has
ended, keep the outcome with the work. Only a message explicitly addressed to a standing instruction
goes to its next occurrence. Still notify the user of a scheduled failure. Recheck access on
resumption and never recover missing context from saved provider requests.

## Checks for the integrated build

1. Return an immediate result across a restart. Expect one assignment, one delivery and one wake in
   an idle chat. Let the agent finish silently. Expect no visible post.
2. Repeat with `next-turn` and `none`. Check both delivery and wake counts.
3. Send a direct message and end silently. The next request still contains the message. A pending
   approval, prior reply or failed request keeps its own outcome.
4. Talk about the tandem first, then compact the chat. With a full context budget, recover both
   fares by lookup without starting another comparison.
5. Invite a reviewer after the comparison. Confirm that the earlier result stays out of the
   reviewer's context until the reviewer looks it up with a read tool. With `tools: []`, confirm
   that the reviewer cannot look anything up.
6. From a check, send a message to the thread named in its brief, then end silently. Expect one post
   there, one wake for each participant that isn't already working, and a status returned under the
   check's return choice. Restart after the send and expect no second post. Repeat without
   `threads_send` in the check's tools. Expect a refusal and no post.
7. Finish a check with a final reply and no message sent. Expect the reply in the check's thread and
   no post in any other. Ask for progress twice while approval is pending. Expect one card.

## Builder decides

Choose internal query shapes and indexes. Set the context budget in distribution configuration. The
[design brief](https://linear.app/zgeoff/issue/GEO-3088) tracks the remaining choices.
