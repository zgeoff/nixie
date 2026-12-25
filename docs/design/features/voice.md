# Recordings

The user gives the assistant a sound file, such as a voice memo or a song, and the assistant asks
questions about it. Another model listens, so the assistant can use any model of its own. Talking
live is a [call](calls.md).

## Behaviours

| What v1 does                                                                                                                         | v2      | Reason                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------- | ------------------------------------------------------------------------------------------- |
| Takes one recording with a message, up to 50 MiB and 20 minutes                                                                      | Kept    | The files service has the limits and reads the length from the bytes                        |
| Shows the assistant a marker with the file's name and length                                                                         | Kept    |                                                                                             |
| Answers one question a time about a file or part of it, given as M:SS or H:MM:SS                                                     | Kept    |                                                                                             |
| Refuses a forgotten file, a part outside the file or a file over the limits, before any charge                                       | Kept    |                                                                                             |
| Treats the answer as outside content                                                                                                 | Kept    |                                                                                             |
| Names a file by its message and position                                                                                             | Changed | Every file has an ID of its own                                                             |
| Prices a request by the file's length plus a fixed part                                                                              | Kept    |                                                                                             |
| Counts the charge when the listener may have heard the file, gives it back when it can't have, and hides the cost from the assistant | Kept    |                                                                                             |
| Gives up after 4 minutes                                                                                                             | Kept    |                                                                                             |
| Turns off uploads of sound when no listener is set up                                                                                | Kept    |                                                                                             |
| Reads the key, the model and the prices from deployment files                                                                        | Changed | The key goes to the secrets service, and the rest are settings                              |
| Asks for the microphone once, so the phone keyboard's voice typing works, and shows how to unblock it                                | Kept    |                                                                                             |
| (new)                                                                                                                                | Open    | The conversation opens every file you uploaded. A task opens only what it made or was given |
| Asks the listener to store nothing, deletes a file it had to upload, and says that speech in the file is no instruction              | Kept    |                                                                                             |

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
const { host, origin } = options.listener; // 'listener.example', 'https://listener.example'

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
    const file = await kit.uses.files.readInfo(tx, input.fileID); // null, or { kind: 'damaged' }

    return findRangeRefusal(input, file) ?? (await findRoomRefusal(tx, options.paid, file));
  },
  impact: async (input, tx) => ({
    changesData: false,
    undoable: true,
    destinations: [{ kind: 'host', id: host }],
    contacts: [origin],
    widensAccess: false,
    price: await readPrice(tx, input.fileID),
  }),
  apply: chargeAndSend, // options.paid.charge, then tx.send, in one commit
  send: {
    intent: askIntent,
    retry: { kind: 'never' },
    whenUnknown: 'fail',
    waitMs: 275_000,
    timeLimitMs: 270_000, // leaves time to delete the upload after the 240 seconds below
    attempt: async (intent, context) => {
      const file = await kit.uses.files.readBytes(context, intent.fileID);

      return options.listener.ask(file, intent, context, { limitMs: 240_000 });
    },
    record: settleAnswer, // options.paid.settle. A charge that may have been earned stays
  },
});

// The distribution's upload rule for sound: { …, isOn: recordings.isListening }
export const isListening = kit.readPort(readHasListener);
```

The feature stores no words of its own. The action's record holds the question and the answer, and
forgetting the file erases both, because the file is among the result's sources.

- `apply` makes the charge through `paid`. The action stays a read, because `paid` names the events
  that it writes.
- After a crash the kernel doesn't ask the listener again, because a second request costs money. The
  action fails, says that the file may have been heard and keeps its charge. The assistant may ask
  again.
- The adapter ends the whole request after 240 seconds, its upload included, then deletes what it
  uploaded. The assistant hears that it took too long.
- A crash can leave an upload with the listener, until the listener's own time removes it.
- A file forgotten while the listener works leaves no answer behind.
- A pause holds a request that hasn't left, and the assistant hears at once that it waits.
- A repeat of the same request is one action, one charge and one send.
- The assistant's description says that another model listens, that it has no memory, and that its
  times are worth checking.

## Core designs it uses

- [Sends](../core/sends.md): one attempt, its time limit and `whenUnknown`.
- [Outside access](../core/outside-access.md): the listener's site. An upload address on another
  host is refused.
- [Files](../core/files.md): a file's facts in a check, who may open it, and the upload rule's
  `isOn`.
- [Pictures and files in a request](../core/agent-pictures.md): the marker with the recording's name
  and length.

The [spending](spending.md) feature holds the limits on paid tools, through a port that the
distribution wires.

## Open choices

- Does a paid read that gets no answer fail, or ask you? The sketch lets it fail, as v1 does.
