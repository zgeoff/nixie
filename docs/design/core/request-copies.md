# Request copies

- **Read with:** [model providers](model-providers.md), whose feature this is part of, and
  [files](files.md)

You can keep a copy of what nixie sent to a model, to see what it knew when it answered. A
distribution that leaves this part out keeps none.

## Behaviours

| What v1 does                                                    | v2      | v1 test to carry across, or the reason for a change                                                                     |
| --------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------- |
| Keeps a copy of each request, for 7 days and 2 GiB, when set up | kept    |                                                                                                                         |
| Starts with copies on, once set up                              | changed | They start off, because each copy holds your words. `it takes an always default with no set record` doesn't come across |
| Lets you turn them on for good, off, or on for a time           | kept    | `it sets on until the end of a for`, `it holds off across a restart until an on record`                                 |
| Cuts a time to 24 hours                                         | kept    |                                                                                                                         |
| Lets you keep them for 3, 7 or 30 days                          | changed | The distribution sets the days                                                                                          |
| Refuses to keep a copy that holds a secret                      | changed | The copy is scrubbed and kept                                                                                           |
| Removes a thread's copies when anything of it is forgotten      | changed | A copy goes with whatever it quotes                                                                                     |

## Contract

```ts
// The distribution, and only when it offers copies. The hook is the agent's onRequestSent.
// storage: a FileStorage in a folder of its own, outside the files folder that the backup job reads.
const copies = createRequestCopies({ storage, days: 7, bytes: 2 * GiB });

// Yours alone.
await act('models.keep-copies', { forHours: 24 }); // 1 to 24, 'always', or null to stop
await act('models.read-copies', { threadID }); // → [{ requestID, atMs, bytes }]
await act('models.read-copy', { requestID }); // → the body as a file, which the page downloads
```

## Constraints

- The setting outlasts a restart. A time runs on during a pause.
- A copy holds the body and no header, and is scrubbed. It holds the pictures as the model got them,
  and names each one's file among what it quotes.
- A copy is sealed as a stored file is, and never enters the files service.
- A copy names everything its body quotes, so a forget of any of it removes the copy.
- It checks those sources in the transaction that names it, and is deleted when one is gone.
- The oldest go first past the days or the bytes.
- A backup leaves the copies out, by hand and on a schedule. A storage that is in nixie's store is
  refused at the start. After a restore, a record whose copy is gone is removed.
- A copy that fails to save is logged, and the request still goes.
- The next start deletes a copy with no record.

## Done when

- A forget during the write of a copy leaves no file.
- A crash during the write leaves no file after the next start.
- A full disk loses the copy and not the request.
- Turned on for an hour, it stops after the hour, also across a restart and a pause.
- No copy holds a kept secret or a header.

## Build order

Build this last of the models feature, after the agent has `onRequestSent`. First test: a message
that is forgotten takes the copy that quotes it.

## Builder decides

- The layout on disk, and the names of internal functions, files and tests.
