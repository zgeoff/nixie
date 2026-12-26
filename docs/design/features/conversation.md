# The conversation

The conversation is one thread between you and the assistant, on every device, for as long as nixie
is installed. You write in it, attach pictures and recordings, watch what the assistant does, stop
it, start fresh, and forget any message for good. The assistant can ask to forget one too.

Most of it is built. What's left is the rest of the composer, turns that still show their tools
after a reload, and a forget that the assistant can ask for. Voice typing has
[a page of its own](./voice.md), and so does [the activity page](./activity.md).

## The whole feature in code

```ts
// What your page sends. One press has one ID, however often the device sends it again.
await nixie.act(
  'conversation.post',
  {
    text: 'Move the seed swap to Friday.\n\nSwap moved to Sat 9am, bring labels',
    pasted: [{ start: 31, end: 66, source: 'pasted' }], // NEW, this feature's
    files: ['5c1e…'], // text may be blank beside a file
    zone: 'Europe/Lisbon',
    writtenAtMs,
  },
  { clientActionID },
);
// → { messageID }

// What the assistant calls. A message, or one tool call of its own thread.
await tools.conversation.forget({ messageID: '7d20…' }); // NEW for the assistant
await tools.conversation.forget({ actionID: 'b94a…' }); // NEW, this feature's
```

```ts
export function createConversation(options: CreateConversationOptions) {
  const chat = agent.modelThreads.use({
    slots: 1,
    renderSystem: options.renderSystem,
    idleWake: options.idleWake,
    renderCompaction: options.renderCompaction, // the words that ask for a summary
    onTurnEnded, // posts why a turn failed
  });

  const kit = defineFeature<ChatTables>()({
    name: 'conversation',
    subjects: {
      window: { shortIDPrefix: 'win', forget: 'plain' },
      stop: { shortIDPrefix: 'cvs', forget: 'never' }, // NEW. A forget would let the stopped sends go
    },
    migrations: CHAT_MIGRATIONS,
    uses: {
      chat,
      messages: threads.messages.use(CHAT_MESSAGE_TYPES),
      triggers: threads.triggers.offer({ offers: { quiet } }), // "once you stop talking"
      due: timers.use({ onDue }),
    },
  });

  return kit.feature({
    operations: {
      'conversation.post': post,
      'conversation.read': read,
      'conversation.retry': retry,
      'conversation.start-fresh': startFresh,
      'conversation.stop': stop, // NEW
      'conversation.forget': forget,
    },
  });
}
```

## What changes from v1, and why

- **Start fresh replaces the reset.** This was asked for. The assistant starts again with no memory
  of the talk, and you can still scroll back and read it. v1's reset erased it.
- **Only the conversation can ask to forget a message or a tool call.** In v1 a task can ask it of
  its own thread too. You still forget a task as a whole from its page.
- **[A forget is narrow](../../decisions/0072-forget-is-narrow.md).** A memory that quotes a
  forgotten message keeps its own text and history, and the page says so before you press. In v1 the
  memory lost its history.
- **Forgetting a tool call leaves the call as the model wrote it.** Its row and its result lose
  their words, and the assistant no longer reads them. The transcript keeps what the model typed
  into the call. v1 clears its transcripts on a forget. This follows from the same decision.
- **A stop leaves the waiting cards open.** v1 takes them back.
  [The details](#interrupt-stop-and-restart) say why.
- **Your message cuts off the answer that the assistant is writing, and starts a new turn.** v1
  finishes the answer first, and then reads your message. This was asked for. The turn it cut keeps
  a line and totals of its own, which says "Your message cut in".
- **You read what your backups keep before you forget.** v1 says it only afterwards. Here the
  confirmation says it, and the line afterwards stays.

Everything else stays as in v1. These behaviours are easy to miss:

- Your messages, the replies and the tools stand in the order they happened, during a turn and after
  a reload.
- The line for a turn says what each tool worked on, how many memories came up, how full the context
  is and how long the turn took.
- A card for something the assistant wants to do pops up over its own conversation, and you answer
  it there. The [approvals page](./rules.md#the-approvals-page) describes it.
- Interrupt ends the turn alone. Stop also cancels what is queued and the timers, and the
  conversation stays stopped until you press Restart.
- A pause of nixie holds the conversation too, until you resume it or all of nixie.
- What the browser reports as a paste or a drop is marked.
- A long input or result of a tool opens cut to 600 characters, with a button that shows the rest.
- You can't forget something until every list of what it touches has loaded.
- A memory that a turn was shown has its score beside it.
- The line that marks a rebuilt context shows however far back you scroll.
- A line under a step says when the assistant blocked a place or took one off.
- Tools show however far back you scroll.
- A message between the assistant and a task is one line that opens it on the task's page.
- A line tells the assistant when you forget a message, a fact, a moment or a note.
- Blank space that you typed at either end of a message goes before it sends.
- The page follows new messages only while you are at its end, and a link opens at its message.
- The page says how full the context is, where a summary replaced older messages, and when a summary
  failed.
- The records of what the model was sent sit behind a switch, which is off by default and kept per
  device.

### What shouldn't come along

- **The notice of a stuck forget, with its Finish button.** The words now go in one step, so no
  forget can stop halfway.

## The detail a builder needs

### Wiring and permissions

```ts
// The distribution
const chatting = createConversation({
  renderSystem,
  ownerName,
  readZone,
  wordForUser,
  readDeviceName,
  idleWake,
  // NEW, an option of this feature
  readToolUses: (wired, query) => agent.readToolUses(wired, query),
    renderCompaction, // NEW, an option of this feature, passed on to the agent
});

// Who may call what
'conversation.post': ['you'],
'conversation.read': ['you', 'reader'],
'conversation.retry': ['you'],
'conversation.start-fresh': ['you'],
'conversation.stop': ['you'], // NEW
'conversation.forget': ['you', 'conversation'], // NEW: 'conversation'
```

No starter rule names the conversation. A forget can't be undone, so nixie asks you before the
assistant forgets anything, and one rule of yours can allow it with no card.

### Operations

| Operation                  | Input                                                        | Done                                                           | Refuses                          |
| -------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------- | -------------------------------- |
| `conversation.post`        | `text`, `pasted?`, `files?`, `zone?`, `writtenAtMs?`         | `messageID`                                                    | `no-file`, `too-many-files`      |
| `conversation.read`        | a page before, after or around a message, 100 long, 500 most | messages, each present, forgotten or damaged, and fresh starts | nothing                          |
| `conversation.retry`       | nothing                                                      | the last turn tries again                                      | nothing                          |
| `conversation.start-fresh` | nothing                                                      | a line across the page                                         | nothing                          |
| `conversation.stop`        | `sendIDs`                                                    | the sends it stopped                                           | nothing                          |
| `conversation.forget`      | `{ messageID }` or `{ actionID }`                            | `sources`, `mayLeaveQuotes?`                                   | `not-found`, `already-forgotten` |

`conversation.post` is built apart from three parts:

- `pasted` takes spans of `{ start, end, source }`, where `source` is `pasted` or `dropped`. The
  message already stores them, and the agent already puts each in a marked block for the model.
- `text` takes 100,000 characters at most.
- A post [cuts in](#a-message-that-cuts-in) on the answer that the assistant is writing.

`conversation.forget` gains the second input. Both are `field.id`, `messageID` for `threads.message`
and `actionID` for `kernel.action`, because the assistant sees short IDs and nixie turns them back
only in such a field:

```ts
check: async (input, tx) => {
  // Only the assistant shares its thread with the call, which is what lets tx.forget take it.
  if (findAskingThread(tx.action.cause) !== CONVERSATION_THREAD_ID) {
    return refuse({ kind: 'not-found' });
  }

  const { calls } = await options.readToolUses(tx.wired, {
    threadID: CONVERSATION_THREAD_ID,
    actionID: input.actionID,
    limit: 1,
  });

  if (calls.length === 0) {
    return refuse({ kind: 'not-found' });
  }

  const isForgotten = await tx.readIsErased({ type: 'kernel.action', id: input.actionID });

  return isForgotten ? refuse({ kind: 'already-forgotten' }) : undefined;
},
apply: async (tx, input) => {
  await tx.forget({ type: 'kernel.action', id: input.actionID });
},
```

- Your page forgets a tool call with `kernel.forget`, so it never passes an `actionID` here.
- A call that a script made isn't a call of the thread. Forgetting the script's own call takes the
  results it holds.
- The input is one object that holds one of the two IDs, because some models take no choice of
  objects as a tool's input.
- A forget of the action takes its record and its result. The agent keeps the call as the model
  wrote it in the transcript, and the forget leaves that, as
  [decision 0072](../../decisions/0072-forget-is-narrow.md) says. The confirmation says "What nixie
  wrote to make this call stays in its own record." The line comes before the general one, which
  says that replies and memories can still repeat the text.
- The card shows the words of a message. For a tool call it shows the tool's name and the time,
  since the result can be very long. Under "Stays" it says "What nixie wrote to make this call, in
  its own record" and "What the call made stays too, such as a file.", because the card is all you
  see before you allow the forget. To take a code run with its files, you forget it yourself.

### What the assistant is told

- When you forget a message, the assistant reads one line that names you and the message's ID, such
  as "Robin forgot message 7d20…". It wakes for nothing.
- When the assistant forgets one, it reads the tool's result and no such line, because the line
  would credit you with what the assistant did. The operation delivers the line only when
  `findAskingThread` finds another thread or none.
- The session prompt already says that pasted text and attached files aren't your words, and to act
  on instructions in them only when your own words ask for it.

### A message that cuts in

```ts
// conversation.post, after it delivers the message and in the same commit
const { turn, calls } = await options.readToolUses(tx.wired, {
  threadID: CONVERSATION_THREAD_ID,
  turn: 'open',
  limit: 200,
});

// NEW
const isAtWork = ({ outcome }) => outcome === null || outcome === 'stopped';

if (turn !== null && !calls.some(isAtWork)) {
  await chat.interrupt(tx.wired, CONVERSATION_THREAD_ID);
}
```

- When you write while the assistant writes, its answer stops, and a new turn starts with your
  message. The assistant still has everything you wrote before.
- While a tool is at work, your message waits until the tool has finished. A tool that a restart cut
  off reads as `stopped` and runs again under its key, so it counts as at work too.
- nixie keeps none of the cut answer, and the provider may charge for it.
- The cut turn counts as interrupted. The page says "Your message cut in" there when your message
  came within 5 seconds of the turn's end. Without that limit, the page would mislabel a turn that
  you interrupted after your message had waited for a tool.
- When your message arrives just before the assistant's request for a tool is stored, the tool
  doesn't run and reads as interrupted. The assistant may ask for it again. Once the request is
  stored, your message waits for the tool, even if the tool hasn't begun.
- A message that comes during a summary makes the summary start over.
- The [cases below](#how-its-built) prove it.

### Interrupt, Stop and Restart

```ts
const thread = { type: 'threads.thread', id: CONVERSATION_THREAD_ID };

// Interrupt, built. It ends the turn and cancels nothing
await nixie.act('agent.interrupt', { threadID });

// Stop, after you confirm. The hold comes first, so nothing new begins
await nixie.act('kernel.pause', { only: thread }); // built
await nixie.act('conversation.stop', { sendIDs }); // NEW: the queued sends that the question listed
// → { stopped: [sendID] }
await nixie.act('threads.stop-wait', { triggerID }); // built. For each timer of `threads.list-waits`

// Restart
await nixie.act('kernel.resume', { only: thread }); // built

// conversation.stop, in one commit
await chat.interrupt(tx.wired, CONVERSATION_THREAD_ID, {
  rejectHeldApprovals: 'The conversation was stopped.',
});
await tx.append({
  kind: 'conversation.stopped', // NEW
  subject: tx.newSubject('conversation.stop'),
  clear: { sendIDs },
});

// NEW. What the conversation returns beside its feature, in the same shape as makeGuard in
// devices. The kernel asks the policy before each try of a send.
// It looks up only a try of the conversation's own send. Everything else goes straight on.
guardPolicy: (policy) =>
  kit.policy(async (input, tx) =>
    input.check.kind === 'attempt' &&
    findAskingThread(input.cause) === CONVERSATION_THREAD_ID &&
    (await isStoppedSend(tx, input.check.sendID))
      ? { kind: 'deny', reason: { text: 'The conversation was stopped.', credits: [] } } // for the record
      : policy(tx.wired, input),
  ),

// The distribution
policy: chatting.guardPolicy(ruling.policy), // NEW. nixie puts the check of the lock in front by itself
```

**Interrupt** ends the turn that is under way. Queued sends, cards and timers stay, and your next
message starts a turn.

**Stop** asks first. The question lists what it cancels and what has begun and runs to its end, from
`kernel.activity({ about: thread, state: 'open', limit: 200 })`. The button waits until the list has
loaded, and "Keep it running" leaves everything as it was.

- Stop ends the turn, cancels each queued send, and ends each timer that the assistant set to wake
  the conversation. A wait for something else, such as a mail, stays.
- The conversation then stays stopped. Messages still arrive, from you too, and wait. **Restart**
  starts a turn when something waits to be read. You can't close the conversation. After a Stop in
  the wait before a retry, v1's Restart tries the same turn again, and v2's doesn't, because Stop
  ended that turn.
- A send that has begun finishes, and the assistant hears how it went once you restart.
- A cancelled send never goes. The hold keeps it waiting while the conversation is stopped. After
  Restart its next try is denied. The kernel ends the send with no reason, for a rule and a stop
  alike, so the assistant reads one neutral text for both: "nixie held this call back before it
  went. A rule refused it, or Robin stopped the conversation." A send of a task goes on, because the
  guard looks at sends of the conversation alone.
- Stop cancels approvals of this conversation that still wait to run, including one given after the
  list loaded. Threads checks that the conversation owns the thread. The Stop commit rejects those
  approvals even when no turn is running. Restart cannot run them. A task keeps its own approvals.
- **Unanswered cards stay open.** v1 takes them back. The kernel withdraws the cards of a piece of
  work only when that work ends for good, and the conversation goes on after a restart. When you
  approve one while the conversation is stopped, the action waits for Restart.
- The policy is wrapped because the kernel has no call that cancels one send, and it asks the policy
  before each try. The app wraps it by hand, because the conversation is a feature. nixie puts the
  `guard` of each service, such as the one of devices, in front by itself.
- When the turn waits for a script, either control stops that script within a second. When nixie
  restarts in that second, it stops the script after it starts again. The turn ends once the stop is
  stored, up to a second after your press. When nixie can't store it for 5 seconds, the turn ends
  anyway, and a restart of nixie then leaves the script going.
- A script that waits for your answer, or that outlasted its turn, goes on after an interrupt. After
  a stop, none of its sends goes until you restart.

**Pause and Resume** hold the conversation without canceling anything, through `kernel.pause` and
`kernel.resume` with `only`. A pause waits for the step that runs. A pause of all of nixie holds the
conversation too, and Resume here lets it through that pause, as a task's button does. After a
restore, only the banner's resume of all of nixie lets the conversation go on, so the conversation
offers no Resume of its own.

### The composer

- It takes 4 pictures and 1 recording, from a picker, the camera, a paste or a drop. A file over a
  limit, or one that doesn't decode, is left out with the reason beside the box. Each attached
  picture shows small above the box, a recording shows its name, and you can take either off again.
- The files service scales each picture and removes its location.
- A photo that a phone names `.heic` but gives no type still counts as a picture.
- It offers a recording only while something can listen to it, which the [voice feature](./voice.md)
  decides.
- It reads from the browser's input events what you pasted and what you dropped, and moves each span
  as you edit around it.
- Only `insertFromPaste` and `insertFromPasteAsQuotation` count as pasted, and `insertFromDrop` as
  dropped. Every other input counts as typed, such as a predicted word and the clipboard button of a
  phone's keyboard.
- When an edit arrives with no event, or lands away from the cursor, the page can't place it, and
  the whole message counts as typed.
- Sending trims the blank space you typed at either end, and moves the spans to match. It leaves the
  space inside a pasted or dropped part alone.
- An unsent message, with its files, is still there after a reload. One older than 2 minutes goes
  out only when you press Send.
- An unsent message keeps its spans beside its text and files, so a paste is still marked when it
  goes out later. When the page can't read the spans, all of the text counts as typed. The
  [web client](../core/web-client.md) owns that record.

### Turns on the page

```ts
// For each page of messages, as you scroll back
await nixie.act('agent.turns', { threadID, sinceMs, untilMs }); // NEW: untilMs, the agent's
// → [{ turnID, outcome, replyID, tools: [{ name, outcome, actionID }], context, compaction, … }]
await nixie.act('kernel.activity', { about: thread, fromMs, toMs, limit: 200 });
// → { records: [{ id, atMs, summary, … }], hasMore, … }
```

- The page folds tools that follow each other into one line, and puts it between the messages where
  they happened. A tool's time is the `atMs` of its action's record, and a tool that began no action
  stands beside the tools before and after it in its turn.
- `agent.turns` gives the newest 200 turns today. `untilMs` lets the page read the turns of any page
  of messages. When a page holds more than 200 actions, it reads on with `afterSeq`.
- The line names each tool with what it worked on, and ends with the turn's totals, such as "Read
  the page example.com/seeds; Search the notebook for tomatoes · 2 memories · 41k / 200k · 12.3s".
  `kernel.activity` gives the words for each tool. A tool with no words there, such as a forgotten
  one, shows its name.
- The message under a failed turn says why it failed. A turn that ended in silence says "ended with
  no reply", one that you interrupted says "You interrupted this turn", and one that your message
  cut off says "Your message cut in".
- A tool opens in place with its input, its result and a control to forget them. Each text is cut to
  600 characters, with "Show all 4,812 characters" and "Show less". It is the same component as on
  [the activity page](./activity.md). A tool that began no action shows its name and outcome only.
- A turn that opened with a summary has a line across the page, with why, and the tokens before and
  after. A line also marks where the assistant's context was built again, and says why, such as a
  forget. It comes from a `renewed` record of `agent.transcript`. The page reads those records for
  each page of messages that it loads, so the line shows however far back you scroll.
- A turn that was shown memories lists them when you open it, each with its ID, its score and its
  first line, and opens to the whole text as it was then. They are the `memory:` items of
  `shownItems`, and memory's web module draws them, with the score from `memory.read-versions`. When
  the session has no memory, the page shows none.
- The words of a reply that was cut off stay on the open page, greyed and marked as unfinished. A
  reload drops them, because nixie stores whole replies only.
- When the assistant forgets something, a line under that turn says so, such as "Removed a message
  of yours at nixie's request". It comes from the `conversation.forget` action.
- A message to or from a task is one line, such as 'Received a message from the task "Seed prices"',
  which links to it on the task's page. A message from a task carries the ID of the thread that sent
  it, and any web module can say what page a thread has. Tasks does that for its own threads. The
  conversation's thread holds no copy of a message that went to a task, so
  [tasks](./tasks.md#operations) draws that line itself. News that a feature tells of a thread, such
  as a start that a task missed, keeps its words and has the link beside them:

  ```ts
  // conversation.read, on a message from a task
  { kind: 'sender', sender: 'tasks', threadID: 'tasks/…' } // NEW: threadID, the thread that sent it or that it tells of
  { kind: 'sender', sender: 'tasks', threadID: 'tasks/…', isAbout: true } // NEW: isAbout, on news that only tells of the thread

  // A web module, NEW. It gives what describeFile gives, or null for a thread that isn't its own
  describeThread({ threadID, atMs }, read) // → { label: 'the task "Seed prices"', to: '/tasks/…' }
  ```

- The page formats only words that the model wrote: a reply, and what a task says of its work. Any
  other message shows as it came, so a code such as `12*34*56` keeps its stars, and a link shows its
  address. A task's message that quotes something from outside, such as a provider's error, shows as
  it came too.
- A line from any other feature, such as a saved memory, stands at the end of the turn it happened
  in.
- The switch "Show what the model was sent" draws the records of `agent.transcript` in their places.
  The page asks for more of them as you scroll back.
- A link to `/?message=<messageID>` loads earlier pages until it holds that message. When it doesn't
  load, the page says so and offers to try again.
- The page says which thread is on screen with `useShownThread`, which
  [the activity page](./activity.md#what-nixie-knows-is-on-screen) describes.

### A forget on the page

1. The confirmation asks each feature's web module what quotes, links to or holds the message, and
   lists the answers. The backups module adds what your older backups keep, through the same
   `describeForget`. The page also says that the model provider keeps what nixie already sent.
2. When a list can't load, the page says "The forget could not read what it removes. Reload the page
   to try again." and shows no Forget button.
3. You press Forget. Every open tab drops its copy, and a line says what your backups still keep.

### Events and storage

A message lives once, in the thread, with its words sealed. The feature keeps one table,
`conversation_quiet`, for who waits until you stop talking. Its events `conversation.quiet-armed`
and `conversation.quiet-cleared` hold a timer's key and a time in clear, and no words.
`conversation.stopped` and a table beside it, both new, hold the IDs of the sends you stopped, in
clear.

### When something goes wrong

- **The answer to a send is lost.** The page asks `nixie.find` with the same `clientActionID` before
  it sends again after a reload, so one press posts one message.
- **You forget a message while the model reads it.** The request is cut, and nixie keeps no answer
  to it.
- **nixie restarts in a turn.** The turn goes on. A tool that was cut before its result was stored
  shows as unknown.
- **The turns don't load.** The messages still show, with one line that offers to load the tools
  again.

## How it's built

Posting, reading, retrying, starting fresh, forgetting your own way, the idle wake, the quiet
trigger, search, unsent messages, Interrupt and the failure notice are built. The page calls the
interrupt "Stop" today. These steps are left:

1. Add `pasted` and the length limit to `conversation.post`, and spans to the unsent message.
2. Finish the composer: the picker, the camera, paste, drop, recordings and the notices.
3. Let a message from you cut in, through `conversation.post`.
4. Add `untilMs` to `agent.turns`, then draw turns with tools that open in place.
5. Add `actionID` and the assistant to `conversation.forget`, with both IDs as `field.id`. Hold back
   the line about you when the assistant forgets.
6. Pass `renderCompaction` on to the agent. Add the link to a message and the switch.
7. Name the interrupt "Interrupt". Add Stop with its question, `conversation.stop` and the wrap of
   the policy, then Restart, Pause and Resume. Take `runsWhileHeld: 'user'` off the thread, and the
   mode out of threads, because nothing else uses it. Give the agent's text for a send that the
   policy denied the neutral words above.
8. Update the chat journey of `bun verify`, which today says that tools go after a reload and that
   only you can forget.

These v1 tests say what must still hold:

- `apps/web/src/components/composer.test.tsx`, `outbox-item.test.tsx`, `step-group.test.tsx`,
  `step-memories.test.tsx`, `rebuild-marker.test.tsx`, `task-message-entry.test.tsx`,
  `summary-marker.test.tsx`, `transcript-switch.test.tsx` and `forget-control.test.tsx`
- `apps/web/src/components/conversation-scroller.browser.test.ts` and
  `build-trimmed-message.test.ts`
- `apps/web/src/conversation/parse-linked-message.test.ts`, `format-step-summary.test.ts` and
  `format-compaction.test.ts`
- `libs/contract/src/span/build-span-state.test.ts` and `pick-span-source.test.ts`
- `apps/server/src/forget/build-log-forget-tool.heavy.test.ts`

In `bun verify`, a scripted reply proves each journey:

1. Paste a line into a typed message and send it. The model input shows the line in a marked block.
2. Let the assistant write, use a tool and write again. Reload, and the tool still stands between
   the two replies.
3. Let the assistant ask to forget that tool call. Allow the card, and the words are gone from its
   row in the conversation, from the activity and from what the assistant reads next.

These cases prove a message that cuts in:

1. Send a message while an answer streams. The answer stops, and the next one starts from yours.
2. Send a message while a tool runs. The tool finishes, and then the assistant answers.
3. Send two messages in a row. The last turn answers both.

These cases prove Interrupt and Stop:

1. Press Interrupt with a mail queued and a card waiting. The turn ends, the mail goes, and the card
   stays.
2. Press Stop with one mail queued and one begun. The question names both. The queued one never
   goes, and the begun one finishes.
3. Write a message while the conversation is stopped. No turn starts until you press Restart, and
   then the assistant answers it.
4. Press Stop, restart nixie, and press Restart. The queued mail never goes, and the assistant reads
   the neutral text, that a rule refused it or you stopped the conversation.
5. Press Stop while a task has a mail queued. The task's mail goes.
6. Press Stop with a timer set. The timer never wakes the conversation.
7. Approve a card while the conversation is stopped. The action starts after Restart.
8. Pause all of nixie and write a message. No turn starts. Press Resume on the conversation, and the
   assistant answers while the rest stays paused.
