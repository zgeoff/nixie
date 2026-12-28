# 0073: Search is shared, and each feature owns its derived attachments

- Date: 2026-12-17
- Updated: 2026-12-21
- Decided by: the user
- Status: decided

## Decision

Search (`modules/search`) is a service that the distribution lists among the host's services, and a
feature uses it by declaring `search.use()` in its `uses`. Search owns the keyword and vector
indexes, ranking and the encoder, which runs on `adapters/encoder-onnx`. Each use chooses which of
its feature's event kinds to index, and a feature that indexes the same events twice names its
second use. Search feeds each use's index through an in-memory projection of the feature's events.
The log replays the projection at startup and feeds it committed changes in order.

The log seals a derived attachment under the key of one source event, outside that event's original
attachment list. Use one only for data you can compute again from that event, such as a vector.
Store a note or memory in its own sealed payload. Keep text and anything derived from it sealed on
disk.

Each feature reads and replaces derived attachments on its own events through `tx.derived`
(`DerivedAttachments`). The log refuses writes to missing or erased events and erases the
attachments with their source. Treat them as a cache. A reader must accept a missing attachment. The
one-time import into v2 skipped attachments. Replacing one adds no event, activity entry or
migration.

Search runs an encode worker for each use, in the transactions of the feature whose events it
encodes. On its first pass the worker loads stored vectors. It encodes missing ones outside a
transaction and adds them to the index only after the write commits. The host's stop closes search
within the stop timeout, and the distribution closes it after staging or a refused start.

Find the derived attachment calls in
[the event log](../architecture/platform/event-log.md#derived-attachments).

## Why

- An encode worker works only in the transactions of the feature that owns the events, so no worker
  reaches another feature's data, and a forget of the events takes their vectors.
- Keyword search works after replay even when the encoder is slow or unavailable.
- A rollback cannot undo an in-memory update, so only committed changes reach an index.

## Rejected alternatives

| Option                                            | Why not                                                             |
| ------------------------------------------------- | ------------------------------------------------------------------- |
| Keep derived attachments private to core packages | Search would have to reach across features to update their vectors. |
| Give the kernel a search hook                     | The kernel would have to know how search starts and stops.          |
| Put search inside events                          | The log would have to handle ranking and an optional encoder.       |
| Build search separately in each feature           | Each author would have to write the same indexing and ranking code. |
| Store vectors as events                           | Erasing the source event by ID can leave its vectors behind.        |
| Append to the original attachment list            | The seal binds the event's original list.                           |
| Wait for the encoder at startup                   | A slow or missing model runtime would stop nixie from starting.     |
