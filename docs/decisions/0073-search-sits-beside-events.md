# 0073: Search sits beside events and uses derived attachments sealed under the source key

- Date: 2026-12-17
- Decided by: the user
- Status: decided

## Decision

Search is its own core-tier package beside events. Events owns replay, sealing, erasure, and feeding
committed changes in order to in-memory projections. Search owns the keyword and vector indexes,
ranking and the encoder. Features opt into keyword search, vector search or both by event kind.

nixie stores data derived from your text on disk only in a sealed payload or a sealed derived
attachment. A memory or a note the assistant writes is its own item in a sealed payload, never a
derived attachment. A derived attachment holds data nixie can compute again from one source event,
such as vectors, and the log seals it under that event's key, outside the event's own attachment
list. The log refuses a derived attachment whose source is missing or erased, and erases it with its
source.

Opening the log never waits on an encoder. During replay, search rebuilds the keyword index and
loads the stored vectors. Its worker opens the encoder afterwards and fills the gaps in the
background.

## Why

- The source event stays the authority and never changes, and background work saves data it can
  compute again without a second way to store it.
- A slow or missing model runtime never stops nixie from working, and keyword search still answers.
- An in-memory index sees only committed changes, because a rollback can't undo an in-memory update.

## Rejected alternatives

| Option                                      | Why not                                                                            |
| ------------------------------------------- | ---------------------------------------------------------------------------------- |
| search inside events                        | It ties the log's duties to indexing, ranking and an optional encoder.             |
| search in each feature                      | Each feature would copy the indexing, the ranking and the erasure of derived data. |
| vectors as their own events                 | An erase by event ID can leave them behind.                                        |
| attachments added to the event after commit | The seal binds the event's original attachment list.                               |
| waiting for the encoder at startup          | A slow or missing model runtime would stop nixie from starting.                    |
