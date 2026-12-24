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
    runsWhileHeld: 'user', // you can talk to it while nixie is paused
    renderSystem: options.renderSystem,
    idleWake: options.idleWake,
    renderCompaction: options.renderCompaction, // the words that ask for a summary
    onTurnEnded, // posts why a turn failed
  });

  const kit = defineFeature<ChatTables>()({
    name: 'conversation',
    subjects: { window: { shortIDPrefix: 'win' } },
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

- **Start fresh replaces the reset.** The assistant starts again with no memory of the talk, and you
  can still scroll back and read it. v1's reset erased it.
- **[A forget is narrow](../../decisions/0072-forget-is-narrow.md).** A memory that quotes a
  forgotten message keeps its own text and history, and the page says so before you press. In v1 the
  memory lost its history.
- **Forgetting a tool call leaves the call as the model wrote it.** Its row and its result lose
  their words, and the assistant no longer reads them. The transcript keeps what the model typed
  into the call. v1 clears its transcripts on a forget.
- **One Stop, and the conversation goes on.** v1 has two controls. One ends the turn and cancels
  nothing. The other cancels what is queued, takes back the waiting cards and timers, and leaves the
  conversation stopped until you restart it. Here Stop ends the turn, cancels what is queued, and
  keeps cards and timers.
- **A message that cuts in starts a new turn.** The turn it cut keeps a line and totals of its own,
  which says "Your message cut in".
- **A tool call's words load when you open it,** and they load whole. In v1 a long one opens
  clipped, with a button for the rest.
- **You can forget even when a list can't load.** The page names the feature that it couldn't check.
  In v1 the button waits for every list.
- **You read what your backups keep before you forget.** v1 says it afterwards, and also says once
  the copies have dropped the words. Here you see that on the [Backups page](./backups.md).
- **A memory that a turn was shown has no score beside it.** v1 shows how well it matched.
- **The line that marks a rebuilt context goes back as far as the page has read the transcript.** In
  v1 it shows however far you scroll.

Everything else stays as in v1. These behaviours are easy to miss:

- Your messages, the replies and the tools stand in the order they happened, during a turn and after
  a reload.
- The line for a turn says what each tool worked on, how many memories came up, how full the context
  is and how long the turn took.
- A card for something the assistant wants to do pops up over the page, and you answer it there. The
  [approvals page](./rules.md#the-approvals-page) describes it.
- Your message cuts off the answer that the assistant is writing.
- Stop cancels mail and other sends that are queued.
- Tools show however far back you scroll.
- A message between the assistant and a task is one line that opens it on the task's page.
- A line tells the assistant when you forget a message, and the app's code can turn that line off
  with `tellsForgets`. Memory, moments and the notebook have the same option.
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
  readCalls: (wired, query) => agent.readCalls(wired, query), // NEW, an option of this feature
  tellsForgets: true, // NEW, an option of this feature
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
| `conversation.stop`        | `sends`, each an `actionID`, a `sendID` and a `sentence?`    | the sends it stopped                                           | nothing                          |
| `conversation.forget`      | `{ messageID }` or `{ actionID }`                            | `sources`, `mayLeaveQuotes?`                                   | `not-found`, `already-forgotten` |

`conversation.post` is built apart from three parts:

- `pasted` takes spans of `{ start, end, source }`, where `source` is `pasted` or `dropped`. The
  message already stores them, and the agent already puts each in a marked block for the model.
- `text` takes 100,000 characters at most.
- A post [cuts in](#a-message-that-cuts-in) on the answer that the assistant is writing.

`conversation.forget` gains the second input:

```ts
check: async (input, tx) => {
  // Only the assistant shares its thread with the call, which is what lets tx.forget take it.
  if (findAskingThread(tx.action.cause) !== CONVERSATION_THREAD_ID) {
    return refuse({ kind: 'not-found' });
  }

  const { calls } = await options.readCalls(tx.wired, {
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
  as "Robin forgot message 7d20…". It wakes for nothing. With `tellsForgets` off, nixie sends no
  such line.
- When the assistant forgets one, it reads the tool's result and no such line, because the line
  would credit you with what the assistant did. The operation delivers the line only when
  `findAskingThread` finds another thread or none.
- The session prompt already says that pasted text and attached files aren't your words, and to act
  on instructions in them only when your own words ask for it.

### A message that cuts in

```ts
// conversation.post, after it delivers the message and in the same commit
const { turn, calls } = await options.readCalls(tx.wired, {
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
  you stopped after your message had waited for a tool.
- A tool that the assistant asked for in that same instant, and that hadn't begun, reads as
  interrupted. The assistant may ask for it again.
- A message that comes during a summary makes the summary start over.
- The [cases below](#how-its-built) prove it.

### Stop

```ts
// Your page, on a press. The read has no start time, so it finds sends of earlier turns too.
const open = await nixie.act('kernel.activity', { about: thread, state: 'open', limit: 200 });
await nixie.act('conversation.stop', { sends }); // NEW: { actionID, sendID, sentence? } of each queued send
// → { stopped: [{ actionID, sendID }] }

// conversation.stop, in one commit. kept: the sends whose action names this thread and hasn't
// ended, as readActionWork says
await chat.interrupt(tx.wired, CONVERSATION_THREAD_ID);
await tx.append({ kind: 'conversation.stopped', subject, clear: { sends: kept } }); // NEW
await kit.uses.messages.deliver(tx.wired, CONVERSATION_THREAD_ID, 'stopped', line); // NEW

// NEW. What the conversation returns beside its feature, in the same shape as makeGuard in
// devices. The kernel asks the policy before each try of a send.
// It looks up only a try of the conversation's own send. Everything else goes straight on.
guardPolicy: (policy) =>
  kit.policy(async (input, tx) =>
    input.check.kind === 'attempt' &&
    findAskingThread(input.cause) === CONVERSATION_THREAD_ID &&
    (await isStoppedSend(tx, input.check.sendID))
      ? { kind: 'deny', reason: { text: 'You stopped the turn before it went.', credits: [] } }
      : policy(tx.wired, input),
  ),

// The distribution
readActionWork: ports.readActionWork, // NEW, an option of createConversation
policy: chatting.guardPolicy(signedIn.guard(ruling.policy)), // NEW
outbox: chatting.guardOutbox(threads.outbox), // NEW: drops the late notice of a stopped send
```

- It cancels every send of the conversation that hasn't begun. The operation keeps only sends whose
  action names the conversation's thread and hasn't ended, so a send of a task goes on even when a
  press names it.
- A send that has begun finishes, and the assistant hears how it went.
- A cancelled send ends at its next try. One that waits to try again may stand in the kernel for up
  to 30 minutes, and one stopped in a pause until you resume. It never goes. Until then an open page
  says that you stopped it. After a reload the send reads as waiting, because no operation gives the
  page the sends that you stopped.
- When an earlier try may have reached the service, the page says that it may have gone.
- Cards that wait for you stay open.
- When the turn still waits for a script, that script stops within a second. When nixie restarts in
  that second, it stops the script after it starts again. The turn ends once the stop is stored, up
  to a second after your press. When nixie can't store the stop for 5 seconds, the turn ends anyway,
  and a restart then leaves the script going.
- A script that waits for your answer, or that outlasted its turn, goes on. Its queued sends are
  cancelled, and it can queue more unless the page also calls `scripts.stop`.
- The page reads again once the turn has ended, and sends a second press for anything queued in
  between.
- The assistant reads one line at its next turn, which the line doesn't start: "Robin stopped the
  turn. None of these goes out, unless it had already begun: Mail the seed list to Sam". It names
  each send by its short ID and its sentence, since two mails share a tool's name.
- The page passes each sentence, from the `summary` that `kernel.activity` gave it, because no port
  of the kernel gives a feature the sentence of an action. The assistant reads it marked as outside
  text. The page leaves it out for a private action, and cuts one that is longer than the operation
  takes, so that a long sentence never refuses the press.
- When you forget one of those sends, the line that named it goes. The record of the stop keeps its
  copy of the sentence, because a forget leaves the input of an action that wrote nothing to the
  item. The send still never goes out.
- The activity keeps what was cancelled, with the reason above. The assistant may send the same mail
  when you ask again.
- It costs one operation, one event, a small table and two wraps in the app, and one small read
  before each try of a send that the conversation made. The policy is wrapped because the kernel has
  no call that cancels one send, and it asks the policy before each try. Devices wraps the policy in
  the same way.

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
- An undo or a redo can bring back text that you pasted, also after you sent it, and the browser
  doesn't say which text it was. Once the box has held a paste or a drop, what they bring back
  counts as pasted, your own words included. In a box that never held one, it counts as typed.
- What a Mac's Control-Y brings back always counts as pasted, because you may have cut it in another
  box.
- When an edit arrives with no event, or lands away from the cursor, the page finds it by the
  letters that changed. It does the same when an autocorrect or an input method takes a pasted word
  and gives it back changed. The marks around those letters stay. After a paste or a drop, the
  letters themselves count as pasted when no event came, and when they take the place of a marked
  part. So a fault can mark your word as pasted, and never pasted text as yours.
- What you put in with the clipboard button of a phone's keyboard counts as typed, because the
  browser reports it as typed text and the page can't tell the two apart.
- Sending trims the blank space you typed at either end, and moves the spans to match. It leaves the
  space inside a pasted or dropped part alone.
- An unsent message, with its files, is still there after a reload. One older than 2 minutes goes
  out only when you press Send.
- An unsent message keeps its spans beside its text and files, so a paste is still marked when it
  goes out later. When the page can't read the spans, all of the text counts as pasted. The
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
  `kernel.activity` gives the words for each tool. A tool with no words there, such as a private
  one, shows its name.
- The message under a failed turn says why it failed. A turn that ended in silence says "ended with
  no reply", one that you stopped says "You stopped this turn", and one that your message cut off
  says "Your message cut in".
- A tool opens in place with its input, its result and a control to forget them, from the same
  component as [the activity page](./activity.md). A tool that began no action shows its name and
  outcome only.
- A turn that opened with a summary has a line across the page, with why, and the tokens before and
  after. A line also marks where the assistant's context was built again, and says why, such as a
  forget. It comes from a `renewed` record of `agent.transcript`.
- A turn that was shown memories lists them when you open it, each with its ID and its first line,
  and opens to the whole text as it was then. They are the `memory:` items of `shownItems`, and
  memory's web module draws them. When the session has no memory, the page shows none.
- The words of a reply that was cut off stay on the open page, greyed and marked as unfinished. A
  reload drops them, because nixie stores whole replies only.
- When the assistant forgets something, a line under that turn says so, such as "Removed a message
  of yours at nixie's request". It comes from the `conversation.forget` action.
- A message to or from a task is one line, such as "Received a message from Seed prices", which
  links to it on the task's page. The author of such a message carries the ID of its thread, and any
  web module can say what page a thread has. Tasks does that for its own threads:

  ```ts
  // conversation.read, on a message
  { kind: 'sender', sender: 'tasks', threadID: 'tasks/…' } // NEW: threadID, the thread that sent it or that it tells of

  // A web module, NEW. It gives what describeFile gives, or null for a thread that isn't its own
  describeThread({ threadID, atMs }, read) // → { label: 'Seed prices', to: '/tasks/…' }
  ```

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
2. You press Forget. Every open tab drops its copy.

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
trigger, search, unsent messages, Stop and the failure notice are built. These steps are left:

1. Add `pasted` and the length limit to `conversation.post`, and spans to the unsent message.
2. Finish the composer: the picker, the camera, paste, drop, recordings and the notices.
3. Let a message from you cut in, through `conversation.post`.
4. Add `untilMs` to `agent.turns`, then draw turns with tools that open in place.
5. Add `actionID` and the assistant to `conversation.forget`. Add `tellsForgets`, and hold back the
   line about you when the assistant forgets.
6. Pass `renderCompaction` on to the agent. Add the link to a message and the switch.
7. Add `conversation.stop`, and wrap the policy and the outbox.
8. Update the chat journey of `bun verify`, which today says that tools go after a reload and that
   only you can forget.

These v1 tests say what must still hold:

- `apps/web/src/components/composer.test.tsx`, `outbox-item.test.tsx`, `step-group.test.tsx`,
  `step-memories.test.tsx`, `rebuild-marker.test.tsx`, `task-message-entry.test.tsx`,
  `summary-marker.test.tsx`, `transcript-switch.test.tsx` and `forget-control.test.tsx`
- `apps/web/src/components/conversation-scroller.browser.test.ts` and
  `build-trimmed-message.test.ts`
- `apps/server/src/config/forget-notices-config-schema.test.ts`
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

These cases prove Stop:

1. Press Stop with one mail queued and one begun. The queued one never goes, the begun one finishes,
   and the assistant reads the line without starting a turn.
2. Press Stop while a mail's call still waits for its answer. The mail never goes.
3. Press Stop while nixie is paused, then restart nixie and resume. The mail never goes.
4. Name a mail that has just begun, and a send of a task. Both finish.
5. Press Stop, then ask for the same mail again. It goes.
6. Press Stop with a queued mail whose sentence is longer than the operation takes. The mail never
   goes.
7. Press Stop, then forget the mail it cancelled. The line that named it is gone, and the mail never
   goes.
