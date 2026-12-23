# Recordings

The user gives the assistant a sound file, such as a voice memo or a song, and the assistant asks
questions about it. Another model listens, so the assistant can use any model of its own. Talking
live is a [call](calls.md).

## Behaviours

| What v1 does                                                                                                                         | v2      | Reason                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------- | -------------------------------------------------------------------- |
| Takes one recording with a message, up to 50 MiB and 20 minutes                                                                      | Kept    | The files service has the limits and reads the length from the bytes |
| Shows the assistant a marker with the file's name and length                                                                         | Kept    |                                                                      |
| Answers one question a time about a file or part of it, given as M:SS or H:MM:SS                                                     | Kept    |                                                                      |
| Refuses a forgotten file, a part outside the file or a file over the limits, before any charge                                       | Kept    |                                                                      |
| Treats the answer as outside content                                                                                                 | Kept    |                                                                      |
| Names a file by its message and position                                                                                             | Changed | Every file has an ID of its own                                      |
| Prices a request by the file's length plus a fixed part                                                                              | Kept    |                                                                      |
| Counts the charge when the listener may have heard the file, gives it back when it can't have, and hides the cost from the assistant | Kept    |                                                                      |
| Gives up after 4 minutes                                                                                                             | Kept    |                                                                      |
| Turns off uploads of sound when no listener is set up                                                                                | Kept    |                                                                      |
| Reads the key, the model and the prices from deployment files                                                                        | Changed | The key goes to the secrets service, and the rest are settings       |
| Asks for the microphone once, so the phone keyboard's voice typing works, and shows how to unblock it                                | Kept    |                                                                      |
| Listens to a file on any thread                                                                                                      | Kept    |                                                                      |
| Asks the listener to store nothing, deletes a file it had to upload, and says that speech in the file is no instruction              | Kept    |                                                                      |

## The feature in code

```ts
await act('recordings.ask', {
  fileID,
  question: 'What does the vocal do in the chorus?',
  from: '01:10',
  to: '02:05',
});
// → { answer, durationMs, mediaType }
// or { refusal: { kind: 'outside-file', durationMs } }
```

```ts
const listener = { kind: 'site', id: options.listener.site };

const ask = kit.operation({
  input: z.strictObject({
    fileID: field.file({ types: ['audio/*'], maxBytes: 50 * 1024 * 1024 }),
    question: z.string().min(1).max(2000),
    from: clockTime.optional(),
    to: clockTime.optional(),
  }),
  output: z.strictObject({
    answer: field.outsideText(),
    durationMs: z.int(),
    mediaType: z.string(),
  }),
  refusal: recordingRefusal,
  check: async (input, tx) => {
    const file = await kit.uses.files.readInfo(tx, input.fileID); // NEW inside a check

    return findRangeRefusal(input, file);
  },
  impact: async (input, tx) => ({
    changesData: false,
    undoable: true,
    destinations: [listener],
    widensAccess: false,
    price: await readPrice(tx, input.fileID),
  }),
  apply: (tx, input) => tx.send(input),
  send: {
    intent: askIntent,
    retry: { kind: 'never' },
    waitMs: 240_000,
    onUnknown: 'fail', // NEW a read with no answer fails, and never asks the user
    attempt: async (intent, context) => {
      const file = await kit.uses.files.readBytes(context, intent.fileID);

      return options.listener.ask(file, intent, context.network); // NEW
    },
    record: writeAnswer,
  },
});
```

The feature stores no words of its own. The action's record holds the question and the answer, and
forgetting the file erases both, because the file is among the result's sources.

- After a crash the kernel doesn't ask the listener again, because a second request costs money. The
  action fails, and the assistant may ask again.
- The request to the listener ends after 240 seconds, and the assistant hears that it took too long.
- A file forgotten while the listener works leaves no answer behind.
- The assistant's description says that another model listens, that it has no memory, and that its
  times are worth checking.

## What it needs from the core

- **Kernel, sends:** a read whose missing answer ends as failed. Retrying it isn't safe either,
  because it costs money, so `repeatable` doesn't fit.
- **Kernel, sends:** a fetch on the attempt that reaches only the named site.
- **Files:** a file's facts inside a check and an impact, which run in a transaction.
- **Assistant tools:** a recording's length in the line that names a file.
- **Files:** upload rules that a feature turns on and off while nixie runs.
- **Files:** the conversation opens a recording that the user gave to a task.
- **Limits on paid tools:** a daily and a monthly limit, charged by `price`. A request that may have
  been heard keeps its charge.

## Open choices

- Does a paid read that gets no answer fail, or ask the user? The sketch lets it fail, as v1 does.
