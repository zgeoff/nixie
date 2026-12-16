# The event log

Every change to nixie's state is an event in one log, which `@heynixie/events` owns. Append a
feature's events inside the transaction of the operation that makes the change, and write
projections that turn those events into the rows the feature reads. Live work, a projection rebuild
and the offline import all write through the same log, so no feature carries code for any one of
them.

## What an event holds

Each event has an envelope that anyone can read without the feature that wrote it:

| Field             | What it holds                                                                                                     |
| ----------------- | ----------------------------------------------------------------------------------------------------------------- |
| `eventID`         | A random UUID, or the ID an imported event had in its source                                                      |
| `seq`             | The event's place in the log, which is an order and never an identity                                             |
| `atMs`, `actorID` | When the event happened and who caused it                                                                         |
| `kind`            | `<owner>.<name>`, such as `reminders.set`                                                                         |
| `subject`         | What the event is about, as `{ type, id }`                                                                        |
| `references`      | Explicit links to other things, each `{ role, target: { type, id } }`, stored as rows                             |
| `open`            | An optional JSON object stored unencrypted, which survives erasure                                                |
| `payload`         | Present, or erased with the time of erasure, which is `null` for an imported event whose source never recorded it |

The payload and each attachment are encrypted with AES-256-GCM under a data key that belongs to that
event alone. The key ring wraps each data key under the root key, which the host holds outside the
database. Each ciphertext is bound to its event ID, kind and slot, which for an attachment is its ID
and position, so a ciphertext moved to another row fails to open.

Only the log writes kinds that start with `events.`, such as `events.erased`, and those kinds need
no projection.

Put only what nixie needs to say what it did in `open`, such as a tool name or a decision. Never put
personal content there, because erasure can't reach it.

## Appending

Call `log.append(sql, draft)` inside the transaction that makes the change. The log gives the event
the highest `seq` plus one. The event, its key, its references, its attachments and every
projection's rows commit together, or not at all. `append` throws on a malformed draft, on an
`events.` kind, and on a kind that no projection lists, and the throw rolls back the caller's
transaction.

## Erasing

`log.erase(sql, { eventID } | { subject }, { actorID, atMs })` deletes the data key, the sealed
payload and the attachments of each matching event. The envelope stays, with its `open` part, and
its payload reads as erased. The log then calls `forget` on each projection that lists the event's
kind, and appends one `events.erased` event that references each erased event.

Erasing a subject also erases every event with a reference `{ role: 'copies', target: <subject> }`.
When an event copies content from another subject, give it that reference, so erasing the source
also erases the copy. Erasure follows `copies` one level only.

After the erasing transaction commits, call the store's `scrub`. Deleted pages are overwritten as
they are freed, and `scrub` clears the write-ahead log, so no erased key or ciphertext stays on
disk.

## Projections

A projection lists the kinds it reads, and the log calls its `apply` for each new event of those
kinds in the same transaction. Make a projection give the same rows for the same events: read only
the event and the projection's own tables, never the clock or randomness.

`forget` runs when an event is erased, when an erased record is imported, and during a rebuild for
each erased event, in `seq` order. Write it to change only the rows that event wrote, found by its
event ID, using only the envelope. A rebuild then gives the same rows that live work left, because
`forget` may run more than once, and during a rebuild it runs before later events are applied. A
projection that keeps one row per subject and deletes it in `forget` breaks this: erasing an older
event would delete what a newer event wrote.

At start, `log.syncProjections(sql)` resets and replays each projection whose version is new or
changed, each in its own savepoint, and records the version in `events_projections`. For every other
projection, it calls `forget` for each erasure recorded since the projection's last sync, because an
erasure made while the projection was not installed never reached it. Change a projection's
`version` whenever its `apply` or its tables change.

## Key ring

Bind the key ring when the store is created, with `log.bindKeyRing(sql)`. At each start, call
`log.checkKeyRing(sql)`, and refuse to start unless it returns `matched`. `append`, `erase` and
`importEvents` also refuse to write unless the check matches, because content sealed under another
root key could never be opened with the bound one. `openLocalKeyRing(rootKey)` takes the 32-byte
root key.

## Importing history

To keep history from an earlier system, write a one-time offline importer on
`@heynixie/events/import`. Map each source record to an `ImportRecord`, and call
`importEvents(sql, log, records)` on a freshly staged store. The log has no code for any source
system, so deleting the importer leaves nothing behind except the events, which read as
`origin: 'imported'`.

- Give each record the ID and time it had in its source, and optionally its `seq`. A `seq` may skip
  numbers. A record with no `seq` takes the highest `seq` plus one, as a live append does.
- Pass readable content as `present`, decrypted, and the log seals it again under its own keys. A
  record may keep its source key ID.
- Pass a record the source had already erased as `erased`, with its erasure time, or `null` when the
  time is unknown. It reads exactly like an event erased in nixie.
- Each present record reaches the projections that list its kind, the same as a live append. A
  record whose kind no installed projection lists is stored and reads normally.
- The log first looks each record up by its event ID. A record already in the log with the same
  content is skipped, so a rerun changes nothing, and one with different content is refused as
  `conflict`. A new record's `seq` must be above every `seq` already in the log, or the batch is
  refused as `out-of-order`.
- A refusal keeps none of the batch. The refusal codes are `native-events`, `invalid`, `conflict`,
  `out-of-order` and `reserved-kind`.
- `importEvents` refuses once the log holds any event that a running host wrote.

The types each call takes and returns are in [`types.ts`](../../packages/events/src/types.ts), and
the import types are in [`import-events.ts`](../../packages/events/src/import/import-events.ts). The
tests that run the log on a real SQLite store are in
[`testbeds/events`](../../testbeds/events/src/).
