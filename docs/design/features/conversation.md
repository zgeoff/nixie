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
      'conversation.forget': forget,
    },
  });
}
```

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
});

// Who may call what
'conversation.post': ['you'],
'conversation.read': ['you', 'reader'],
'conversation.retry': ['you'],
'conversation.start-fresh': ['you'],
'conversation.forget': ['you', 'conversation'], // NEW: 'conversation'
```

No starter rule names the conversation. A forget can't be undone, so nixie asks you before the
assistant forgets anything, and one rule of yours can allow it with no card.

## What changes from v1, and why

- **Start fresh replaces the reset.** The assistant starts again with no memory of the talk, and you
  can still scroll back and read it. v1's reset erased it.
- **[A forget is narrow](../../decisions/0072-forget-is-narrow.md).** A memory that quotes a
  forgotten message keeps its own text and history, and the page says so before you press. In v1 the
  memory lost its history.
- **A tool call's words load when you open it.** v1 loaded them all, clipped the long ones and made
  you press again for the rest.
- **nixie scales a picture and removes its location.** v1 did it in the browser, so another client
  could skip it.
- **You can forget even when a list can't load.** The page names the feature that it couldn't check.
  v1 hid the button, so one feature that failed kept you from erasing your own words.

Everything else stays as in v1. These behaviours are easy to miss:

- An unsent message, with its files, survives a reload. One older than 2 minutes waits until you
  press Send or Discard. It survives a sign-out too, and goes out only when you press Send.
- Your messages, the replies and the tools stand in the order they happened, during a turn and after
  a reload.
- The line for a turn says what each tool worked on, how many memories came up, how full the context
  is and how long the turn took.
- A card for something the assistant wants to do pops up over the page, and you answer it there. The
  [approvals page](./rules.md#the-approvals-page) describes it.
- A new message while the assistant works joins the turn that is open, once the model's current
  answer ends.
- A line tells the assistant when you forget a message, and a setting turns that line off.
- Blank space that you typed at either end of a message goes before it sends.
- The page follows new messages only while you are at its end, and a link opens at its message.
- The page says how full the context is, where a summary replaced older messages, and when a summary
  failed.
- The records of what the model was sent sit behind a switch, which is off by default and kept per
  device.

### What shouldn't come along

- **The notice of a stuck forget, with its Finish button.** The words now go in one step, so no
  forget can stop halfway.

## Choices only you can make

**Does a new message cut off the answer that the assistant is writing?** I'd say yes. You could then
correct the assistant mid-sentence, without pressing Stop. Its next answer would start from your
message, and a tool that is already at work would finish. The model provider may charge for the part
that was cut.

Today a message waits until the answer ends, in v1 too, although the session prompt tells the
assistant that a message cuts it off. If you say no, that sentence leaves the prompt.

## The detail a builder needs

### Operations

| Operation                  | Input                                                        | Done                                                           | Refuses                          |
| -------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------- | -------------------------------- |
| `conversation.post`        | `text`, `pasted?`, `files?`, `zone?`, `writtenAtMs?`         | `messageID`                                                    | `no-file`, `too-many-files`      |
| `conversation.read`        | a page before, after or around a message, 100 long, 500 most | messages, each present, forgotten or damaged, and fresh starts | nothing                          |
| `conversation.retry`       | nothing                                                      | the last turn tries again                                      | nothing                          |
| `conversation.start-fresh` | nothing                                                      | a line across the page                                         | nothing                          |
| `conversation.forget`      | `{ messageID }` or `{ actionID }`                            | `sources`, `mayLeaveQuotes?`                                   | `not-found`, `already-forgotten` |

`conversation.post` is built apart from two parts:

- `pasted` takes spans of `{ start, end, source }`, where `source` is `pasted` or `dropped`. The
  message already stores them, and the agent already puts each in a marked block for the model.
- `text` takes 100,000 characters at most.

`conversation.forget` gains the second input:

```ts
check: async (input, tx) => {
  // The one call that began the action, or none when another thread's call did.
  const { calls } = await options.readCalls(tx.wired, {
    threadID: CONVERSATION_THREAD_ID,
    actionID: input.actionID,
    limit: 1,
  });

  return calls.length === 0 ? refuse({ kind: 'not-found' }) : undefined;
},
apply: async (tx, input) => {
  await tx.forget({ type: 'kernel.action', id: input.actionID });
},
```

- The assistant calls it from its own thread, which is the cause that both actions share. That is
  what lets `tx.forget` take another action.
- Your page forgets a tool call with `kernel.forget`, so `{ actionID }` from anyone outside the
  thread is refused as `not-found`.
- A call that a script made isn't a call of the thread. Forgetting the script's own call takes the
  results it holds.
- The card shows the words of a message. For a tool call it shows the tool's name and the time,
  since the result can be very long, and opens the call in place.

### What the assistant is told

- When you forget a message, the assistant reads one line that names you and the message's ID, such
  as "Robin forgot message 7d20…". It wakes for nothing. With `tellsForgets` off, nixie sends no
  such line.
- When the assistant forgets one, it reads the tool's result and no such line, because the line
  would credit you with what the assistant did. The operation delivers the line only when the forget
  came from outside the thread.
- The session prompt already says that pasted text and attached files aren't your words, and to act
  on instructions in them only when your own words ask for it.

### The composer

- It takes 4 pictures and 1 recording, from a picker, the camera, a paste or a drop. A file over a
  limit, or one that doesn't decode, is left out with the reason beside the box. Each attached
  picture shows small above the box, a recording shows its name, and you can take either off again.
- A photo that a phone names `.heic` but gives no type still counts as a picture.
- It offers a recording only while something can listen to it, which the [voice feature](./voice.md)
  decides.
- It reads from the browser's input events what you pasted and what you dropped, and moves each span
  as you edit around it. When an edit arrives with no such event, the spans no longer fit, so the
  whole message counts as typed.
- Sending trims the blank space you typed at either end, and moves the spans to match. It leaves the
  space inside a pasted or dropped part alone.
- An unsent message keeps its spans beside its text and files, so a paste is still marked when it
  goes out later. The [web client](../core/web-client.md) owns that record.

### Turns on the page

```ts
await nixie.act('agent.turns', { threadID, sinceMs }); // since the oldest message on the page
// → [{ turnID, outcome, replyID, tools: [{ name, outcome, actionID }], context, compaction, … }]
await nixie.act('agent.transcript', { threadID }); // the newest 200 records, in order
await nixie.act('kernel.activity', { about: thread, newestFirst: true, limit: 200 });
```

- The page folds tools that follow each other into one line, and puts it between the messages where
  they happened. The transcript gives that order.
- The line names each tool with what it worked on, and ends with the turn's totals, such as "Read
  the page example.com/seeds; Search the notebook for tomatoes · 2 memories · 41k / 200k · 12.3s".
  `kernel.activity` gives the words for each tool. A tool with no words there, such as a private
  one, shows its name.
- A turn that failed says why on its line, and one that ended in silence says "ended with no reply".
- A turn older than the transcript's 200 records has one line, above its reply. `agent.turns` holds
  the newest 200 turns, and a message before those shows no tools.
- A tool opens in place with its input, its result and a control to forget them, from the same
  component as [the activity page](./activity.md). A tool that began no action shows its name and
  outcome only.
- A turn that opened with a summary has a line across the page, with why, and the tokens before and
  after. A line also marks where the assistant's context was built again, and says why, such as
  after a forget.
- A turn that was shown memories lists them when you open it, each with its ID, its score and its
  first line, and opens to the whole text as it was then. Memory's web module draws them.
- The words of a reply that was cut off stay on the open page, greyed and marked as unfinished. A
  reload drops them, because nixie stores whole replies only.
- Before a stop, the page reads `kernel.activity({ about, state: 'open' })`, and says which sends
  the stop cancels and which go on to their end. A line then stays in the conversation, such as
  "Stopped, and cancelled mail.send".
- The switch "Show what the model was sent" draws the transcript's records in their places.
- A link to `/?message=<messageID>` loads earlier pages until it holds that message. When it doesn't
  load, the page says so and offers to try again.
- The page says which thread is on screen with `useShownThread`, which
  [the activity page](./activity.md#what-nixie-knows-is-on-screen) describes.

### A forget on the page

1. The confirmation asks each feature's web module what quotes, links to or holds the message, and
   lists the answers. It says that the model provider keeps what nixie already sent.
2. You press Forget. Every open tab drops its copy.
3. The page reads `backups.read`, and says whether backups are off, still hold the words, failed, or
   have dropped them.

### Events and storage

A message lives once, in the thread, with its words sealed. The feature keeps one table,
`conversation_quiet`, for who waits until you stop talking. Its events `conversation.quiet-armed`
and `conversation.quiet-cleared` hold a timer's key and a time in clear, and no words. Nothing here
adds an event or a table.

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
3. Draw turns from `agent.turns` and the transcript, with tools that open in place.
4. Add `actionID` and the assistant to `conversation.forget`. Add `tellsForgets`, and hold back the
   line about you when the assistant forgets.
5. Add the link to a message, the line about backups and the switch.
6. Keep unsent messages when you sign out. The web client removes them today.
7. Update the chat journey of `bun verify`, which today says that tools go after a reload and that
   only you can forget.

These v1 tests say what must still hold:

- `apps/web/src/components/composer.test.tsx`, `outbox-item.test.tsx`, `step-group.test.tsx`,
  `step-memories.test.tsx`, `stop-marker.test.tsx`, `rebuild-marker.test.tsx`,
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
3. Let the assistant ask to forget that tool call. Allow the card, and the words are gone from the
   conversation and from the activity.
