# Request copies

nixie can keep a copy of what it sent to a model, so the user can see what the model knew when it
answered. Copies are off until the user turns them on, because each one holds the user's words. A
copy is a second place where forgotten words could live on, so a copy goes when anything that it
quotes is forgotten.

```mermaid
flowchart LR
  request[a thread's request] -->|before it leaves| staged[a note that a copy is coming]
  staged --> bytes[the scrubbed, sealed bytes in the copies folder]
  bytes -->|nothing quoted was forgotten| kept[a record with the key and the sources]
  bytes -->|something quoted was forgotten| dropped
  kept -->|a forget, too old or too many| dropped
  dropped -->|the upkeep worker| gone[no bytes and no record]
```

The sources of a copy are the records that its body quotes, such as messages, replies and tool
results, and what those records quote in turn. The record that opens a transcript quotes whatever
its system prompt does, such as the persona, because the code that renders a prompt must also say
what the prompt quotes. A connected server can't be forgotten, only disconnected, so its tools add
no source. A summary that the model wrote names no sources, because nixie itself keeps a summary
when a message before it is forgotten. A copy that holds only the summary stays too.

The model providers feature owns the copies, and the agent's `onRequestSent` hook, which
[asks and reads](./asks-and-reads.md#hooks) describes, hands it each request.

## Where the bytes live

A distribution offers copies only when it gives them a storage. The standard one does when
`NIXIE_REQUEST_COPIES_DIR` names a folder. It refuses to start when that folder is inside the files
folder or the backup folder, because a backup takes both whole. For the same reason, copies refuse a
storage that keeps its bytes in nixie's own store. No backup then holds a copy that a later forget
can't reach.

A copy holds the request's body and none of its headers, so it never holds the key that pays for the
request. Every secret nixie knows is cut out of the body before the bytes are sealed. Each copy has
a key of its own, which only its record holds. A forget erases the key and leaves the rest of the
record, so the bytes can't be opened from then on, even before they are removed. An export of the
log leaves the key out.

## Writing a copy

The bytes are written outside every transaction, so a slow disk never holds up other writes. That
leaves room for a crash or a forget partway, and a record guards against each:

- A note goes into the log before the bytes do. A crash between the two leaves a note with no copy,
  and the next start removes whatever bytes it finds under it.
- The transaction that records the copy checks each source again. A source that was forgotten while
  the bytes were written drops the copy, since the forget itself found no record to erase.

A copy that can't be saved, such as on a full disk, is lost and logged, and the request still goes
to the model.

## Removing copies

One worker removes the bytes of every copy that was dropped, and goes on through a pause, because a
forget does too. It wakes on each forget. It removes the oldest copies past the days or the bytes
that the distribution sets. What is left of a record goes only after its bytes do, so the worker
tries again when it can't remove them.

A restored store is the exception. Until the user lets it go on, the original nixie may still run
and use the same folder. The worker then ages out no copy, and removes only the records of copies
that aren't there. It still removes a copy that the user forgets something from.

## Reading a copy

The operation `models.read-copy` decides whether whoever asks may have a copy, and answers with its
size. The page then downloads the bytes from an address of their own, which asks the operation
again. The bytes never pass through the action, because the log keeps what an action answers and
would then hold the forgotten words a second time.
