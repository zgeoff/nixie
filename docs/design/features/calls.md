# Calls

You talk with the assistant by voice, from any signed-in browser, and the assistant can ring you
when a message would come too late. A
[speech model answers directly](../../decisions/0014-voice-pipeline.md). Each call has a thread of
its own, which holds the transcript, runs the tools and sends the conversation a closing report.

## Behaviours

| What v1 does                                                                                                          | v2      | Reason                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------- |
| Starts a call from the browser, one call at a time                                                                    | Kept    |                                                                                                                      |
| Rings your browsers with a spoken reason, for 45 seconds, at most 3 times an hour                                     | Kept    |                                                                                                                      |
| Holds a ring for do not disturb, quiet hours, a call already open or no browser to ring                               | Kept    |                                                                                                                      |
| Keeps the ring tool from a call's own thread                                                                          | Kept    |                                                                                                                      |
| Gives the call to the first browser that answers, and tells whoever rang how it ended                                 | Kept    |                                                                                                                      |
| Asks for the microphone before it claims the call                                                                     | Kept    |                                                                                                                      |
| Lets only the browser that carries the call connect to its sound                                                      | Kept    |                                                                                                                      |
| Opens the sound with a ticket used once                                                                               | Changed | A connection opens by running an operation as the session, so no ticket is needed                                    |
| Speaks the ring's reason first, when it still can be read                                                             | Kept    |                                                                                                                      |
| Lowers the volume on speech, and cancels the answer on a confirmed interruption                                       | Kept    |                                                                                                                      |
| Writes both sides to the call's thread, and marks a reply cut short, because nobody knows how much of it played       | Kept    |                                                                                                                      |
| Marks the caller's words as dictated, so they never pass for typed ones                                               | Kept    |                                                                                                                      |
| Offers the speech model a smaller set of tools, under the same rules                                                  | Changed | It gets the tools that start loaded, a search, and one tool that calls any other by name, so no list is kept by hand |
| Leaves an action that asks waiting for you on a card, whatever you say aloud                                          | Kept    |                                                                                                                      |
| Lets the conversation brief a running call                                                                            | Kept    |                                                                                                                      |
| Starts with no history, and lets the speech model read recent talk                                                    | Kept    |                                                                                                                      |
| Waits 30 seconds for the same browser after a drop or a restart, and keeps the clock                                  | Kept    |                                                                                                                      |
| Lets the caller stop a goodbye for 2 seconds after it plays                                                           | Kept    |                                                                                                                      |
| Ends the call when its session signs out or you lock it                                                               | Kept    |                                                                                                                      |
| Ends the speech session on a forget, then reconnects without the forgotten words                                      | Kept    |                                                                                                                      |
| Counts started minutes against a daily and a monthly limit, and ends the call at the limit                            | Kept    |                                                                                                                      |
| Refuses to start with no price set                                                                                    | Kept    |                                                                                                                      |
| Sends the conversation a summary, or a line that links the thread when there is none                                  | Kept    |                                                                                                                      |
| Reports again once the approvals left by an ended call have settled                                                   | Kept    |                                                                                                                      |
| Reads the voice, the price, the spoken lines, the key and the limits on rings from deployment files                   | Changed | They are settings you change in the app, and the key goes to the secrets service                                     |
| Stores no sound                                                                                                       | Kept    |                                                                                                                      |
| Keeps a call going when its browser locks by itself, and allows that browser only to hang up                          | Kept    |                                                                                                                      |
| Lets any signed-in browser of yours decline, hang up or read a call, and no wall screen or read-only session          | Kept    |                                                                                                                      |
| Finds past calls by date, reads each transcript, and says in the summary where it is                                  | Kept    |                                                                                                                      |
| Keeps the call going on every page, with a bar that shows the time, captions, mute, hang up and the way back          | Kept    |                                                                                                                      |
| Shows a card that the call raises on the browser that carries the call, and marks that browser in the device list     | Kept    |                                                                                                                      |
| Keeps the provider, model, voice and price a call started with, and ends the call when one of the first three changes | Kept    |                                                                                                                      |
| Allows 16 tool requests in a reply and 5 rounds in a row, and refuses a result over 32,000 characters                 | Kept    |                                                                                                                      |
| Sends a ring's notice with fixed words and no reason, once, for as long as the ring lasts                             | Kept    |                                                                                                                      |
| Says that it dropped out when it reconnects, and opens no speech session while a forget is unfinished                 | Kept    |                                                                                                                      |

## The feature in code

```ts
// You, from a browser
await act('calls.start', {}); //          → { callID: 'cal_7h2m' }
await act('calls.answer', { callID });
await act('calls.decline', { callID });
await act('calls.hang-up', { callID }); // the call's own thread holds it too, as calls_hang_up
await act('calls.listen', { callID }); // opens the live connection below
await act('calls.settings', { doNotDisturb: true });
await act('calls.connect-voice', { key }); // widens access, and names SPEECH_ORIGIN in contacts

// The assistant, in the conversation or a task
await act('calls.ring', { reason: 'Your 3pm moved to 4pm and the venue changed.' });
// → { callID, ringing: true } or { refused: 'quiet_hours' }
await act('calls.brief', { callID, text });
await act('calls.list', { before }); // past calls by date, each with its thread to read
```

A step of the call's thread lasts as long as the call and holds the speech socket. While the socket
is open the step asks `unread` once a second, so a brief reaches the call at once.

```ts
const kit = defineFeature<CallsTables>()({
  name: 'calls',
  subjects: { call: { shortIDPrefix: 'cal' }, settings: { shortIDPrefix: 'cse' } },
  migrations: CALL_MIGRATIONS,
  uses: {
    calls: threads.runners.use<CallsScope>({
      slots: 2,
      runsWhileHeld: true,
      reaches: (tx) => readSpeechPlace(tx), // → [{ origin: SPEECH_ORIGIN, coveredBy: connectedBy }]
      runStep: runCall,
    }),
    messages: threads.messages.use({ ended: callEnded, brief: callBrief }),
    asks: agent.asks.use(),
    speechKey: secrets.use({ type: 'speech-key' }), // bound to SPEECH_ORIGIN when it is kept
  },
});

async function runCall(step: Step<CallsScope>): Promise<void> {
  const tools = options.tools.forStep(step, { list: 'fixed' });
  const context = await readSpeechContext(step); // the words so far, and the log's place
  const forgotten = step.forgotten(context.seq);

  await using speech = await step.network.connect(SPEECH_URL, { secret: speechKey.seal(ref) });

  for await (const heard of speech.messages) {
    // the assistant's words: step.commit((tx) => tx.say({ text, copies: [call] }))
    // a reply cut short:     the same, with isCutShort: true
    // the caller's words:    step.commit((tx) => tx.hear({ text, copies: [call] }))
    // a tool request: tools.use({ toolUseID: request.id, … }), once for each request
    // sound:          the browser's connection, held in memory by call ID
    // forgotten:      when the call's own words went, close and connect again from what is left
  }
}

// Ends a ring that nobody answered. A pause doesn't hold it, as it would hold a timer.
kit.worker({
  name: 'end-rings',
  everyMs: 5_000, // a ring that runs out makes no event of its own
  wakesOn: { subjectTypes: ['calls.call'] },
  runsWhileHeld: true,
  work: endOldRings,
});

// The summary, in the step that follows the call
await kit.uses.asks.ask({ role: 'call-summary', system, prompt, maxTokens, signal: step.stopped });
// → on 'forgotten', build the prompt again and ask once more
```

The browser's half is one live connection:

```ts
const sound: LiveConnection = {
  operation: 'calls.listen', // refused for any browser but the one that carries the call
  maxWaitingBytes: 4 * 1024 * 1024,
  staysWhenLocked: true,
  open: (value, socket) => joinCall(readCallID(value), socket),
};
// → bytes of 24 kHz sound both ways; text for playback marks and possible speech
```

```ts
export interface CallsOptions {
  readonly conversationThreadID: string;
  readonly tools: { forStep: (step: ToolStep, options: { list: 'fixed' }) => ToolSurface };

  // The session in an action's cause, so this feature names no sign-in.
  readonly pickSessionID: (cause: readonly SubjectRef[]) => string | null;

  // How many of your browsers can ring, asked before a ring is promised.
  readonly countRingable: WiredReadPort<[], number>;
  readonly ring: WiredPort<
    [ring: { link: string; endsAtMs: number; cause: readonly SubjectRef[] }],
    void
  >;
  readonly readQuietEndMs: WiredReadPort<[], number | null>;
  readonly renderInstructions: (tx: WiredRead, threadID: string) => Promise<string>;
  readonly paid: PaidPort; // one charge for each minute, keyed by the call and the minute
}

// The distribution lists handleSessionEnd under onSessionEnd and handleLock under onLockByHand.
// whileLocked gets { operation: 'calls.hang-up', by: 'idle' }.
export const handleSessionEnd = kit.port(endCallOfSession);
export const handleLock = kit.port(endCallOfSession);

// For whatever sends the ring to your browsers.
export const isCallLive = kit.readPort(readIsCallLive);
export const isRinging = kit.readPort(readIsRinging); // by the cause that ring was given
export const noteRung = kit.port(writeRung); // how many browsers it reached. 0 ends the ring
```

| Event                               | Clear                                                   | Sealed            |
| ----------------------------------- | ------------------------------------------------------- | ----------------- |
| `calls.opened`                      | who started it, the session, the model, voice and price | the ring's reason |
| `calls.answered`, `calls.connected` | the session, the time                                   |                   |
| `calls.minute-started`              | the minute, the price                                   |                   |
| `calls.ended`                       | who or what ended it                                    |                   |

The words live in the thread's record, so forgetting a message or the call works as on any thread.

- Whatever ends a call writes `calls.ended`, interrupts the thread's step and wakes the next one,
  all in one commit. That next step writes the summary and the report.
- A crash ends the step. The page runs `calls.listen` again, and the next step waits up to 30
  seconds for the same session, then ends the call as dropped.
- Each tool request acts under the speech service's request ID, so a repeat acts once.
- A reply marked `isCutShort` in the thread stays out of what a new speech session is given.
- While nixie is paused, you can go on talking, and what the tools send waits.
- One call at a time is a check on the calls table, not a slot, so a new call can start while the
  last one's summary is written.
- `callEnded` names each message it was drawn from in `copies`, so a forgotten line leaves the
  report.
- The speech service has 12 seconds to open, and 5 to take a tool's result. Past either, the session
  drops and the 30 seconds begin. A call not connected 30 seconds after the answer ends as dropped.
- A rule that comes to deny the speech service closes the socket within a minute, and the call ends
  with that reason.
- When the call ends with a question open, its thread stays open for the answer, then reports it.
- At the spending limit the call speaks the limit line and ends.
- The feature holds the sound that the browser hasn't played, and watches `readWaitingBytes`,
  because a speech service sends faster than sound plays.

The call's instructions are the persona, then lines you can change in the settings: you're on a
call, keep answers short enough to say, start longer work as a task, and never take a yes said aloud
as approval.

## Core designs it uses

- [Thread steps](../core/thread-steps.md): the long step, `hear`, `forgotten` and a pause.
- [Background network](../core/background-network.md): the speech socket and its `reaches`.
- The `tool-surface` design: a fixed list of tools for a runner that isn't the agent.
- [Asks and reads](../../architecture/asks-and-reads.md): the summary.
- [Web connections](../core/web-connections.md): sound both ways, tied to the session.
- [Devices](../core/devices-and-taps.md) and the [browser lock](../core/browser-lock.md): the end of
  a session, a lock you press, and what a locked browser may run.
- [Cards and answers](../../architecture/cards-and-answers.md): finding a card that this call's
  thread raised.

## Open choices

None. The v1 behaviours answer them.
