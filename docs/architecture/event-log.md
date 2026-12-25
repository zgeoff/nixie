# The event log

Every change to nixie's state is an event in one log, which `@heynixie/events` owns. Append a
feature's events inside the transaction of the operation that makes the change, and write
projections that turn those events into the rows the feature reads. Live work, a projection rebuild
and the offline import all reach a feature's projections through the same log.

A feature reaches the log only through the kernel. It appends its own events with `tx.append` in an
operation, a port or a worker, and declares its projections with `kit.projection`.
[Features and operations](features.md) shows both.

## What an event holds

Each event has an envelope that anyone can read without the feature that wrote it:

| Field             | What it holds                                                                                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `eventID`         | A random UUID, or the ID an imported event had in its source                                                                                                           |
| `seq`             | The event's place in the log, which is an order and never an identity                                                                                                  |
| `atMs`, `actorID` | When the event happened and who caused it                                                                                                                              |
| `kind`            | `<owner>.<name>`, such as `reminders.set`                                                                                                                              |
| `subject`         | What the event is about, as `{ type, id }`, where `type` is `<kind owner>.<name>`, such as `reminders.reminder`                                                        |
| `references`      | Explicit links to other things, each `{ role, target: { type, id } }`, stored as rows                                                                                  |
| `clear`           | A JSON object stored unencrypted, `{}` by default, which survives erasure                                                                                              |
| `shortID`         | The short ID the model reads for the subject, or `null`                                                                                                                |
| `payload`         | Present, or erased with its erasure time and its reason. An event imported as already erased has a `null` reason, and a `null` time when its source never recorded one |

The payload and each attachment are encrypted with AES-256-GCM under a data key that belongs to that
event alone. The key ring wraps each data key under the root key, which the host holds outside the
database. Each ciphertext is bound to its event ID, kind and slot, which for an attachment is its ID
and position, so a ciphertext moved to another row fails to open. The payload is also bound to its
event's list of attachment IDs, so the payload fails to open when an attachment row is lost or
added. A read also fails, naming the event, when a row marked erased still holds its key, payload or
attachments.

Only the log writes kinds that start with `events.`, such as `events.erased`, and those kinds need
no projection. The log calls a projection's `forget` only for erased events of the kinds it lists.
When a projection holds copies of other subjects' content, such as the agent's transcript, list
`events.erased` among its kinds too, so it sees every erase, including one that reached none of its
own events. `events.erased` is the one log kind a feature reads.

Erasure removes only the data key, the payload and the attachments. The rest of the envelope stays
readable: `actorID`, `subject.id`, each reference target, `shortID` and `clear`. Put only what nixie
needs to say what it did in `clear`, such as a tool name or a decision. Never put personal content
in any of these fields, because erasure can't reach them. An importer must not carry a source ID
that holds personal content, such as an email address, into an envelope ID.

## Appending

Append inside the transaction that makes the change. A feature calls the kernel's `tx.append`, and
the kernel calls `log.append(tx, draft)` for it. The log gives the event the highest `seq` plus one.
The event, its key, its references, its attachments and every projection's rows commit together, or
not at all. `append` throws on a malformed draft, on an `events.` kind, on a subject type outside
the kind's owner, on a short ID another subject holds, and on a kind that no projection lists. An
append that fails while it writes undoes the write it is part of, even when the caller catches the
error. A draft that `append` refuses for its shape or its kind undoes nothing by itself, so let that
error propagate.

## Erasing

`log.erase(tx, target, { actorID, atMs, why })` deletes the data key, the sealed payload and the
attachments of each matching event. The target names one event or a subject. The envelope stays,
with its `clear` part, and its payload reads as erased, with the reason. The log then calls `forget`
on each projection that lists the event's kind, and appends one `events.erased` event that
references each erased event. Its `clear` part holds `count`, the number erased, and `target`:
`subject` when the erase named a subject, and `event` when it named one event.

The reason that words leave the log decides what else goes with them:

| Reason    | When                                                     | What goes with the words                                                                   |
| --------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `forget`  | The user asks nixie to forget an item                    | Each event that copies the item, each quote, and the results of the actions that opened it |
| `expiry`  | The result of an action is a year old                    | Each quote of the result, and the outcome of its send                                      |
| `dropped` | A feature calls `tx.dropWords` on its own item, for room | Nothing. The item still reads as present, and its short ID still resolves                  |

When a forget reaches words that an expiry or a drop already took, it changes their reason to
`forget`, so they read as forgotten. A second forget of the same item writes nothing.
`log.readLastForgetSeq(tx)` gives the place of the last forget in the log, which an expiry or a drop
never moves. A worker with `wakesOn.forgets` wakes on that forget.

The kernel finds what a forget reaches with `log.traceCopies`. The trace reads only the stored
references, so it passes through a link whose own words are gone or damaged. It follows `copies` one
step, so a copy of a copy stays, and follows `quotes` to their end. It goes on from a subject only
when it reached every event of that subject, because the words that a quote repeats can come from an
event that stays.

An action that wrote the item loses its whole record, because its input holds the item's own words.
An action that opened the item or a copy loses its result, its card and the outcome of its send, and
keeps its input. An action that only read such a result loses nothing. An answer that approved an
action goes the way of that action, because it holds a copy of the result. What a send was to say
always stays.

A broken feature never blocks a forget. When a table projection's `forget` throws, the log rebuilds
that projection, without each event it can't replay. A projection that is not installed is only
marked. While a projection lacks an event, `kernel.status` lists it with `needsRebuild`. The next
start that can replay every event rebuilds it whole. An in-memory projection whose `forget` throws
is emptied with its `clear`, and gets no event until the next start. A forget still fails when one
of the kernel's own projections throws, unless the event's `clear` part is lost.

`kernel.forget` refuses a subject that no event is about, copies or quotes and that no action worked
for. It refuses a subject of the kernel's or the log's own, unless it is an action. It also refuses
a subject whose feature declares it with `forget: 'never'`, such as a session, and names the feature
that ends it. A start that leaves that feature out has no such declaration, so the user can then
forget the subject. A feature declares a subject with `forget: 'widens'` when forgetting it lets
nixie do more, and the forget then counts as widening access. The rules feature declares each rule
so, because a rule may be a deny, which a forget takes out of force. The tasks feature declares its
limits so, because a forget leaves each task with no limit.

`erase` also erases a [damaged record](#what-the-root-key-protects), because it works from the
stored rows and never opens the payload. The key goes, so nothing can read the record again. When a
record's `clear` part does not parse, `erase` marks that part as lost and sets `mayLeaveQuotes` in
its result, because an event that quotes the record may be left. When the store fails, or the key
ring is missing or is not the log's own, the erase still fails and changes nothing.

The kernel calls `log.eraseQuotes` when it removes old results, to erase what quotes a subject.
`log.eraseQuotes` skips each damaged event and returns its ID, because only a forget may destroy a
damaged record. It does the same for an event whose erase throws, such as one whose `clear` part a
projection refuses. When the store fails, `log.eraseQuotes` throws.

An erase that names a subject alone also erases every event with a reference
`{ role: 'copies', target: <subject> }`. A feature names those subjects in `copies` when it calls
`tx.append`, as it must for every event with a payload, and the kernel writes the references. Name
the subject that the words came from, and not only another copy of it. `erase` follows `copies` one
level only, so a forget passes it every event that its trace found.

After the erasing transaction commits, call the store's `scrub`. Deleted pages are overwritten as
they are freed, and `scrub` clears the write-ahead log, so no erased key or ciphertext stays on
disk.

## Projections

A projection lists the kinds it reads, and the log calls its `apply` for each new event of those
kinds in the same transaction. Make a projection give the same rows for the same events: read only
the event and the projection's own tables, never the clock or randomness.

The log keeps events for good, so give each kind one parser, and call it from the projection and
from every other read of the kind. The parser takes every shape that a kept store may hold. No store
is kept until the user asks for the first saved one, so until then it takes only the shape that
nixie writes today. Build it on `parseStored`, whose error names the kind and the field that doesn't
fit, so a refused start can name both. Before you change what a kind stores, read
[the rules for changing a shape](../design/core/stored-shapes.md#changing-a-shape).

`forget` runs when an event is erased, when an erased record is imported, and during a rebuild for
each erased event, in `seq` order. Live and rebuilt rows must match. Write `forget` to leave the
rows that `apply` followed by `forget` would leave at the erased event's place in `seq` order, using
only the envelope. During a rebuild the erased event was never applied, and later events are not yet
applied. Live, the erased event may have replaced an earlier row, and later events may have written
since. So `forget` clears what the event wrote or replaced, and keeps what a later event wrote. A
projection that keeps one row per key can compare the `seq` it stored with the erased event's `seq`.

At start, `log.syncProjections(tx)` resets and replays each projection whose version is new or
changed, or that missed an event while it was not installed, each in its own savepoint. It records
the version and the kinds each projection lists in `events_projections`. A version is a whole
number. Raise it whenever the projection's kinds, its `apply` or its tables change, and never lower
it: a start refuses a store that holds a higher version than its own, because a newer release wrote
it. Before the start runs a migration, or rebuilds a projection whose recorded version differs, it
copies the store. The kernel registers each feature's projections with
`buildOwnedProjections(owner, projections)`, so each one writes only its owner's tables.

An in-memory projection keeps its state outside the store, and sees only committed events. At start,
call `log.replayInMemory(tx)` once. After that commits, the log feeds each in-memory projection
through commit hooks, so a transaction or savepoint that rolls back feeds it nothing. When an
in-memory projection throws, the log stops feeding it until the next start, and keeps feeding the
others. In a replay, the log skips a damaged event, and an erased event whose `forget` throws, and
goes on feeding the projection, because the replay never gave the projection that event's words.
Whether the log stopped a projection or skipped an event, the commit hook throws one error that
names the projection and the event, and the store hands that error to the host.

## What the root key protects

The root key protects every payload and attachment, which the log stores sealed. Keep user text only
there. A projection may store references and structural fields, such as IDs, `seq`, times, sender,
state and links, but never text a person wrote or text derived from it. That rule covers stored
search data, caches and extra encrypted copies in feature tables. An in-memory projection, such as
the keyword index, may hold text, because it never writes to the store.

To show text, read the event's payload when an authorised read asks for it. Filter first by indexed
structural fields, such as the subject, then page with `afterSeq` and `limit`, and open only the
payloads that page needs. Open several with one `log.readPayloads(tx, eventIDs)`. Each SQLite
statement is a round trip to the store's worker thread, so a batch takes a few statements in all,
and one `readPayload` per event takes a few for each event. Both calls give each event as `present`,
`erased`, `missing` or `damaged`. A feature reads through `tx.readPayload`, which throws on an ID
the log doesn't hold and never answers `missing`. A damaged record is one that no write could have
left, such as a payload that fails to open. Report it, and never treat it as erased. `readEnvelope`,
`readEnvelopes` and `read` throw on a damaged record.

The envelope stays unsealed and survives erasure, so keep user text out of it too, as
[What an event holds](#what-an-event-holds) says.

Most of the time to keep one action goes to its statements, because each is a round trip to the
worker thread. The rest goes to waking the worker loops and to the disk confirming the commit. To
make it faster, send fewer statements. Keep `synchronous = full`, because the record that a send
began must survive a power cut. Keep the worker thread, because a long query would otherwise stop
everything else.

## Derived attachments

Store bytes computed from one event's payload, such as search vectors, as derived attachments. A
feature reaches them through `tx.derived`, on its own events only, and the kernel throws for another
feature's event. Call `tx.derived.put({ eventID, name, producer, bytes })` in a write and
`tx.derived.read(eventID, name)` in any transaction. The log seals the bytes under the source
event's key, replaces any under the same name, and erases them with the event. `put` stores nothing
and returns `source-missing` or `source-erased` when the source is gone.

Treat derived attachments as a cache. nixie may drop them at any time, and an import never copies
them. When `read` returns `missing` or `unreadable`, compute the bytes again from the payload. Read
[0073](../decisions/0073-search-sits-beside-events.md) for why each feature owns its own.

## Key ring

Bind the key ring when the store is created, with `log.bindKeyRing(tx)`. `bindKeyRing` throws when
the log holds sealed keys but no key check, because the file is then damaged. At each start, call
`log.checkKeyRing(tx)`, and refuse to start unless it returns `matched`. `append`, `erase`,
`importEvents`, `syncProjections`, `readPayload`, `readPayloads` and `readAttachment` refuse unless
the check matches, because content sealed under another root key could never be opened with the
bound one. `openLocalKeyRing(rootKey)` takes the 32-byte root key.

A copy of the store keeps the key tables, which `KEY_TABLES` lists, in a second file, and a restore
joins the copy's data with the newest keys. On the first start after a restore, call
`log.eraseKeyless(tx, by)` before `syncProjections`. It marks each event whose key is gone as
forgotten, takes it out of the projections, and drops each key no event uses, so content forgotten
after the copy stays forgotten. With no live store to take newer keys from, the restore uses the
copy's own keys, and that content comes back.

To store a digest of user text, such as a key for deduplication, a feature calls
`tx.fingerprint(value)`. It returns HMAC-SHA-256 as hex, under a key derived from the root key for
that feature, so nobody without the root key can test a guess against the stored digest. Code that
holds the key ring calls `keyRing.fingerprint(purpose, value)`, which returns the 32 bytes, and
gives each purpose its own name. Encode a string without loss before that call, such as with
UTF-16LE.

## Exporting the log

`nixie export --to <file>` writes the whole log to one new SQLite file, with each payload decrypted,
so the user can read their log with any SQLite tool. The command asks the running nixie, which acts
on it as `log.export`, an operation of [`modules/log-export`](../../modules/log-export/). Only the
`host` actor holds the operation, so no model and no signed-in device can call it. The user's rules
judge it like any other action. The base rule `allow-log-export` lets it run without asking, and the
user can write a rule that denies it or asks first.

The export reads up to the newest event when it starts, in pages, each in a transaction of its own,
so other work goes on between pages. An event erased before the export reaches its page has `erased`
as its `payload_status`. An erase that comes later leaves the file as it is. The file has one table,
`events`, with a row for each event:

| Column                                            | What it holds                                                                                       |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `seq`, `event_id`, `kind`, `actor_id`, `short_id` | The envelope fields of the same names                                                               |
| `at`, `erased_at`                                 | Times in ISO 8601, in UTC                                                                           |
| `origin`                                          | `native`, or `imported` for imported history                                                        |
| `subject_type`, `subject_id`                      | The event's subject                                                                                 |
| `references`, `clear`                             | The references and the clear part, as JSON                                                          |
| `attachments`                                     | The ID and the size of each attachment, as JSON, without its bytes                                  |
| `payload`                                         | The payload as JSON, or null when `payload_status` is not `present`                                 |
| `payload_status`                                  | `present`, `erased`, `withheld` or `damaged`                                                        |
| `erased_by`                                       | `forget`, `expiry` or `dropped`; null when nothing was erased, or it was imported as already erased |

A damaged event is one row, and the export goes on past it. When the envelope itself is damaged, the
row holds only the fields nixie could still read.

Secret values are event payloads too, so the export leaves them out:

- The secrets package and the vault say which events can hold a secret, and their rows read
  `withheld`. The secrets package also says so for each event kind of its own that it doesn't know
  to be harmless, so a new kind of secret is withheld until someone lists it.
- The row of a saved file, or of a kept copy of a model request, leaves out the key that opens it.
- Each other text loses the secret values that nixie holds now, wherever the text quotes them. A
  value shorter than 8 characters, or one the user has since removed, can stay.

The writer builds the file under a `.partial` name that only its owner can read, then links it to
its final name. The link never replaces a file. An export that fails, or that ends because nixie
stops, tries to remove what it wrote. A killed nixie process can leave the `.partial` file behind.
For the steps, and for what the file keeps after a forget, read
[Export the log](../runbooks/export-the-log.md).

## Importing history

To keep history from an earlier system, write a one-time offline importer on
`@heynixie/events/import`. Map each source record to an `ImportRecord`, and call
`importEvents(tx, log, records)` on a freshly staged store. The log has no code for any source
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

A record imported as erased stays erased. When the user forgets a note, a reminder or a message, the
kernel also erases each imported record that the forgotten events were copied from. An importer
gives an imported copy a `copied-from` reference to `{ type: 'event', id }` of each record it
copies. A forget of an imported copy follows its `copied-from` references back to the records it
came from, and leaves the other copies of those records. A forget of the original record erases
every imported copy of it. The types each call takes and returns are in
[`types.ts`](../../modules/events/src/types.ts), and the import types are in
[`import-events.ts`](../../modules/events/src/import/import-events.ts).
