# Calls

The user talks with the assistant by voice, from any signed-in browser, and the assistant can ring
the user when a message would come too late. A
[speech model answers directly](../../decisions/0014-voice-pipeline.md). Each call has a thread of
its own, which holds the transcript, runs the tools and sends the conversation a closing report.

## Behaviours

| What v1 does                                                                               | v2      | Reason                                                                            |
| ------------------------------------------------------------------------------------------ | ------- | --------------------------------------------------------------------------------- |
| Starts a call from the browser, one call at a time                                         | Kept    |                                                                                   |
| Rings the user's browsers with a spoken reason, for 45 seconds, at most 3 times an hour    | Kept    |                                                                                   |
| Holds a ring for do not disturb, quiet hours, a call already open or no browser to ring    | Kept    |                                                                                   |
| Keeps the ring tool from a call's own thread                                               | Kept    |                                                                                   |
| Gives the call to the first browser that answers, and tells whoever rang how it ended      | Kept    |                                                                                   |
| Asks for the microphone before it claims the call                                          | Kept    |                                                                                   |     | Lets only the browser that carries the call connect to its sound | Kept |     |
| Opens the sound with a ticket used once                                                    | Changed | A connection opens by running an operation as the session, so no ticket is needed |
| Speaks the ring's reason first, when it still can be read                                  | Kept    |                                                                                   |
| Lowers the volume on speech, and cancels the answer on a confirmed interruption            | Kept    |                                                                                   |
| Writes both sides to the call's thread, and marks a reply cut short with what was heard    | Kept    |                                                                                   |
| Marks the caller's words as dictated, so they never pass for typed ones                    | Kept    |                                                                                   |
| Offers the speech model a smaller set of tools, under the same rules                       | Kept    |                                                                                   |
| Leaves an action that asks waiting for the user on a card, whatever they say aloud         | Kept    |                                                                                   |
| Lets the conversation brief a running call                                                 | Kept    |                                                                                   |
| Starts with no history, and lets the speech model read recent talk                         | Kept    |                                                                                   |
| Waits 30 seconds for the same browser after a drop or a restart, and keeps the clock       | Kept    |                                                                                   |
| Lets the caller stop a goodbye for 2 seconds after it plays                                | Kept    |                                                                                   |
| Ends the call when its session signs out or is locked                                      | Kept    |                                                                                   |
| Ends the speech session on a forget, then reconnects without the forgotten words           | Kept    |                                                                                   |
| Counts started minutes against a daily and a monthly limit, and ends the call at the limit | Kept    |                                                                                   |
| Refuses to start with no price set                                                         | Kept    |                                                                                   |
| Sends the conversation a summary, or a line that links the thread when there is none       | Kept    |                                                                                   |
| Reports again once the approvals left by an ended call have settled                        | Kept    |                                                                                   |
| Reads the voice, the price and the spoken lines from definition files                      | Changed | They are settings the user changes in the app                                     |
| Stores no sound                                                                            | Kept    |                                                                                   |

## The feature in code

```ts
// The user, from a browser
await act('calls.start', {}); //          → { callID: 'cal_7h2m' }
await act('calls.answer', { callID });
await act('calls.decline', { callID });
await act('calls.hang-up', { callID }); // the call's own thread holds it too, as call_hang_up
await act('calls.listen', { callID }); // opens the live connection below
await act('calls.settings', { doNotDisturb: true });

// The assistant, in the conversation or a task
await act('calls.ring', { reason: 'Your 3pm moved to 4pm and the venue changed.' });
// → { callID, ringing: true } or { refused: 'quiet-hours' }
await act('calls.brief', { callID, text });
```

A step of the call's thread lasts as long as the call. It holds the speech socket, and its messages
arrive through the same `unread` that any runner reads.

```ts
const kit = defineFeature<CallsTables>()({
  name: 'calls',
  subjects: { call: { shortIDPrefix: 'cal' }, settings: { shortIDPrefix: 'cse' } },
  migrations: CALL_MIGRATIONS,
  uses: {
    calls: threads.runners.use<CallsScope>({ slots: 1, runsWhileHeld: true, runStep: runCall }),
    messages: threads.messages.use({ ended: callEnded, brief: callBrief }),
    rings: timers.use<CallsScope>({ onDue: endUnansweredRing }),
    speechKey: secrets.use({ type: 'speech-key', sites: SPEECH_SITES }),
  },
});

async function runCall(step: Step<CallsScope>): Promise<void> {
  const tools = options.tools.forStep(step); // NEW the tool surface for a runner with no agent

  const speech = await step.connect(SPEECH_URL, { secret: kit.uses.speechKey.seal(ref) }); // NEW

  for await (const heard of speech.messages) {
    // spoken words:  step.commit((tx) => tx.say(…))
    // a tool request: tools.use(request), which acts as the thread, once for each request
    // sound:          the browser's connection, held in memory by call ID
  }
}
```

The browser's half is one live connection:

```ts
const sound: LiveConnection = {
  // NEW
  operation: 'calls.listen',
  open: (value, socket) => joinCall(readCallID(value), socket),
};
// → bytes of 24 kHz sound both ways; text for playback marks and possible speech
```

```ts
export interface CallsOptions {
  readonly conversationThreadID: string;

  // The session in an action's cause, so this feature names no sign-in.
  readonly pickSessionID: (cause: readonly SubjectRef[]) => string | null;

  // Rings the user's browsers until a time. The distribution wires it to whatever notifies.
  readonly ring: (wired: WiredTx, ring: { callID: string; untilMs: number }) => Promise<RingStart>;
  readonly readQuietUntilMs: (wired: WiredRead) => Promise<number | null>;
  readonly renderInstructions: (tx: WiredRead, threadID: string) => Promise<string>;
  readonly askModel: (ask: ModelAsk) => Promise<string | null>; // NEW writes the summary
}

export const sessionEnded = kit.port(endCallOfSession); // NEW runs when a session ends or locks
```

| Event                               | Clear                       | Sealed            |
| ----------------------------------- | --------------------------- | ----------------- |
| `calls.opened`                      | who started it, the session | the ring's reason |
| `calls.answered`, `calls.connected` | the session, the time       |                   |
| `calls.minute-started`              | the minute, the price       |                   |
| `calls.ended`                       | who or what ended it        |                   |

The words live in the thread's record, so forgetting a message or the call works as on any thread.

- A crash ends the step. The next step waits up to 30 seconds for the same session, then ends the
  call as dropped.
- Each tool request acts under the speech service's request ID, so a repeat acts once.
- When a step's messages or words are forgotten, it closes the speech socket and opens another from
  the record that is left.
- While nixie is paused, the user can go on talking. Sends and approved actions wait.
- When the call ends with a question open, its thread stays open for the answer, then reports it.
- The feature counts minutes itself. At the limit it speaks the limit line and ends the call.

The call's instructions are the persona, then: you're on a call, keep answers short enough to say,
start longer work as a task, and never take a yes said aloud as approval.

## What it needs from the core

- **Assistant tools:** the tools a thread may use, with their wording and results, for a runner that
  isn't the agent.
- **Kernel or threads:** a way out for a runner's step that names its site. A socket open for an
  hour fits neither a send nor a poll.
- **Web server:** live connections that carry sound both ways, tied to the session. A speech service
  sends sound faster than it plays. The feature must hold what the browser hasn't played, because a
  backlog over the server's 1 MB limit ends the connection.
- **Web server and devices:** a hook that runs when a session ends or is locked.
- **Agent:** one question to a model with no thread, for the summary.
- **Threads:** a signal to a running step when something its thread holds is forgotten.

## Open choices

None. The v1 behaviours answer them.
