# The event log

Every change to nixie's state is an event in one log, which `@heynixie/events` owns. Append a
feature's events inside the transaction of the operation that makes the change, and write
projections that turn those events into the rows the feature reads. Live work, a projection rebuild
and the offline import all write through the same log, so no feature carries code for any one of
them.

## What an event holds

Each event has an envelope that anyone can read without the feature that wrote it:

| Field             | What it holds                                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------------------------------ |
| `eventID`         | A random UUID, or the ID an imported event had in its source                                                       |
| `seq`             | The event's place in the log, which is an order and never an identity                                              |
| `atMs`, `actorID` | When the event happened and who caused it                                                                          |
| `kind`            | `<owner>.<name>`, such as `reminders.set`                                                                          |
| `subject`         | What the event is about, as `{ type, id }`                                                                         |
| `references`      | Explicit links to other things, each `{ role, target: { type, id } }`, stored as rows                              |
| `open`            | An optional JSON object stored unencrypted, which survives erasure                                                 |
| `payload`         | Present, or erased with its erasure time, which is `null` when an imported event's source never recorded that time |

The payload and each attachment are encrypted with AES-256-GCM under a data key that belongs to that
event alone. The key ring wraps each data key under the root key, which the host holds outside the
database. Each ciphertext is bound to its event ID, kind and slot, which for an attachment is its ID
and position, so a ciphertext moved to another row fails to open. The payload is also bound to its
event's list of attachment IDs, so the payload fails to open when an attachment row is lost or
added. A read also fails, naming the event, when a row marked erased still holds its key, payload or
attachments.

Only the log writes kinds that start with `events.`, such as `events.erased`, and those kinds need
no projection. The log calls a projection's `forget` only for erased events of the kinds it lists.
When a projection holds copies of other subjects' content, such as the model loop's transcript, list
`events.erased` among its kinds too, so it sees every erase, including one that reached none of its
own events. `events.erased` is the one log kind a feature reads.

Erasure removes only the data key, the payload and the attachments. The rest of the envelope stays
readable: `actorID`, `subject.id`, each reference target, and `open`. Put only what nixie needs to
say what it did in `open`, such as a tool name or a decision. Never put personal content in any of
these fields, because erasure can't reach them. An importer must not carry a source ID that holds
personal content, such as an email address, into an envelope ID.

## Appending

Call `log.append(sql, draft)` inside the transaction that makes the change. The log gives the event
the highest `seq` plus one. The event, its key, its references, its attachments and every
projection's rows commit together, or not at all. `append` throws on a malformed draft, on an
`events.` kind, and on a kind that no projection lists. `append` runs in its own savepoint, so a
throw undoes that append alone. The rest of the caller's transaction rolls back only when the caller
lets the error propagate.

## Erasing

`log.erase(sql, { eventID } | { subject }, { actorID, atMs })` deletes the data key, the sealed
payload and the attachments of each matching event. The envelope stays, with its `open` part, and
its payload reads as erased. The log then calls `forget` on each projection that lists the event's
kind, and appends one `events.erased` event that references each erased event. Its `open` part holds
`count`, the number erased, and `target`: `subject` when the erase named a subject, and `event` when
it named one event.

`erase` refuses, and changes nothing, when a projection that the log once rebuilt is not installed
now and read the kind of an event the erase would reach. That projection's rows may still hold a
copy that only its own `forget` can clear. Install it, sync, and erase again.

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
each erased event, in `seq` order. Live and rebuilt rows must match. Write `forget` to leave the
rows that `apply` followed by `forget` would leave at the erased event's place in `seq` order, using
only the envelope. During a rebuild the erased event was never applied, and later events are not yet
applied. Live, the erased event may have replaced an earlier row, and later events may have written
since. So `forget` clears what the event wrote or replaced, and keeps what a later event wrote. A
projection that keeps one row per key can compare the `seq` it stored with the erased event's `seq`.

At start, `log.syncProjections(sql)` resets and replays each projection whose version is new or
changed, or that missed an event while it was not installed, each in its own savepoint. It records
the version and the kinds each projection lists in `events_projections`. Change a projection's
`version` whenever its kinds, its `apply` or its tables change.

## What the root key protects

The root key protects every payload and attachment, which the log stores sealed. Keep user text only
there. A projection may store references and structural fields, such as IDs, `seq`, times, sender,
state and links, but never text a person wrote or text derived from it. That rule covers search
indexes, caches and extra encrypted copies in feature tables.

To show text, read the event's payload when an authorised read asks for it. Filter first by indexed
structural fields, such as the subject, then page with `afterSeq` and `limit`, and open only the
payloads that page needs. `log.readPayload(sql, eventID)` returns `present`, `erased` or `missing`.
It throws a damaged-record error for a record that no write could have left, such as a payload that
fails to open. Call `isDamagedRecord(error)` to tell that error from a store failure, and report it.
Never treat it as erased.

The envelope stays unsealed and survives erasure, so keep user text out of it too, as
[What an event holds](#what-an-event-holds) says.

## Key ring

Bind the key ring when the store is created, with `log.bindKeyRing(sql)`. `bindKeyRing` throws when
the log holds sealed keys but no key check, because the file is then damaged. At each start, call
`log.checkKeyRing(sql)`, and refuse to start unless it returns `matched`. `append`, `erase`,
`importEvents` and `syncProjections` also refuse to write unless the check matches, because content
sealed under another root key could never be opened with the bound one. `openLocalKeyRing(rootKey)`
takes the 32-byte root key.

To store a digest of user text, such as a key for deduplication, call
`keyRing.fingerprint(purpose, value)`. It returns 32 bytes of HMAC-SHA-256 under a key derived from
the root key for that purpose, so nobody without the root key can test a guess against the stored
digest. Give each feature its own purpose. Encode a string without loss before the call, such as
with UTF-16LE.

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

Imported history is read-only. A record imported as erased stays erased. When the user forgets a
note, a reminder or a message, its feature erases the imported records its own events copy, by their
event IDs. An importer gives an imported copy a `copied-from` reference to `{ type: 'event', id }`
of each record it copies, and a forget follows only those references on imported events, so no
native event can make a forget reach another feature's records.

The conversation importer turns each v1 conversation turn into an imported message whose ID is the
event ID of its history record, so another importer can name it. When the user forgets one,
conversation erases the turn, the records of the report it delivered, and every transcript and
summary of its v1 thread, which v1 also dropped on any forget in a thread. The importer stores a
reply that v1 voided as a thread record, so any forget on the thread erases it too. To have an
imported copy erased with a turn, give it a `copies` reference to
`{ type: 'conversation.message', id }`, or to `{ type: 'conversation.context', id: <v1 thread> }`
for a copy of the whole thread's session. Other records on the thread, such as tool calls, stay in
history until a feature imports them the same way.

The types each call takes and returns are in [`types.ts`](../../packages/events/src/types.ts), and
the import types are in [`import-events.ts`](../../packages/events/src/import/import-events.ts). The
tests that run the log on a real SQLite store are in
[`testbeds/events`](../../testbeds/events/src/).
