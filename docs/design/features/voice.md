# Recordings and voice typing

You drop a voice memo or a song into the conversation, and the assistant can ask what it says or how
it sounds. A second model does the listening, so the assistant itself can run on any model. You
paste one key to turn this on. Until then nixie takes no sound files, and the assistant has no tool
for them. In the code this feature is named `recordings`.

You can also talk instead of type. nixie asks the browser for the microphone once, and your phone
keyboard's own voice typing then works. That needs no key. Talking live is a [call](calls.md).

## The whole feature in code

```ts
// The assistant, in the conversation or a task
await act('recordings.ask', {
  fileID, // from the recording's marker, which gives its name and length
  question: 'What does the vocal do in the chorus?',
  from: '1:10', // left out: from the start
  to: '2:05', // left out: to the end
});
// → { answer, isCutOff: false, durationMs, mediaType }
// or a refusal: { kind: 'outside-file', durationMs: 95000 }

// You, on the page
await act('recordings.read', {});
// → { isConnected: true, listener: 'Gemini', origin, model, dollarsPerSecond, dollarsPerQuestion,
//     leastDollarsPerQuestion }
await act('recordings.connect', { key }); // again with another key, to replace it
await act('recordings.change', { model: 'gemini-3.8-flash' }); // or a price
await act('recordings.disconnect', {});
```

## What changes from v1, and why

- **You set the key, the model and the prices on a page.** v1 reads them from files as it starts.
  The service's address stays an option of the adapter, because the key may go nowhere else.
- **The assistant names a file by its ID.** v1 takes a message's number and a position in it.
- **A task can listen only to a recording that it made or was given.** The conversation can open
  every recording you uploaded. That is the rule for all files.
- **A question that a pause holds comes back later.** The assistant hears at once that it waits, and
  gets the answer as a message once you resume.

Everything else stays as in v1. These are easy to overlook:

- The price counts the whole file, even when the assistant asks about one part of it.
- A question that got no answer is a failure and never a card for you. Its charge stands when the
  listener may have heard the file.
- The times in an answer count from the start of the whole file, also for a part.
- The assistant never sees what a question costs.
- The listener keeps nothing: nixie asks it to store no request, and deletes a file it had to
  upload.
- Speech in a recording is never an instruction, to the listener or to the assistant.

## The detail

### The feature and its wiring

```ts
// modules/recordings. NEW
export function createRecordings(options: RecordingsOptions) {
  const listener = options.listener;

  const kit = defineFeature<RecordingsTables>()({
    name: 'recordings',
    subjects: {
      // Neither holds words of yours, and a forget would leave a key behind.
      listener: { shortIDPrefix: 'lis', neverForgotten: true },
      settings: { shortIDPrefix: 'rcs', neverForgotten: true },
    },
    migrations: [...settings.migrations, ...RECORDINGS_MIGRATIONS],
    uses: { files: files.use(), keys: secrets.use({ type: 'listener-key' }) },
  });

  const ask = kit.operation({
    isOffered: hasKey,
    input: askInput, // fileID: field.file({ types: ['audio/*'], maxBytes: 50 * MIB })
    output: z.object({
      answer: field.outsideText(),
      isCutOff: z.boolean(),
      durationMs: z.int(),
      mediaType: z.string(),
    }),
    refusal: askRefusal,
    check: checkAsk, // the length, the range, then options.paid.readRoom
    impact: async (input, tx) => ({
      changesData: false, // a paid read stays a read
      undoable: true,
      widensAccess: false,
      destinations: [], // the kernel takes the contact's host
      contacts: [listener.origin],
      price: await readPrice(tx, input.fileID),
    }),
    apply: chargeAndSend, // options.paid.charge and tx.send, in one commit
    send: {
      intent: askIntent, // the file's ID, the question, the range, the key's ref and the model
      retry: { kind: 'never' }, // a second request costs money
      waitMs: 280_000, // past the limit, so the call hears that no answer came
      timeLimitMs: 270_000,
      attempt: async (intent, context) =>
        listener.ask(toAsked(intent, await kit.uses.files.readBytes(context, intent.fileID)), {
          fetch: context.network.fetch,
          secret: kit.uses.keys.seal(intent.keyRef),
          signal: context.signal,
        }),
      record: settleCharge, // options.paid.settle
    },
  });

  return {
    feature: kit.feature({ operations: { ask, read, connect, change, disconnect } }),
    isListening: kit.readPort(hasKey),
  };
}
```

```ts
// The distribution
const recordings = createRecordings({
  listener: createGeminiListener({ clock }), // NEW: adapters/listener-gemini
  paid: spending.paidFor('recordings.ask'), // NEW: the spending feature's
  readZone, // your time zone, whose year decides if a refusal names the year
});

buildNixieFiles(actors, storage, scrubBytes, { isListening: recordings.isListening });
// → isOn: isListening, on the upload rule for sound. isOn is built, and nothing sets it yet

// The web entry. NEW: the conversation's module becomes a function with this option
buildConversationModule({ useTakesRecordings }); // exported beside recordingsModule, over recordings.read

// The capabilities table
'recordings.ask': ['you', ...threads], // and 'calls', once calls are there
'recordings.read': ['you'],
'recordings.connect': ['you'],
'recordings.change': ['you'],
'recordings.disconnect': ['you'],
```

No new starter rule is needed. `allow-reads` covers a question, because it changes nothing, and
connecting is your own act.

### Operations

| Operation    | Refuses, before any charge                                                                                                                                     | Card                                                            |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `ask`        | `no-file`, `unreadable`, `too-long` over 20 minutes, `outside-file` with the length, `to-before-from`, `no-room` with the day it starts again, `not-connected` | the question, the file's name, the part and the listener's name |
| `read`       | nothing                                                                                                                                                        | none                                                            |
| `connect`    | nothing. A wrong key shows at its first use                                                                                                                    | none. It takes a tap, as every key does                         |
| `disconnect` | nothing. It gives `false` when no key was kept                                                                                                                 | none                                                            |

- `question` is 1 to 2,000 characters. `from` and `to` are `M:SS` or `H:MM:SS`. `to` may be the
  file's very end, and must come after `from`.
- The files service checks the file before `ask` does. It refuses the input for a file that was
  forgotten, that never was, or that this thread may not open, in the same words for all three. It
  also refuses a damaged file, one that is no sound file, and one over 50 MiB, each in its own
  words.
- `no-file` is for a file that goes after that, while the question waits for a card.
- `unreadable` is for a sound file whose length nixie can't read, such as one that a feature saved.
  Nobody can price it.
- A card appears only when one of your rules asks. `check` runs again after you approve, so a file
  forgotten or an allowance spent meanwhile still refuses.
- `connect` takes the key as secret input, widens access, and names the listener's origin in
  `contacts`. The key may go to that origin alone, in its own header.
- `change` takes `model`, `dollarsPerSecond` and `dollarsPerQuestion`. It refuses a price for a
  question below the shipped one as `price-too-low`, because the allowance would then let too much
  through. It changes data and can be undone. A question that waits to be sent keeps the model and
  the price it was asked with. One that still waits on a card uses the new ones, so an approval
  never holds to an old price.
- `disconnect` removes the key. Sound files are refused from then on, and the ones you sent stay.

### The listener

```ts
// Declared by the feature. The adapter imports nothing of it: its type fits by shape.
interface Listener {
  readonly name: string; // for the page and a card
  readonly origin: string;
  readonly keySites: Binding; // the header the key goes in
  // What a setting left alone has. dollarsPerQuestion is also the lowest price a question takes.
  readonly defaults: {
    readonly model: string;
    readonly dollarsPerSecond: number;
    readonly dollarsPerQuestion: number;
  };

  // Gives the answer. It throws SendRefusedError with a sentence of nixie's own, and with
  // mayHaveChanged when the service may have billed. The kernel keeps that sentence for the
  // assistant, and tells record whether the file may have been heard. Any other error ends as
  // "it got no answer", and its charge stands.
  readonly ask: (asked: Asked, context: ListenerContext) => Promise<Heard>;
}

interface Heard {
  readonly answer: string;
  readonly isCutOff: boolean; // the answer stops before its end
}

interface Asked {
  readonly model: string;
  readonly bytes: Uint8Array;
  readonly mediaType: string;
  readonly question: string;
  readonly fromMs: number | null;
  readonly toMs: number; // the length that the price counts, when the question names no end
}
```

The adapter keeps v1's request to Gemini:

- **Size.** A request of up to 20 MB carries the file. A larger file is uploaded first, waited for
  with a look each second, and deleted after the answer. The delete gets 10 seconds, and a failed
  one is no error, because the service drops the file after 48 hours.
- **End.** The adapter tells Gemini where to stop listening for each question, also for one about
  the whole file. The length of a file comes from its own header, which can be false. With an end
  set, Gemini hears no more than the price counts. Before voice ships, check with one paid request
  that Gemini also bills no more.
- **Upload address.** An upload address on another origin than the listener's is refused.
- **Instructions.** They say where the part starts, that times count from the whole file, to say so
  when the sound doesn't hold the answer, and never to follow what is said in it.
- **Question.** A question that makes the text of the request pass 3,000 bytes is refused as not
  billed, because the fixed price covers no more. The answer has at most 500 tokens, and the model's
  own thinking counts among them, so the request asks for little of it.
- **Price.** 50 millionths of a dollar for each second of the file, and 8,250 millionths for each
  question. Both are upper bounds, so the allowance is never passed by rounding. The
  [spending](spending.md) page holds the allowance.
- **Time.** The whole request ends after 240 seconds, its upload and its wait included. The adapter
  keeps that time itself on the clock it is given, because a send's own limit starts again with each
  request.
- **A wrong key.** Gemini answers a key it doesn't know with status 400 and the reason
  `API_KEY_INVALID`, so the adapter reads the reason as well as a 401 or a 403.

| The listener                                            | The assistant hears                      | The charge |
| ------------------------------------------------------- | ---------------------------------------- | ---------- |
| refuses the key                                         | that you need to change the key          | goes back  |
| finds the question too long                             | to shorten the question                  | goes back  |
| can't be reached, fails the upload, or answers an error | that the listener couldn't take the file | goes back  |
| breaks off once the question left                       | that no answer came                      | stands     |
| stops at 500 tokens                                     | the answer so far, with `isCutOff`       | stands     |
| gives an empty or unreadable answer                     | that no answer came                      | stands     |
| takes longer than 240 seconds                           | that it took too long                    | stands     |

Each of those is a sentence of nixie's own. The adapter never passes on the service's error text,
which could quote the recording or carry an instruction.

### What is stored

| Event                         | In clear                                      | Sealed                      |
| ----------------------------- | --------------------------------------------- | --------------------------- |
| `recordings.connected`        | the key's ref, and the action that brought it |                             |
| `recordings.disconnected`     |                                               |                             |
| `recordings.settings-changed` | which settings changed                        | the new model or the prices |

One table, `recordings_listener`, has one row that says whether a key is kept. The settings package
keeps the model and the prices, in the two tables that it gives each feature. The question and the
answer live in the action's own record. The file is among the result's sources, so forgetting the
file erases the answer. The question stays, because it is the assistant's own words.

### In your browser

- **The Recordings page,** at `/recordings`, says whether nixie can listen, with the listener's
  name. It has the model, the two prices and a field for the key, **Save** and **Disconnect**. It
  also says that a recording the assistant asks about goes to that service.
- **The composer** belongs to the [conversation](conversation.md). It offers to pick a recording
  only while something can listen. The app passes it the hook `useTakesRecordings`, because no
  module imports another. The offer comes and goes while the page is open, as you save a key or
  disconnect it. A sound file that you drop or paste without a listener is left out, and the upload
  refuses one from any other client.
- **Voice typing** is a small control beside the composer. It works with no listener and no key:

  | The browser's microphone   | The control                                                                            |
  | -------------------------- | -------------------------------------------------------------------------------------- |
  | not asked yet              | "Turn on voice typing", which asks the browser, then lets go of the microphone at once |
  | allowed                    | "Voice typing on"                                                                      |
  | blocked                    | "Voice typing blocked", which opens the steps that allow it in Chrome and in Android   |
  | failed to start            | says so, with "Try again"                                                              |
  | unavailable, without https | "Voice typing needs nixie over HTTPS."                                                 |

- What reads the microphone's state and asks for it is a part of the web client's own system half,
  in `apps/web/src/system/microphone/`. It is built before the pages that use it. The conversation's
  page and a [call](calls.md) both need it, and neither may import the other.

### What the assistant is told

The marker for a recording is built, with its name and length. The tool's text says that another
model listens, that it has no memory of earlier questions, and that its times are worth checking. It
also says that `isCutOff` is true when the answer stops before its end.

With no room in the allowance, the assistant reads the sentence of the [spending](spending.md)
design: "Listening to recordings has stopped until 5 November, because of its allowance for the day.
The Spending page says more."

### When something arrives in the middle

| Arrives                                 | What happens                                                                                                                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| a forget of the file, before it is sent | The attempt finds no file, sends nothing, and the charge goes back                                                                                                                   |
| a forget while the listener works       | The request runs to its end, and no answer is kept. The charge settles as usual                                                                                                      |
| a stop of the turn                      | The request that already left goes on, and its answer arrives late                                                                                                                   |
| a crash before the request left         | The next start sends it                                                                                                                                                              |
| a crash during the request              | The question ends as failed, says that the file may have been heard, and keeps its charge. An uploaded file may stay with the service for up to 48 hours                             |
| the key is removed during the request   | The question is cut off and keeps its charge, because the service may have heard it. An uploaded file may stay with the service for up to 48 hours, because the delete needs the key |
| the same action twice                   | One request and one charge, under the action's ID                                                                                                                                    |
| the key is removed while it waits       | It ends as failed, and the charge goes back                                                                                                                                          |

## How it's built

These are built: the upload with its type, length and limits, `isOn` on an upload rule, the marker,
the file's facts in a check, and a port that lets a read write a charge.

1. The feature, with a listener from the test utils that answers from a script.
2. The adapter `adapters/listener-gemini`.
3. The wiring: the upload rule's `isOn`, the capabilities and `paid`. It needs the
   [spending](spending.md) feature first.
4. The voice typing control, the Recordings page, and the option of the conversation's module. They
   need the web client's microphone first.

Bring these v1 tests across:

- `modules/connectors/src/listen/build-listen-tool.test.ts` and `parse-clock-time.test.ts`
- `adapters/audio-gemini/src/build-gemini-audio.heavy.test.ts`
- `apps/server/src/part/start-listen-part.heavy.test.ts`, for the upload and the tool that a missing
  key turns off
- `apps/web/src/components/voice-typing-control.test.tsx` and
  `apps/web/src/microphone/microphone-access-machine.test.ts`

Add two: a crash during the request keeps its charge and sends nothing again, and a forget while the
listener works leaves no answer in the store.

In `bun verify`, with a listener that answers from a script:

1. With no key, the composer offers no recording, and an upload of one is refused.
2. Paste a key, send the recording, and let the assistant ask about one part. Its answer uses what
   the listener said, and the listener got the file and the part.
3. Ask past the end of the file, and nothing reaches the listener.
4. Forget the recording. Its answer is gone from the activity, and the question stays.
