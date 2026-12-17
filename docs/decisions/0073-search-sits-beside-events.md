# 0073: Search is shared, and each feature owns its derived attachments

- Date: 2026-12-17
- Updated: 2026-12-17
- Decided by: the user
- Status: decided

## Decision

The distribution builds one search service beside the event log and passes each feature its own
port. Search owns the keyword and vector indexes, ranking and the encoder. Each feature chooses
which event kinds to index and feeds search through its own in-memory projection. The log replays
the projection at startup and feeds it committed changes in order.

The log seals a derived attachment under the key of one source event, outside that event's original
attachment list. Use one only for data you can compute again from that event, such as a vector.
Store a note or memory in its own sealed payload. Keep text and anything derived from it sealed on
disk.

Each feature reads and replaces derived attachments on its own events through `tx.derived`
(`DerivedAttachments`). The log refuses writes to missing or erased events and erases the
attachments with their source. Treat them as a cache. A reader must accept a missing attachment, an
import never copies one, and replacing one adds no event, activity entry or migration.

Each feature runs the encode worker that search supplies. On its first pass the worker loads stored
vectors. It encodes missing ones outside a transaction and adds them to the index only after the
write commits. The distribution closes search after the host stops or fails to start.

Find the derived attachment calls in
[the event log](../architecture/event-log.md#derived-attachments).

## Why

- A feature owns its events and runs its own workers, so it indexes its events without giving any
  worker access to another feature's data.
- Keyword search works after replay even when the encoder is slow or unavailable.
- A rollback cannot undo an in-memory update, so only committed changes reach an index.

## Rejected alternatives

| Option                                            | Why not                                                             |
| ------------------------------------------------- | ------------------------------------------------------------------- |
| Keep derived attachments private to core packages | Search would have to reach across features to update their vectors. |
| Give the kernel a search hook                     | The kernel would have to know how search starts and stops.          |
| Add a second kind of plug-in for core packages    | Search can use the same projections and workers as any feature.     |
| Put search inside events                          | The log would have to handle ranking and an optional encoder.       |
| Build search separately in each feature           | Each author would have to write the same indexing and ranking code. |
| Store vectors as events                           | Erasing the source event by ID can leave its vectors behind.        |
| Append to the original attachment list            | The seal binds the event's original list.                           |
| Wait for the encoder at startup                   | A slow or missing model runtime would stop nixie from starting.     |
