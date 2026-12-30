# How messages and reminders reach a thread

An agent works by taking turns in ordinary threads. A turn starts when a message, a reminder, news
the agent set a trigger for, or the result of an earlier action arrives. The agent can reply, use
its tools, write to another thread, set a reminder, schedule a new thread or end silently. Nixie
keeps one continuing context for each agent in each thread, so the agent that asked for approval on
Friday is still there to answer you on Monday.

## Decisions

- [Agents work in ordinary threads, without tasks](../decisions/0081-conversation-and-work.md).
- [Several agents can participate together](../decisions/0082-agents-join-a-thread.md).
- Agents tell other threads things by sending ordinary messages.
- A reminder brings a note to an existing thread. To start in a fresh thread each time, schedule the
  thread with its opening message.
- One agent can work in many threads and use a different model in each.
- The rules are the same however many agents are in a thread.
- An agent can do [whatever you can](agents-and-threads.md#who-does-the-work), in any thread and on
  a live call, as far as its tools and your rules allow.
- A turn can make any number of model requests. The wake limit caps how many times in a row agents
  can wake each other, and doesn't count the requests in a turn.
- Old tasks become ordinary threads, with their agent's normal tools and accounts.
- Agents share nixie's memory when you turn it on for them.

## Shape

```mermaid
flowchart LR
  message[Message from you or an agent] --> history[Thread history]
  reminder[Due reminder] --> history
  trigger[News from a trigger] --> rowan
  history --> rowan[Rowan's inbox]
  history -->|messages only| slate[Slate's inbox]
  rowan --> turn[Rowan's turn]
  turn -->|reply| history
  turn -->|threads_send| other[Another thread]
  schedule[Due scheduled thread] -->|opens| other
  turn --> action[Action]
  action -->|result, even after a late approval| rowan
```

A due reminder goes to one agent's inbox, and so does news from a trigger. Slate has turns and
actions as Rowan does, and the diagram leaves them out.

## Walkthrough

Rowan and Slate are both in Trip. Rowan's tools include fare lookup, booking lookup, threads and
reminders. Reading a booking needs your approval. The agents choose what to say and where, so your
threads can read differently. Delivery, approvals and restarts always follow the contracts below.

1. **Ask in Trip.** On Wednesday you ask Rowan to check the ferry fares now and each Friday. Rowan
   opens Ferry fares with a request for today's comparison, and sets a reminder there for the
   Fridays. In Ferry fares, Rowan compares the fares and sends the best one to Trip.
2. **Chat while the reminder comes due.** On Friday at 08:59 you ask in Ferry fares why bikes cost
   extra. The reminder comes due while Rowan is writing. Rowan finishes the answer, then takes the
   note.
3. **Leave the approval waiting.** Rowan asks to read your booking and ends the turn. You ask how
   long the crossing takes, and Rowan answers in the same thread. The request stays as it was.
4. **Restart, then approve.** The card still names the original action. Rowan reads the booking once
   and gets the result in Ferry fares.
5. **Hear about it in Trip.** Rowan writes both fares in Ferry fares, sends the best one to Trip and
   ends silently. You see one more message in Trip. Slate and Rowan each receive it there, and
   either may reply.
6. **Ask later.** On Monday you ask in Ferry fares why the evening boat was dearer. Rowan answers
   from the same context, with the same tools.

## Contracts for review

Use `threads.schedule` to open a fresh thread each time, and `reminders.set` to bring a note to an
existing thread. The other names, and the signatures, are proposed. Read the full tool descriptions
in the [agent interface](work-in-a-thread/agent-interface.md).

```ts
// Rowan, in Trip. The host records Rowan as the author and Trip as the origin.
// Rowan starts today's comparison there at once.
const fares = await nixie.threads.create({
  message: "Ferry fares\nCompare today's ferry fares with a bike. Send thread trip the best one.",
});
// → { threadID: 'fares', messageID: 'm1' }

// The reminder covers the Fridays after that.
await nixie.reminders.set({
  name: 'Ferry fares',
  note: 'Compare the ferry fares with a bike. Send thread trip the best one.',
  when: { schedule: everyFridayAtNine },
  threadID: fares.threadID, // Required: the existing thread where each note arrives.
});
// → { reminderID: 'weekly', timing: 'every Friday at 09:00', next: [/* 3 times */] }

// Rowan, in Trip, outside the walkthrough. Each Monday opens a fresh thread with this message.
await nixie.threads.schedule({
  message: 'Ferry timetable\nCheck next week for cancelled boats. Send thread trip any you find.',
  when: { schedule: everyMondayAtEight },
  agentID: 'usual', // Rowan's ID. Who works in each new thread. Optional, as in threads.create.
});
// → { scheduleID: 'timetable', timing: 'every Monday at 08:00', next: [/* 3 times */] }

// Rowan, in Ferry fares. The call returns once the message is stored, and waits for no reply.
await nixie.threads.send({ threadID: 'trip', message: 'Morning boat. $42 with the bike.' });
// → { threadID: 'trip', messageID: 'm7' }
// At the wake limit, the receipt also says that nobody was woken.

// You, from the client, on any day.
await threads.send({
  threadID: 'fares',
  membershipVersion: 1, // From the thread as you saw it when you wrote.
  message: 'Why was the evening boat dearer?',
});
// → { threadID: 'fares', messageID: 'm9' }
```

```ts
// The conversation feature owns these records.
interface Thread {
  readonly threadID: string;
  readonly membershipVersion: number; // The client sends the version you saw when you wrote.
  readonly participants: readonly Participant[];
}
interface Participant {
  readonly membershipID: string; // New each time an agent joins.
  readonly agentID: string;
  readonly inboxID: string; // One inbox and one context for as long as the agent takes part.
  readonly model: string | null; // null uses the agent's preferred model.
}
interface Message {
  readonly threadID: string;
  readonly messageID: string;
  readonly author:
    | { readonly kind: 'user' }
    | { readonly kind: 'agent'; readonly agentID: string }
    | { readonly kind: 'reminder'; readonly reminderID: string };
  readonly text: string; // For a reminder, today's wording: name, note, set time and any lateness.
  readonly pasted?: readonly PastedSpan[]; // What you pasted or dropped in, as a message keeps it today.
  readonly fileIDs?: readonly string[]; // The files sent with it, as a message keeps them today.
  readonly originThreadID: string | null; // The thread the author wrote from, if another one.
  readonly scheduleID: string | null; // On the opening message of a scheduled thread.
  readonly replyTo: string | null;
  readonly recipientMembershipIDs: readonly string[]; // Who gets it as input. Others can read it.
}

// The reminders feature adds two fields to the `name`, `note` and `when` it stores today.
interface ReminderDestination {
  readonly agentID: string; // The one named, else the agent that set it, or your default agent if you did.
  readonly threadID: string; // An existing thread where that agent takes part.
}

// The conversation feature owns this record.
interface ScheduledThread {
  readonly scheduleID: string;
  readonly author: { readonly kind: 'user' } | { readonly kind: 'agent'; readonly agentID: string }; // Who last wrote the message.
  readonly setBy: ScheduledThread['author']; // Who made the schedule. Never changes.
  readonly originThreadID: string | null; // Where the author wrote the message, if in a thread.
  readonly agentID: string; // The one named, else chosen as threads.create does, when scheduled.
  readonly message: string;
  readonly when: { readonly at: number } | { readonly schedule: Schedule }; // As a reminder's.
}
```

### Deliver a message

- Store a message and its deliveries in one transaction. Deliver it once to each recipient. A retry
  returns the original receipt, even after the participants change.
- When you post, always interrupt a recipient's draft. When another agent posts, or a message comes
  from another thread, interrupt it only within the
  [wake limit](work-in-a-thread/multiplayer.md#when-two-agents-speak-at-once). Never replay a tool
  because of an interruption.
- Keep the files, pasted spans, time zone and written time that you can send with a message today,
  as optional fields on the client's `threads.send`. Require `membershipVersion` in every thread.
- An agent's own reply joins its history and never wakes that agent.
- Any turn can end silently. Record the silence as a successful turn, send nothing and ask for
  nothing more.
- Record the author and origin from the authenticated caller. An agent can act on what another agent
  asks, in this thread or from another one, and each action goes through your rules.

### Write to another thread

- Let an agent with `threads_send` write to any ordinary thread. It needn't take part there, and
  writing there doesn't add it.
- Deliver to everyone taking part when the message commits, including the same agent's context
  there. Treat it as another agent's post, and count it toward the wake limit. Count the first
  message of a thread that an agent opens with `threads_create` too.
- Return a receipt that the message is stored. At the wake limit, wake nobody, show you the notice
  and say in the receipt that nobody was woken. Do the same for `threads_create`.
- Show the author and a link to the origin thread, so a recipient knows where to answer.
- Never post an agent's reply, result or status in another thread for it. Never wake the agent that
  opened a thread because a turn there ended.

### When a reminder comes due during chat

- Let the current draft finish. If a tool is running, give the agent the note with the turn's next
  model request, as nixie does today. Otherwise start a turn. Give waiting input in the order it
  arrived, so later chat can't push the note back.
- Deliver each due note once, to one agent. Store it with the timer's progress in one transaction,
  under a key made from the reminder and its due time.
- Show the note in the thread as a reminder. Never show it as your words, to you or to a model.
- Refuse to set a reminder without a `threadID`, or for a thread where the agent doesn't take part.
  If the agent has left or the thread is gone by the time the note is due, hold the reminder and
  tell you why. Give agents the same reason in `reminders_list`. Never add the agent to the thread
  or choose another one.
- Retry a delivery that fails. Never retry because the agent's work looks unfinished: nixie knows
  only that it delivered the note.
- Deliver the next note on time, even if an action from the last one still waits.
- When a reminder is cancelled, stop its future notes. Leave delivered notes, the turns they started
  and their pending actions alone.
- Keep today's recurrence, time zones, lateness, edit, skip and snooze behaviour. Editing the name,
  note or time keeps the destination.

### When a trigger fires

- Keep today's `triggers_set`, `triggers_list` and `triggers_stop`. Stopping a trigger ends its
  future news.
- Wake the agent that set the trigger, in the thread where it set it. An email or a text can fire
  one. When you set a trigger from the client, name the thread in `threadID`, as today.
- Deliver the news as today, marked as content from outside. It has no author in the thread's
  messages, and other agents there don't receive it.

### When a scheduled thread comes due

- Open a thread as `threads.create` does, with the stored message as its first message and the
  stored agent taking part. Start that agent's turn there.
- Apply a reminder's recurrence, time zone and [lateness rules](../architecture/assistant/times.md)
  first, to find which due times come and which pass. When several times were missed, the newest one
  comes or passes for them all.
- Open one thread for each due time that comes. Store the thread, its message and the timer's
  progress in one transaction, under a key made from the schedule and its due time. A retry or a
  restart then opens nothing twice.
- Show the opening message as written by whoever last wrote its text. An agent's message stays the
  agent's, even when you asked for the schedule. Link the schedule, which shows who set it, and the
  thread where the author wrote the message.
- If the stored agent is unavailable when the thread is due, open nothing, hold the schedule and
  tell you why. Never choose another agent. When you retire an agent, cancel its schedules
  [as proposed below](#designers-calls-and-assumptions).
- Start the wake count again, as a due reminder does.
- Open the next thread on time, even if work in the last one still waits.
- Let you and any agent with the tool list, edit and cancel schedules, under your rules. List each
  one's agent, message, author, next time and who set it.
- When someone edits the message, make them its author. An edit to the time keeps the author.
  Neither edit changes who set the schedule or gives anyone another's authority.
- Let an edit or a cancellation change only future threads. Leave threads already opened, their
  turns and their pending actions alone. To change the agent, cancel the schedule and make another.
- Store no tools, limits or approvals with a schedule. The agent works under its own at each turn.
- Build this in the conversation feature on the existing timers. Neither it nor the reminders
  feature depends on the other.

### Context and lookup

- Give an agent the messages it sent or received in this thread, its own tool results there and its
  own summaries of them. Keep other agents' tool results and instructions out.
- Let an agent with a read tool look up any ordinary thread. A lookup wakes nobody.
  [Reading limits](work-in-a-thread/ownership.md#reading-a-conversation) still apply.
- Show an agent each failed turn, with its reason, when it reads a thread. A failure wakes nobody.
- Let an agent use, by ID and from any thread, a file that you sent or that it made. It can bring a
  photo from Trip into a new thread this way.
- Choose the agent's model, instructions and tools again at the start of each turn. A change to the
  agent's settings takes effect on its next turn in every thread. A model chosen for one thread
  changes only that agent there, and stays when the preferred model changes.

### Actions and approvals

- An action belongs to the agent and thread that requested it. Send its result to that agent's inbox
  there, however late you approve it.
- Keep chatting while an action waits. A chat message, even one that quotes the card, never answers
  it. Only you can answer, on the card. An agent can withdraw its own waiting request from any
  thread.
- Resume an action after a restart under
  [its original key](../decisions/0068-an-action-runs-once-under-its-callers-key.md). Follow
  [send recovery](../decisions/0019-never-retry-a-possibly-sent-action-blindly.md) when nixie can't
  tell whether a send happened.
- Keep separate controls for interrupting a turn, cancelling a pending action, cancelling a reminder
  and cancelling a scheduled thread.
- Check every action against the agent's tools and your rules, however the turn started. Keep the
  [restrictions recorded on an existing action](work-in-a-thread/ownership.md#delegated-actions).

## Existing installations

- Keep every existing reminder's destination, and store that thread's ID with it. Do the same for a
  reminder that still waits for approval when you upgrade.
- Turn each task into an ordinary thread with the same history and agent. The agent works there with
  its normal tools and accounts, even if the task had fewer.
- Turn a task's timed start into a reminder when it reuses a thread, and into a scheduled thread
  when it starts fresh each time. A start that waits for an event is an open choice in the
  [design brief](https://linear.app/zgeoff/issue/GEO-3088).
- Drop today's [cap of 100 model requests](../decisions/0012-spending-stop.md) in a task's turn, and
  its setting. Keep the wake limit you set.
- Keep thread IDs, action keys, the approvals recorded on actions and pending questions. Replaying a
  store posts, sends and asks nothing new. A restored store
  [stays held until you resume it](../decisions/0079-a-restored-store-starts-held.md).
- Leave out of a lookup only what
  [lookups leave out today](work-in-a-thread/ownership.md#reading-a-conversation).

## Designer's calls and assumptions

- **A reminder must name its thread.** Refusing a call with no `threadID` shows the agent its
  mistake at once. For "remind me here at six", the agent passes the current thread's ID.
- **A scheduled thread starts the wake count again.** A weekly check could otherwise open at the
  wake limit and wake nobody.
- **A reminder waits for the draft, and a person's message interrupts the draft.** You are present
  when you write. A note can wait for one reply.
- **Each agent has its own actor.** In the
  [calendar experiment](work-in-a-thread/spikes/independent-work/results.md#calendar), two agents
  that shared an actor also shared a permanent approval. A new actor also escaped restrictions that
  named only the first agent, so [carry those over](work-in-a-thread/ownership.md) before a second
  agent starts.
- **The runner stays.** Its inboxes, delivery keys and step recovery already work without a task.
  Scripts keep their own internal execution, and count against the agent that started them.
- **Assumes one context can hold a waiting action and unrelated chat.** The earlier experiment used
  separate inboxes and doesn't show this. Run the first check below before porting other behaviour.
  If it fails, stop and bring the result back to this design.

These defaults are also proposed. Find the open choices in the
[design brief](https://linear.app/zgeoff/issue/GEO-3088).

| When you…                                    | Proposed behaviour                                                                                                                                        |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start a new installation                     | Start with one ordinary agent. Use the first thread for news that has no other destination.                                                               |
| Choose another destination for news          | Send new notices there. Change nothing else.                                                                                                              |
| Create or clone an agent                     | Show its model, persona, memory setting and requested access together. Grant only the access you approve. Never copy personal rules or pending actions.   |
| Approve an agent's request to create another | Approve the displayed configuration and access together. Neither agent gains more than the card shows.                                                    |
| Retire an agent                              | Choose another default first if necessary. Show its pending actions, reminders and scheduled threads, then cancel them. Never give them to another agent. |

## Checks for the integrated build

1. Follow the [walkthrough](#walkthrough) with a scripted model. Expect the note at its due time and
   after the draft, one booking read after the restart, and the same tools on every turn in Ferry
   fares. Expect one message in Trip for Wednesday and one for Friday. Expect no other thread, and
   no wake in Trip except from your request and those messages. Check the saved model inputs as well
   as the visible history.
2. Crash before and after a reminder's delivery commits. Expect one note in the thread it names, and
   no new thread. Repeat with a scheduled thread. Expect one new thread and one opening message for
   each due time that comes, linked to its schedule. Miss several due times and expect one thread at
   most for them all. Have an agent change the time of a schedule you wrote, and expect you as the
   author of the next message. Have it change the message, and expect the agent as the author and
   you as who set it. Cancel the schedule. Expect the threads already opened to stay as they were,
   and no more to open. Set a reminder without a `threadID` and expect a refusal.
3. Remove one of two agents from a thread before its reminder is due. Expect a held reminder, a
   notice to you and no note in the thread. Make a scheduled thread's agent unavailable before it is
   due. Expect a held schedule, a notice to you and no new thread. Retire an agent and expect its
   schedules cancelled.
4. Upgrade a store with an existing reminder, a recurring task that reuses its thread and one that
   starts fresh each time. Expect the same destination for the reminder, a reminder in the first
   task's thread, and a scheduled thread for the second, with its recorded author.
5. Set a trigger for an email in a thread with two agents. Expect the news to wake only the agent
   that set it, there. Send a message from one agent at the wake limit, and expect a receipt that
   says nobody was woken. Make a turn fail, and expect an agent that reads the thread to see the
   reason. Give a turn work that takes more than 100 model requests, and expect it to finish.
6. During a live call, have the agent set a reminder, cancel it and add another agent to a thread.
   Have the calling agent use `tool_search` to find a tool that didn't start loaded, and use that
   tool through `tool_call`. Expect the same rules as in a text thread.
7. With live models, ask an agent to check something in another thread and tell you. Record how
   often it forgets, before adding any guarantee.

## Accepted risks

- **An agent can forget to send its answer.** You notice when you hear nothing in the thread where
  you asked. Open the other thread to read the answer, or ask the agent to look it up.
- **An agent can ask twice for the same thing.** This can happen when a reminder or a scheduled
  thread comes due while last week's request still waits. You see both cards, and can decline one.
- **Two scheduled threads can overlap.** Today a repeating task
  [never works beside itself](../architecture/assistant/times.md). As proposed, the next scheduled
  thread opens on time even if the last one still works, including after an upgrade.
- **Two agents can book the same thing twice.** Each booking
  [has its own key](work-in-a-thread/multiplayer.md#one-request-to-book-two-agents-ready), in one
  thread or in two. You see both bookings, and some can't be undone.
- **A turn can keep making model requests.** You can see what it costs and interrupt it when you
  look.

## Builder decides

Choose internal names, indexes, file layout and test fixtures.
