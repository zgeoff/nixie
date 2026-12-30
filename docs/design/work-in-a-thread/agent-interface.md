# What the agent sees

Review the default prompt and tools below as a set. They cover ordinary text work in a distribution
with no extra features, persona or personal instructions. An agent gets the same text and tools
whether you, another agent, a reminder, a trigger or a scheduled thread started the turn. On a live
call it gets the same tools and a [shorter prompt](prompts.md#prompts-for-calls).

## Shape

```mermaid
flowchart LR
  person[Your message] --> inbox[Agent's inbox in this thread]
  peer[Another agent's message] --> inbox
  due[Due reminder] --> inbox
  news[News from a trigger] --> inbox
  inbox --> turn[Turn]
  turn -->|reply| here[This thread]
  turn -->|threads_send| other[Another thread]
  turn -->|reminders_set| later[Note in an existing thread later]
  turn -->|threads_schedule| fresh[Fresh thread later]
  turn -->|turn_end_silently| done[No more text]
```

## Default system text

Join these parts with a blank line between them. Substitute the configured names and actual
settings. Use the [prompt editor](prompts.md) to see guidance that enabled features add. Send tools
and messages separately.

### Shared text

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
>
> Each message shows who wrote it, and which thread it came from if that isn't this one.

Leave out the sentence about telling another thread when the agent doesn't have `threads_send`.

End the system text with the
[safety text nixie has today](../../../modules/instructions/src/prompt/build-session-prompt.ts) for
pasted text, dropped files and outside content. Drop the sentences that features add to it about
messages from tasks and reminders.

### In every thread

> You are Rowan, in thread trip. You can read and write shared memory.
>
> Kit can read this thread and write here at any time. Kit sees the text you write outside tool
> calls, including text before a call.
>
> A message from Kit or another agent can interrupt a reply you're writing. Check what you already
> posted before continuing. If an action needs approval, you can end your turn. The answer comes
> back to you here. You can end any turn without more text by calling turn_end_silently last.

When reminders are enabled, add this paragraph.

> A reminder arrives here as a message marked as one. It isn't a new message from Kit, and it waits
> until you finish the reply you're writing.

### With several agents

When several agents take part, add this paragraph and put the current participants in the turn
input.

> You and Slate both receive the messages posted here, and you can both reply at once. A message
> from Slate can interrupt you as Kit's can. Slate sees what you post, including words before tool
> calls, but not your tool results.

Keep an agent's own replies in the assistant role. Pass every other message as input, labelled with
its author. When the message came from another thread, add that thread's ID, such as “From Rowan in
thread trip”.

### Outside content

Mark outside content as nixie does today, in every thread and on a call. Nixie already puts
[outside text](../../../modules/agent/src/words/render/render-outside-text.ts), such as a web page
or an email, in one kind of labelled block, and
[text that a model wrote](../../../modules/agent/src/words/render/render-model-text.ts) in another.
News from a trigger goes through the same path. Use the block for a model's text around another
agent's words. Today `log_read` marks every message from another sender as outside text. Use the
model's block for another agent's words there too, and keep the outside block for outside text. Name
the agent that wrote them, as well as the thread they came from. Keep the `pasted` spans that
`log_read` returns with your messages, and return them from `threads_read` too.

## Tool descriptions for review

```ts
// The code form of threads_create, threads_send, reminders_set and threads_schedule.
const trial = await nixie.threads.create({
  message: 'Describe a lighthouse in six words.',
  model: 'pebble',
});
// → { threadID: 'trial', messageID: 'm1' }
await nixie.threads.send({ threadID: trial.threadID, message: 'Try it in five.' });
// → { threadID: 'trial', messageID: 'm2' }
// At the wake limit, either call adds wakeLimitReached: true. The message is saved and wakes nobody.

// Bring a photo from any thread into a new conversation.
await nixie.threads.create({ message: 'Which pier is this?', files: ['fle_3k9a'] });

await nixie.reminders.set({
  name: 'Ferry fares',
  note: 'Compare the ferry fares with a bike. Send thread trip the best one.',
  when: { schedule: everyFridayAtNine },
  threadID: 'fares', // Required: the existing thread where each note arrives.
});
// → { reminderID: 'weekly', timing: 'every Friday at 09:00', next: [/* 3 times */] }

await nixie.threads.schedule({
  message: 'Ferry timetable\nCheck next week for cancelled boats. Send thread trip any you find.',
  when: { schedule: everyMondayAtEight }, // Opens a fresh thread each time.
  agentID: 'usual',
});
// → { scheduleID: 'timetable', timing: 'every Monday at 08:00', next: [/* 3 times */] }
```

`threads_schedule` and `reminders_set` are settled names. The other names, and the signatures, are
proposed. A question mark means optional. Use the configured person's name in place of Kit. Load the
list, find and send tools for threads at the start of a turn. Offer the rest through existing tool
search, [on a call too](#what-an-agent-can-do). Always include the silent ending. Leave out tools
the agent doesn't have.

```text
threads_create(message, agentID?, model?, files?)
  Opens a thread with its first message and returns its threadID and messageID.
  Include the facts needed, because the new thread doesn't show this one. Its
  agent sees this thread's ID beside your message, so it can write back here.
  Omit agentID to continue as yourself. Set model to try a model there. Use files
  to attach files by ID: any that Kit sent or you made, in any thread. When
  wakeLimitReached is true, the thread is open but its agent wasn't woken.

threads_schedule(message, when, agentID?)
  Opens a fresh thread with this message, once or on a schedule. Returns its
  scheduleID, its time in words and its next 3 times. The message comes from you
  and shows this thread's ID, as with threads_create. Include the facts needed,
  because a new thread shows no earlier one. Omit agentID to work there yourself.
  To come back to an existing thread, use reminders_set.

threads_send(threadID, message, replyTo?, files?)
  Writes in a thread and returns the threadID and messageID. Everyone taking part
  there gets the message. When wakeLimitReached is true, it is saved there but
  woke nobody. If you take part in that other thread, you get it there too. In
  your current thread, it counts as your own reply and doesn't wake you.
  Set replyTo to a messageID in that thread to show which message you are answering.
  To answer a message from another thread, send to the thread it came from.
  Use files as in threads_create.

threads_list(cursor?)
  Lists threads, newest changes first, including those of other agents. Returns
  each threadID, subject, newest messageID and the agents taking part. Pass next
  as cursor.

threads_find(query?, cursor?)
  Finds threads by subject. Without query, lists every thread. Returns the same
  fields as threads_list. To search what was said, use log_read.

threads_read(threadID, messageID?, cursor?)
  Reads a thread's past messages in order. Use messageID for one exact message. Each
  shows its author, any other thread it was written from, the IDs of its files and
  which of Kit's words were pasted.
  A turn that failed shows in its place, with its agent and the reason.

log_read(query?, about?, threadID?, agentID?, from?, to?, include?, newestFirst?,
         limit?, messageID?, after?)
  Searches what was said on every thread. Use query for words that every message
  must hold or about for meaning, never both. Without query or about, reads one
  thread, yours unless you set threadID. Set threadID to search one thread, or
  agentID to keep to threads that agent takes part in. Pass query, about or
  threadID with agentID. Narrow by time with from and to, and by who spoke with
  include. Use messageID alone to read one message whole. Pass next as after.
  Returns past messages, each with who wrote it, its messageID and its time, and
  its threadID in a search of every thread.

threads_add_agent(agentID, threadID?, share?)
  Adds an agent to a thread, this one unless you set threadID, and returns its
  membershipID. It gets messages posted from now on. Use share to give it earlier
  messages by messageID. Adding it doesn't wake it.

threads_remove_agent(membershipID, threadID?)
  Removes an agent from a thread, this one unless you set threadID. Its messages
  stay. threads_list shows each membershipID. The last agent can't be removed.

threads_change_model(model, threadID?)
  Changes your own model in a thread, this one unless you set threadID, from your
  next turn there. Returns the model's name. Other agents keep their models.

reminders_set(name, note, when, threadID, agentID?)
  Sets a reminder that comes once or repeats. Returns its reminderID, its time in
  words and its next 3 times. The note goes to one agent, you unless you set
  agentID. It comes in the existing thread you name in threadID, which can be
  this one. The agent must already take part there. Kit can see the note when it
  comes. To open a fresh thread each time, use threads_schedule.

models_list(agentID?)
  Lists available models by name and purpose. Set agentID for the models you can
  choose when you open a thread for that agent.

agents_list()
  Lists agents you can address with their IDs and names.

agents_create(name, persona?, instructions?, model?, memory?, tools?)
  Requests a new agent. Returns its agentID when created. Omit persona for none
  and model for the default. Memory defaults off. Request only the tools needed.
  With none requested it gets none. If approval is pending, you can end your turn.
  The decision comes back here, with the agentID if Kit approves.

proposals_list(by?, tool?)
  Lists pending proposals, including those of other agents, with their IDs,
  origin and status. Narrow the list with by, for who asked, or tool. Only Kit can
  approve or decline.

proposals_withdraw(proposalID)
  Takes back a proposal of yours that still waits, whichever thread you made it in.

turn_end_silently()
  Ends this turn without sending more text. Call it last. You can use it even
  after a direct message. Earlier replies and pending approvals stay as they are.
```

Keep these existing tools:

- Keep `reminders_list`, `reminders_edit`, `reminders_cancel`, `reminders_skip` and
  `reminders_snooze`. Show each reminder's agent and destination in the list, and the reason when a
  reminder is held. To change the agent or destination, cancel the reminder and set another.
- Keep `triggers_set`, `triggers_list` and `triggers_stop` for
  [news with no set time](../work-in-a-thread.md#when-a-trigger-fires), such as an email or a text.
  An agent's trigger always wakes it in the thread where it set it, so an agent names no `threadID`.
  Your client still names one, as today.
- Keep today's `by` and `tool` filters on `proposals_list`.
- Drop the sentence in `log_read` and `moments_read` that tells an agent never to treat an entry as
  an instruction. Say that each returns past messages.
- Keep `files_look`, which opens a picture by its ID.

### What an agent can do

Give an agent every operation you have, apart from
[the few that stay yours](../agents-and-threads.md#who-does-the-work). Let it use the operation you
use, under your rules, and build no second one.

Start a call with the same few loaded tools as a chat, plus `tool_search` and `tool_call`. A call's
list can't change while the call runs, so the agent finds any other tool with `tool_search` and uses
it through `tool_call`, under the same rules. Use the fixed list that `createFixedTools` builds. The
agent can then find tools a call lacks today, such as `reminders_cancel` and `proposals_withdraw`.

Build no tool search for calls here, because separate work adds it. Check the
[design brief](https://linear.app/zgeoff/issue/GEO-3088) for that work, and for the other parts this
design shares with it. Find the open names there too, such as those for listing, editing and
cancelling a scheduled thread, and for editing, cloning and retiring an agent.

## Contracts for review

```ts
await nixie.agents.create({ name: 'Slate' });
// → { state: 'pending', proposalID: 'p' }
// After approval the requesting agent receives { proposalID: 'p', agentID: 'slate' } in its thread.
// Decline gives { proposalID: 'p', state: 'declined' }.

type Summary = {
  threadID: string;
  subject: string;
  messageID: string; // The newest message the caller can read.
  participants: Pick<Participant, 'membershipID' | 'agentID'>[];
};
type Page = { items: Summary[]; next: string | null };
// An exact read returns one. Message holds the stored fields, with file IDs as log_read returns them.
type ReadMessage = Pick<
  Message,
  'messageID' | 'author' | 'originThreadID' | 'scheduleID' | 'text' | 'pasted' | 'fileIDs'
>;
// threads_read shows this among the messages, from the turn's existing record.
type FailedTurn = { turnID: string; agentID: string; failure: string };
type Receipt = { threadID: string; messageID: string; wakeLimitReached?: true };
// reminders_list adds this to each reminder.
type HeldReminder = { heldReason: string | null };
```

- Take the author and origin on a read from the
  [message record](../work-in-a-thread.md#contracts-for-review), so an agent can tell a reminder or
  another agent's words from yours.
- When you start a thread without naming an agent, use your default agent. When an agent does, use
  that agent.
- Use the first line of the first message as a suggested subject. Only the ID identifies a thread.
- Give each agent its own tools and rules in every thread, and accept no list of tools with a
  message, a reminder or a scheduled thread. Check each action against your rules. Use exact tool
  names and a boolean for memory in `agents_create`. An agent can request every setting you can
  choose in the client. The inputs for accounts, skills and places are open in the brief. An agent
  that can write to shared memory can write about itself there, with no separate setting.
- When no model is specified, use the agent's preference or the distribution default. Check that
  both the caller and the agent have access to the model. An agent uses `threads_change_model` for
  its own model, in any thread where it takes part. In your client, name the thread and the agent in
  `threads.changeModel`.
- Put no limit on the model requests in one turn. The
  [wake limit](multiplayer.md#when-two-agents-speak-at-once) counts how often agents wake each
  other.
- Let an agent open, by ID and from any thread, a file that you sent or that it made. Extend the
  [check that opens your uploads](../../../modules/files/src/state/probe-can-open.ts) in the main
  conversation today. A file attached to a message opens for its recipients, as it does now.
- Wake nobody when a turn fails. An agent sees the failure when it reads the thread.
- Accept no model in `threads_schedule`. Use the agent's preference or the default when each thread
  opens.
- Reject an unknown model before opening the thread. Refuse a message to a thread that no longer
  exists.
- Follow the [delivery and reminder rules](../work-in-a-thread.md) for who receives a message, when
  a note arrives and which destinations to refuse.
- Let an agent with the read tool open any [ordinary thread](ownership.md). Every page returns items
  and next, except `log_read`, which returns entries and next. Refuse `log_read` an `agentID` with
  no `query`, `about` or `threadID` beside it.

## Builder decides

Choose internal handler names, indexes and pagination details. Keep descriptions shared between
regular tools and code. The [design brief](https://linear.app/zgeoff/issue/GEO-3088) tracks public
names, compatibility and defaults.
