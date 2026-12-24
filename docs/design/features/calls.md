# Calls

You talk with the assistant out loud from any signed-in browser. When a message would reach you too
late, the assistant can ring you. A
[speech model answers you directly](../../decisions/0014-voice-pipeline.md), and it can use the
assistant's tools while you talk.

A call has a thread of its own, so the conversation goes on beside it. The conversation knows that
you are on a call, can pass things to it, and gets a summary when it ends. Every word stays readable
afterwards, and nixie stores no sound.

## The whole feature in code

```ts
// You, from a browser
await act('calls.start', {}); // → { callID, threadID }
await act('calls.answer', { callID }); // the first browser to answer carries the call
await act('calls.decline', { callID });
await act('calls.hang-up', { callID }); // → { endedBy: 'you' }
await act('calls.listen', { callID }); // opens the sound, for the browser that carries the call
await act('calls.read', {}); // the call now, your settings and the voices
await act('calls.change', { doNotDisturb: true }); // or any other setting, below
await act('calls.connect', { key });
await act('calls.disconnect', {});

// The assistant, in the conversation or a task
await act('calls.ring', { reason: 'Your 3pm moved to 4pm and the venue changed.' });
// → { callID }, or a refusal: { kind: 'quiet-hours' }
await act('calls.brief', { callID, text: 'The plumber wrote back. Friday at 9 works.' });
await act('calls.list', { before }); // past calls by date, each with its thread to read

// The speech model, on the call
await act('calls.goodbye', {}); // ends the call once the goodbye has played
```

```ts
// modules/calls. NEW
const kit = defineFeature<CallsTables>()({
  name: 'calls',
  subjects: { call: { shortIDPrefix: 'cal' }, settings: { shortIDPrefix: 'cse' } },
  migrations: CALLS_MIGRATIONS,
  uses: {
    calls: threads.runners.use<CallsScope>({
      slots: 2, // the call, and the summary of the one before it
      runsWhileHeld: true, // you can go on talking while nixie is paused
      reaches: readSpeechPlace, // [{ origin: speech.origin, coveredBy: connectedBy }]
      runStep: runCall,
    }),
    messages: threads.messages.use({ news, report, brief, closing }),
    asks: agent.asks.use(),
    keys: secrets.use({ type: 'speech-key' }),
  },
});

// One step holds the whole call: the socket to the speech service, and the browser's sound.
async function runCall(step: Step<CallsScope>): Promise<void> {
  const call = await readCall(step);

  if (call.state === 'ended') return reportCall(step, call); // the summary, then the thread ends

  const tools = options.forStep(step, { list: 'fixed' });
  const browser = await browsers.waitFor(call.callID, {
    limitMs: 30_000,
    signal: step.interrupted,
  });

  if (browser === null) return endAsDropped(step, call);

  await using speech = await options.speech.open(await readOpening(step, call, tools), {
    connect: step.network.connect,
    secret: kit.uses.keys.seal(call.keyRef),
  });

  for await (const event of speech.events) {
    // sound      → browser.send(bytes)
    // you spoke  → step.commit((tx) => tx.hear({ text, copies: [call] }))
    // it spoke   → step.commit((tx) => tx.say({ text, copies: [call], isCutShort }))
    // it asks    → tools.use({ toolUseID: request.id, … }), once for each request
  }
}

kit.worker({ name: 'end-rings', everyMs: 5_000, runsWhileHeld: true, work: endOldRings });
```

```ts
// The distribution
const calls = createCalls({
  speech: createGrokVoice(), // NEW: adapters/speech-xai
  conversationThreadID: CONVERSATION_THREAD_ID,
  forStep: (step, list) => assistant.agent.forStep(step, list), // NEW: the agent has this list, and gives it to nobody yet
  wordMessage: assistant.agent.wordMessage, // NEW in this form: today it takes only what a wait missed
  // The feature exports its built-in text as CALL_PROMPT, which the instructions feature lists
  renderInstructions: (wired) => instructing.render('call', ownerValues), // NEW: a third prompt of the instructions feature
  pickSessionID: (cause) => cause.find((one) => one.type === SESSION_SUBJECT_TYPE)?.id ?? null,
  countRingable: notifications.countRingable, // NEW, these three: the notifications feature's
  ring: notifications.ring,
  readQuietEndMs: notifications.readQuietEndMs,
  paid: spending.paidFor('calls.minute'), // NEW: the spending feature's
});

createDevices({
  // …
  whileLocked: [{ operation: 'calls.hang-up', by: 'idle' }],
  onSessionEnd: [calls.handleSessionEnd],
  onLockByHand: [calls.handleLock],
});
createNotifications({
  // …
  calls: { isLive: calls.isCallLive, isRinging: calls.isRinging, onRung: calls.noteRung },
});
createScreens({
  // …
  readCallSession: calls.readCallSession, // so the assistant can show a thing on the browser you call from
});
// buildNixieFiles: opensUploads takes a call's thread too, by isCallThreadID, which this feature exports
serveWeb(nixie, { connections: [calls.sound], origin }); // today serve-web.ts passes [] and null
// buildNixieAsks answers the role 'call-summary' with the conversation's model, and any other as today

// The capabilities table gains a column, 'calls'
'calls.ring': threads, // the conversation and tasks, and never a call
'calls.brief': ['conversation'],
'calls.list': ['you', ...threads, 'calls'],
'calls.goodbye': ['calls'], // its tool starts loaded
// calls.start, answer, decline, hang-up, listen, read, change, connect, disconnect: ['you']

// A starter rule. A ring can't be taken back, so no general rule covers it.
{
  name: 'allow-calls',
  ruling: 'allow',
  effects: ['calls.ring', 'calls.brief'],
  impact: { destinations: 'none' },
  note: 'Ringing you, and passing words to your call, never asks. Do not disturb and quiet hours still hold.',
}
```

## What changes from v1, and why

- **You set calls up on the call page:** the key, the model, the voice, the price, the rings and the
  two lines that the call can say. v1 read them from files and needed a restart.
- **The call's instructions are a prompt that you can change,** beside the persona and the other
  prompts. v1 had them in its code.
- **The speech model can reach every tool the call may use.** It starts with the common ones, and
  finds and calls any other by name. v1 gave it a shorter list that somebody kept by hand.
- **A card that a call raises shows on every open browser,** above whatever page you are on, like
  any card. v1 showed it only on the browser that carried the call.
- **An answer to a card after the call goes to the conversation at once.** v1 kept the call's thread
  open and sent a second report.
- **A new voice or model counts from the next call.** v1 ended the running call. The price was
  already fixed as a call began, and still is.
- **When only the speech service drops, nixie reconnects by itself.** v1 had the browser ask for it.
- **A ring that reaches no browser ends with a message to whoever rang.** v1 gave that as the tool's
  result. A ring still checks first that some browser can ring.
- **The sound opens by running an operation,** so your rules and the activity page cover it. v1 used
  a one-time ticket.

Everything else stays as in v1. These are easy to overlook:

- The browser gets the microphone before it starts or answers. A blocked microphone then never
  claims the call.
- One call at a time, and a ring that nobody has answered counts as one.
- The conversation hears that a call started, was answered and ended, and may end each of those
  turns with nothing said.
- An unanswered ring makes no turn, no charge and no summary.
- A yes that you say aloud approves nothing. The card waits on your screen, and the talk goes on.
- A call starts with no history. The speech model can read the conversation when you refer to it.
- A summary is written by the conversation's own model, not by the speech model.
- After an interruption nobody knows how much you heard. The line is kept and marked as cut short,
  and a new speech session isn't given it.
- The assistant can tell which of your screens carries the call, once the call is live.
- An open page shows nothing for a ring by itself. The notification leads to the answer screen.
- The provider can also charge for text, so your allowance doesn't cap its invoice.

## Choices only you can make

- **Should the call screen show live captions?** v1 always does. The pick is to keep them behind
  "Show the words", closed until you press it. You're listening, so they mostly pull your eyes to
  the screen, and they still help with a name or a number you didn't catch.

## The detail

### Operations

| Operation    | Gives                                        | Refuses                                                                                                                               |
| ------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `start`      | `callID`, `threadID`                         | `not-connected`, `no-price`, `call-running`, `no-room`                                                                                |
| `answer`     | `callID`, `threadID`                         | `not-found`, `ring-over`, also once another browser answered. The same browser's repeat is answered again                             |
| `decline`    | who ended it                                 | `not-found`, `answered`                                                                                                               |
| `hang-up`    | who ended it, with the first reason kept     | `not-found`                                                                                                                           |
| `listen`     | the call, for the connection                 | `not-found`, `other-browser`                                                                                                          |
| `read`       | what the page shows, below                   |                                                                                                                                       |
| `change`     | the settings                                 | `no-voice`                                                                                                                            |
| `connect`    | nothing. A wrong key shows at its first call | nothing                                                                                                                               |
| `disconnect` | whether a key was kept. It ends a live call  | nothing                                                                                                                               |
| `ring`       | `callID`                                     | in this order: `do-not-disturb`, `quiet-hours`, `call-running`, `no-browser`, `too-many` past the hour's limit, `no-price`, `no-room` |
| `brief`      | nothing                                      | `not-found`, `ended`                                                                                                                  |
| `list`       | 20 calls a page, newest first                |                                                                                                                                       |
| `goodbye`    | nothing                                      |                                                                                                                                       |

- A ring's `reason` is 1 to 500 characters. A brief is 1 to 4,000.
- `read`, `list` and `listen` change nothing. `start`, `answer`, `decline`, `hang-up`, `ring` and
  `brief` change data and can't be undone. `change` and `goodbye` can.
- `connect` takes the key as secret input, widens access, and names the speech service's origin in
  `contacts`. The runner's `reaches` names that action in `coveredBy`, so no call asks you again.
- No operation lists a destination. The rules judge the speech service through `reaches`, before a
  step and each minute while the socket is open. A rule that comes to deny it ends the call within a
  minute.
- Without a key, `ring` isn't offered, so the assistant has no tool that can only fail.
- A card appears only when one of your rules asks. For a ring it shows the reason, which you can
  edit.
- Every operation that is yours works from any signed-in browser. A wall screen and a reader's token
  hold none of them.

The column `calls` has every tool of the conversation, apart from these:

- `calls.ring` and `calls.brief`, which make no sense on a call
- `scripts.run`, so a call has no execute tool. A script is longer work, which a call hands to a
  task
- `conversation.forget`, which works on the conversation's own thread

A call opens the files that you uploaded, as the conversation does, so you can ask about a recording
you sent. A task that a call starts reports to the conversation, as every task does.

### From start to end

| State        | Begins with                                                      | Ends when                                                                              |
| ------------ | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `ringing`    | `calls.ring`                                                     | a browser answers, you decline, the ring's time passes, or the push reached no browser |
| `connecting` | `calls.start` or `calls.answer`                                  | the speech service is ready, or 30 seconds pass                                        |
| `live`       | the first ready speech session, and the first charge             | whatever ends the call                                                                 |
| `ended`      | one of `you`, `nixie`, `budget`, `missed`, `declined`, `dropped` | never. A second end keeps the first reason                                             |

- **The thread** opens with the call, with the conversation as its starter. While the call rings, a
  brief waits there and starts no step. Starting or answering wakes the thread.
- **The end** is one commit, whoever makes it. It writes `calls.ended`, charges the minutes that are
  owed, interrupts the step, delivers `closing` to the call's thread, and tells the conversation.
  For a ring that nobody answered it finishes the thread and wakes only whoever rang.
- **The minutes** count from the first time the call was live, a dropped connection included. Each
  started minute is charged once, under the call and the minute. The first is charged in the commit
  that makes the call live. The allowance is on the [spending](spending.md) page. With no room for
  the next, the call says the budget line and ends.
- **The summary** is one ask, over at most the last 32,000 characters of the transcript. The report
  gives the summary and the thread to read. When the ask gives no answer, the report says that there
  is no summary, and lists what the call's actions came to. After `forgotten` it builds the prompt
  again and asks once more.
- **The report** lists every line it was drawn from in `copies`, so a forgotten line leaves the
  conversation too. Then the thread finishes. An answer that comes later goes to the thread's
  starter, which is the conversation.

What the assistant is told:

| Message to       | When                                                                                        | Wakes |
| ---------------- | ------------------------------------------------------------------------------------------- | ----- |
| the conversation | you started a call, with its ID, so that it can pass a brief. Also when a ring is answered  | yes   |
| the conversation | a call ended, by whom, and that a summary follows. Then the report                          | yes   |
| whoever rang     | the ring was answered, declined, missed, or reached no browser                              | yes   |
| the call         | a brief, or a late result of one of its own actions, said to the speech model as background | yes   |

When the conversation is the one that rang, it gets one message for the answer and not two.

### The speech session

```ts
// Declared by the feature. The adapter imports nothing of it: its type fits by shape.
interface SpeechService {
  readonly name: string;
  readonly origin: string;
  readonly keySites: Binding;
  readonly defaults: { readonly model: string; readonly dollarsPerMinute: number };
  readonly voices: readonly string[]; // the first is the default
  readonly open: (opening: Opening, context: SpeechContext) => Promise<SpeechSession>; // 12 seconds
}

interface Opening {
  readonly model: string;
  readonly instructions: string;
  readonly voice: string;
  readonly tools: readonly ToolSpec[]; // fixed once it is open
  readonly signal: AbortSignal;
}

interface SpeechSession extends AsyncDisposable {
  readonly events: AsyncIterable<SpeechEvent>;
  readonly hear: (sound: Uint8Array) => void; // the microphone
  readonly noteBrowser: (signal: string) => void; // what the browser said of its playback
  readonly say: (text: string, how: 'aloud' | 'background') => void;
  readonly giveResults: (requestID: string, results: readonly ToolText[]) => Promise<void>;
}

type SpeechEvent =
  | { readonly kind: 'sound'; readonly bytes: Uint8Array }
  | { readonly kind: 'signal'; readonly text: string } // for the browser's playback
  | { readonly kind: 'heard'; readonly text: string }
  | { readonly kind: 'spoke'; readonly text: string; readonly isCutShort: boolean }
  | { readonly kind: 'asks'; readonly id: string; readonly requests: readonly ToolRequest[] }
  | { readonly kind: 'quiet' }; // the reply has played to its end
```

- **Order.** The browser joins first, then the service opens, so no paid session waits for a
  browser.
- **A new session** gets the instructions, and the thread's last 40 lines up to 24,000 characters,
  sent as background and without the lines that were cut short. The first session of a ring says the
  ring's reason first. A later session says the line for a reconnect.
- **While the socket is open** the step asks `unread` each second, so a brief reaches the call at
  once. The speech model takes it as background and brings it up at a pause, never over you. The
  same tick charges the minutes.
- **Tools.** Each request acts under the service's request ID, so a repeat acts once. A reply may
  ask for 16 tools, and 5 replies in a row may ask for tools. Past either, the session drops. A
  result over 32,000 characters is replaced by a sentence that says so. A failure says that nothing
  confirms the outcome, and to repeat no action. The service has 5 seconds to take the results.
- **Results of an older session** stay out of a new one, except as the thread's own record.
- **Interruptions.** The browser lowers the volume on possible speech, and only speech counts. After
  a confirmed interruption the adapter cancels the reply, waits for quiet and sends what you said
  once. When that takes over 5 seconds, it drops the sound, and the page asks you to repeat.
- **A goodbye.** After `calls.goodbye` the call ends 2 seconds after the reply has played, and
  within 15 seconds in any case. When you speak meanwhile, the call goes on.
- **Losing one side.** When the socket drops, the step opens another, every 2 seconds for up to 30.
  When the browser drops, the step waits 30 seconds for `calls.listen` from the same session. Then
  the call ends as `dropped`. A key that the service refuses ends it at once.

### The browser's sound

```ts
const sound: LiveConnection = {
  operation: 'calls.listen',
  maxWaitingBytes: 4 * 1024 * 1024, // about 80 seconds of sound
  staysWhenLocked: true,
  open: (value, socket) => browsers.join(readCallID(value), socket),
};
// bytes: 24 kHz mono 16-bit sound, both ways, in frames of 20 ms
// text from the browser: overlap, quiet, drained:<reply>
// text to the browser: ready, heard, response:<reply>, finished:<reply>, retry:cancel, retry:commit
```

- A second connection for the same call takes the place of the first.
- `browsers` is a map in memory, from a call to its open connection. Nothing in it needs to survive
  a restart.
- The speech service sends faster than sound plays, so the feature holds back what the browser
  hasn't taken, by `readWaitingBytes`. The browser drops the call when 48,000 bytes of the
  microphone wait.
- The connection checks that it comes from nixie's own address, so the web server gets that address
  with this feature.

### What is stored

| Event                  | In clear                                                                                | Sealed            |
| ---------------------- | --------------------------------------------------------------------------------------- | ----------------- |
| `calls.opened`         | who started it, the session or the thread that rang, the thread, model, voice and price | the ring's reason |
| `calls.answered`       | the session                                                                             |                   |
| `calls.connected`      | whether it is the first time                                                            |                   |
| `calls.minute-started` | the minute                                                                              |                   |
| `calls.ended`          | who or what ended it                                                                    |                   |
| `calls.key-changed`    | the key's ref and the action that brought it, or null                                   |                   |

- One table, `calls_calls`, has a row for each call: its state, session, thread, times, minutes
  charged and end. The settings are kept with the settings package:

  | Setting                             | Starts as                                                                              |
  | ----------------------------------- | -------------------------------------------------------------------------------------- |
  | `model`, `voice`                    | what the adapter ships with                                                            |
  | `dollarsPerMinute`                  | the price of that model. Another model clears it, and no call starts until you set one |
  | `doNotDisturb`, `ringsInQuietHours` | off                                                                                    |
  | `ringSeconds`, `ringsPerHour`       | 45 and 3                                                                               |
  | `reconnectLine`                     | "I dropped out for a second."                                                          |
  | `budgetLine`                        | "The calls budget is used up for now, so I need to end this call."                     |

- "One call at a time" is a check on that table, in the commit that opens a call.
- The words live in the thread's record. Your words are marked as spoken, so they never pass for
  typed ones.
- Every line copies the call. Forgetting the call erases its lines, the reason and the report.

### In your browser

- **The Calls page,** at `/calls`, starts a call, and shows the state, the time, mute and hang up.
  It has the switch for do not disturb. Below are the settings, the key and your past calls. Without
  a key it shows only the field for one, and says that your voice, the persona and tool results go
  to that service.
- **A past call,** at `/calls/<callID>`, shows its lines, its actions and how it ended.
- **The answer screen,** at `/calls?ring=<callID>`, has Answer and Decline, and says so when the
  ring is over.
- **The bar** shows on every other page during a call: the time, mute, hang up and the way back. You
  can look at anything while you talk.
- **The words** are v1's, for each state, each reason a call didn't start, and each way it ended.
  They include "Connection unstable" and "Missed that · please repeat", and for a ring "Another
  device answered this call." and "The call did not connect. Answer again to connect it."
- **A soft tone** plays from your press until the call begins to connect. It stays on the speaker,
  and the speech service never hears it.
- **Call diagnostics** is a closed part of the screen during and after a call. "Mark interruption"
  notes the moment, and "Save call log" downloads the last 30,000 playback events with their times
  and volume levels. The log lives in the page's memory and holds no sound and no words. It is what
  you tune the sound with.
- **A hang-up that fails** says so and lets you try again. The microphone stops at once either way.
- The call lives in the module's `Provider`, above the pages, so moving between them never ends it.
  The sound itself lives outside React, because a lock removes everything that shows what nixie
  holds.
- **When the browser locks itself,** the call goes on, and the cover offers Hang up. A connection
  that drops after that can't come back, so the call ends as dropped.
- **When you press Lock,** the page first asks, because it ends the call: `describeLock` reads
  `calls.read`, which says whether this browser carries it. Signing out ends it too.
- The microphone comes from `apps/web/src/system/microphone/`, which
  [voice typing](voice.md#in-your-browser) shares.

```ts
await act('calls.read', {});
// → { isConnected: true, service: 'Grok Voice', voices: ['eve', …], settings,
//     call: { callID, threadID, state: 'live', isHere: true, startedAtMs, ringEndsAtMs: null } }
```

### When something arrives in the middle

| Arrives                           | What happens                                                                                                                                                                                       |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a forget                          | The step reads its lines again, and what each tool result of this session says now. When one of them went, it opens a new speech session from what is left. Any other forget leaves the call alone |
| a forget of the ring's reason     | The call opens without it                                                                                                                                                                          |
| a pause                           | The call goes on. Reads work, and what a tool sends waits                                                                                                                                          |
| a crash or a restart              | The step starts again and waits 30 seconds for the browser, which opens its connection again by itself                                                                                             |
| a crash while it rings            | The ring goes on, and ends at its own time                                                                                                                                                         |
| a crash during the summary        | The step starts again and asks again. The report is delivered under the call's ID, so there is one                                                                                                 |
| a silent speech service           | 12 seconds to open, and 5 to take a result. Then it counts as dropped                                                                                                                              |
| two browsers that answer at once  | The first commit wins, and the other reads that the ring is over                                                                                                                                   |
| do not disturb, just after a ring | The push looks again before it goes, by `isRinging`, which is false then. The ring ends as missed                                                                                                  |
| a restore                         | Every session has ended, so a call that was live in the copy ends as dropped                                                                                                                       |

## How it's built

These are built: long steps with `unread`, `hear` and `isCutShort`, a socket in a step with its
`reaches`, the fixed tool list, asks, live connections, the lock's and the session's hooks, and the
page's cover and lock question.

This feature waits for [notifications](notifications.md), [spending](spending.md), a prompt for
calls in [instructions](instructions.md), and the agent handing out its joined tool list and its
wording.

1. The states, the operations, the ring and its worker, with a speech service from the test utils
   that answers from a script.
2. The step: the session, the tools, the minutes, reconnecting and the goodbye.
3. The end, the summary and the messages to the conversation.
4. The wiring: the `calls` column, the rule, the devices hooks, the model for the summary, and
   nixie's address and the connection in the web server.
5. The adapter `adapters/speech-xai`, from v1's, with its turns and its limits. Check the price for
   a minute against the provider's list first.
6. The pages, the bar and the cover, with v1's two sound files from `apps/web/public/voice/`.

Bring these v1 tests across:

- `modules/calls/src/**/*.test.ts`, apart from the ticket's and the second report's. The settings
  files' tests become tests of `calls.change`
- `adapters/speech-xai/src/*.test.ts`
- `apps/server/src/call/*.test.ts`
- `apps/server/e2e/`: `journey-call-screen.browser.test.ts`, `recover-call-hand-off.test.ts`,
  `runtime-call-ring.test.ts`, and the two for calls that are off
- `apps/web/src/call/*.test.ts` and `*.test.tsx`, apart from the cards

Add these, which v1 has no test for:

- After an idle lock you can hang up and do nothing else.
- A forget of an unrelated note leaves the socket open, and a forget of your last line replaces it.
- A card answered after the call reaches the conversation once.
- A second call starts while the first one's summary is written.

In `bun verify`, with a speech service that answers from a script:

1. Start a call, have the assistant use a tool, move to another page and back, and hang up. The
   conversation gets the summary, and the call's page has every line.
2. Pass a brief from the conversation, and the speech service gets it as background.
3. Have a call ask for something that needs you. The card shows, the talk goes on, and you answer
   after the call.
4. Let the assistant ring. Answer once, decline once, and leave one until it ends. Turn on do not
   disturb, and the ring is refused.
5. Restart nixie during a call, and the call comes back.
6. Use up the allowance, and the call says so and ends.
