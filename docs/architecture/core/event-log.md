# The event log

Everything nixie does becomes a record in one append-only table, and nothing changes a record once
it is written. The tables the rest of nixie reads, such as the tasks table or the actions table, are
projections: each one folds the log a record at a time, inside the transaction that appends the
record. The log is therefore the source of truth, and dropping every projection and folding the log
again from the first record gives the same rows. One operation removes records: the
[reset](#the-reset), which empties the whole log at once. A
[reset of the conversation](#resetting-the-conversation) removes none: it shreds the conversation's
records. `modules/log` owns the log, under [0001](../../decisions/0001-durable-layer.md).
[Erasable fields](./erasable-fields.md) covers how a record's free text is encrypted and forgotten,
and [the database](./database.md) covers the writer every append goes through.

## What a record holds

A record has three parts. The envelope holds what a replay or an audit reads without any free text:
the sequence, the time, the kind, the thread, the step key, the parent record, the source of
content, the decision, the prompt cause, the definitions in force and the approval. The payload
holds the kind's structured data, such as IDs, counts, hashes and states. The erasable fields hold
the kind's free text, encrypted under a key of the record's own.

- **Sequence.** SQLite allows one writer, so the sequence grows in commit order, and a reader that
  asks for the records after a sequence misses none. A record keeps its sequence through every
  migration and restore, because summaries, memory quotes and moments refer to records by it.
- **Kind.** The log types a kind as a key of its kind registry, which holds the log's own reset
  record. Each module merges its kinds into the registry from a file its package entry exports, so a
  misspelled kind, or one no module registered, fails type-checking wherever code writes, reads or
  matches it. A kind that several modules name registers in the lowest of them, because a package
  sees only the kinds of the packages it imports. The memory recall record is one case: the memory
  module writes it and the session replay reads it, and memory depends on sessions, so the sessions
  module registers it.
- **Payload.** The module that registers a kind owns its payload codec, a zod schema that every
  writer encodes through and every reader decodes with, so a changed field fails type-checking in
  each reader rather than a check at run time. A reader of old records decodes each field as
  optional, because a record from before a field existed lacks it, and a payload with a field in
  another shape gives none of its fields.
- **Thread.** A record belongs to the conversation, a task, or no thread at all. A task's inbox is
  the records of certain kinds on its thread ([tasks](./tasks.md#the-inbox)).
- **Step key.** The step key is unique across the log, so a task step commits once even when two
  runners race to commit it.
- **Definitions.** Every record carries the snapshot hash of the definitions in force, and the log
  refuses a batch with a record that lacks one before it writes any key or row. A replay of a
  decision needs the definitions it was made under ([the definitions](./definitions.md)).
- **Corrections.** Triggers refuse every update and delete on the table, and only the reset drops
  them, inside its own transaction. A correction is a new record whose parent is the record it
  corrects.

## Appending

```mermaid
flowchart LR
  I["records to append"] --> K["key store<br>a key per record with free text"]
  K --> W["records table<br>next sequence"]
  W --> F["each projection folds the record"]
  F --> C["changed rows<br>beside the record's sequence"]
```

A batch of records commits in one write transaction, behind the writer epoch check. A module can
also append inside a write transaction it already holds, so its own rows and the records that
describe them commit together, as the [definitions seed](./definitions.md#seeding) does. Each
record's free text is encrypted under a fresh key, and the key commits to the key store before the
record commits, so a failed write leaves an unused key and never a record without its key.

## Projections

A projection is a table with a fold: a function that applies one record to the table and returns the
keys of the rows it changed. A fold reads the envelope and the payload, and never the erasable
fields, so a fold after a record's text is forgotten gives the same rows as the fold before it.
Every projection folds each record inside that record's transaction, in a fixed order, because a
later projection may read what an earlier one wrote, and a failed fold rolls back the whole batch.

For each record, the log keeps every row the record changed as it stood after that record, beside
the record's sequence, with a null for a row the record removed. A reader that catches up later
therefore gets the rows as of each record, never the current rows under an older sequence. The log
owns one projection of its own, one row per thread. Each module defines its own projections, and the
server adds them to the log's list when it builds the log.

A rebuild empties every projection and the changed rows, then folds the log from the first record,
all in one write transaction, so no reader sees a half-built table. A fold reads only the record and
the projections that fold before it, never the clock, which is why a rebuild gives the live rows.

## Reading by sequence

A read returns the records after a sequence, oldest first, each with its decrypted erasable fields
and the projection rows it changed. A reader that applies a record and its rows together, then moves
its cursor, stays consistent at every step. A record whose key is gone reads as shredded, or as
expired when an [expiry](#expiry) removed it, and one whose key or ciphertext fails to decrypt reads
as unreadable, each with the envelope intact, so none stops a reader at its sequence.

A subscription yields the same entries, then waits for the next commit. The writer holds a commit
bus, an event target in its own process that fires after each write transaction commits, so a reader
in that process wakes on the commit itself and never polls. The abort signal ends the subscription
and detaches it from the bus at once.

Each commit tells the bus what it wrote: the tables its statements name, and the kinds and threads
of its records. A subscriber passes a filter and wakes only for a commit that can give it work. A
subscription by thread wakes only for a record in its thread, and the claim pools wake only for a
commit that writes a table their claim reads, so a tool call's records wake neither. A statement
whose target the log cannot name, such as raw SQL that creates a table, marks the commit's tables as
unknown, and every filter passes it.

The bus carries one more event, `changed`, that holds the topics a commit marked, which only the
[live streams](../channels/live-updates.md#topics) hear.

A reader in another process never sees that bus, so it subscribes through the database's write-ahead
log (WAL) instead. SQLite writes a commit's frames before it publishes the commit, so that reader
rechecks a few times on a short backoff after each change to the WAL file, and a poll on the clock
covers a change the watcher misses and a filesystem that cannot watch.

The subscription marks every earlier wake as seen before each read, never after, so a commit that
lands while a read runs wakes the next read at once.

## Exporting the log

`nixie export <path>` writes every record of the log into a new SQLite file with the free text of
each record decrypted, so any SQLite tool opens it. The server writes the file, because it holds the
writer lock, and `runLogExport` in `modules/log` reads the records page by page up to the newest
sequence at the start, so a record that lands during the export stays out. `libs/db` writes the
file.

The file holds one table, `records`, with a row per record:

| Column                                                                              | Holds                                                                       |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `sequence`, `recorded_at`, `kind`, `thread`, `parent`, `step_key`, `content_source` | the envelope, with the time as an ISO 8601 string                           |
| `short_id`                                                                          | the `shortID` of the record's payload, null when it has none                |
| `decision`, `approval`                                                              | the envelope's decision and approval as JSON, null when the record has none |
| `payload`                                                                           | the structured payload as JSON                                              |
| `text`                                                                              | the decrypted erasable fields as JSON, null for a gap or a record with none |
| `text_status`                                                                       | `readable`, `none`, `shredded`, `expired` or `unreadable`                   |

A record whose key is gone, or whose text fails to decrypt, keeps its envelope and payload and gets
a null `text` with the reason in `text_status`. The reason is `shredded` when a forget that began
named the key, its family or its thread, and `expired` for a key that left by [expiry](#expiry) or
without any erasure. The export counts these gaps and finishes. The file holds no attachment: an
image or another binary stays in the database.

The export is a plain copy of every conversation, so it carries the declared effect `export`, under
the tool name `log.export`, and passes the [decision point](../policy/decision-point.md) like any
other action. A deny rule that matches stops it before any file exists. The decision point has no
user to ask, so an ask outcome or no rule at all lets it run: the command is the user's own request.
The server first creates the file at the final path with the permissions 0600, and refuses a path
that exists or is a link, so an export never overwrites a file. It builds the export in a directory
that only its owner enters, under the system temporary directory, and copies it into the file
through that descriptor, so no other account reaches the data by path. A failure at any step,
including the sync of the directory, removes the file at the path. The control socket has no idle
timeout, because the request answers only when the export finishes.

## The reset

A reset removes every record, every projection row and every record key, and keeps the identities of
the device sessions that are still live. The host command sends a control request, because the
server holds the writer lock and no other process can take it, and the server runs the reset in 7
stages:

1. The server ends its start sequence, answers every new API call and host command with 503, and
   waits for the calls in flight to answer, so no call commits a write that the reset then deletes.
   The host router refuses each host procedure this way except the two resets, because a reset waits
   for every call in flight and would otherwise wait for itself. It then stops the parts the start
   sequence started: the claim pools stop claiming and give the work in flight the normal stop
   grace.
2. It destroys every sandbox in the sandboxes projection through its adapter, by the path the
   restart sweep uses. A failed destroy stops the reset before it removes anything, and the server
   exits 1.
3. It deletes every key from the key store and checkpoints it, so neither the file nor its WAL holds
   a key.
4. One write transaction, behind the writer epoch check, defers its foreign key checks to the
   commit, drops the triggers, and deletes every row of every table but the writer epoch, the schema
   version, the log's last record, the `identities`, `devices` and `passkeys` tables, and the rule
   store's tables, which `rule-store-tables.ts` in `modules/definitions` lists. It deletes the
   revoked and lapsed identities.
5. The same transaction writes the first records of the new log: a definitions seed record that
   repeats the seed in force, with the skills nixie wrote that stay in force over the definitions
   and the versions beneath them, a `log_reset` record on the conversation thread, and a
   `session_kept` record for each kept session, which that session's identity row then points at.
   The transaction then creates the triggers again.
6. It deletes the database copies taken before a migration and vacuums both databases, so no old
   page stays in either file.
7. The control request answers, the server stops, and the process exits 0. The container runtime
   starts it again, and the normal start finds the definitions unchanged and creates the
   conversation task and its sandbox again, with no session to resume.

The keys go first, so a crash after stage 3 leaves every record in place with its text shredded, and
a second reset finishes the work. A turn still running at the end of the grace loses its lease row,
so its commit fails the lease check and writes nothing.

The new log continues the old sequence. SQLite gives a new row the highest sequence plus 1, so the
reset's transaction deletes the old last record only after the first new record has taken the number
after it. When the transaction commits, no old record is left. A device that resumes its live stream
after the last sequence it saw therefore reads the `log_reset` record next. The `log_reset` record
holds the reset time, the old last sequence, the mode and the number of kept sessions, and no free
text, so it gets no key. Because the conversation's thread ID never changes, the record folds on
that thread before the start creates the conversation task again.

### Resetting the conversation

A reset of the conversation is an erasure of the kind `conversation`, which the
[erasure runner](../memory/store.md#forgetting) runs. It shreds every record on the conversation
thread and removes no record, so every projection and every other thread stay as they are. The host
command sends its own control request, and the server runs it on the same stopped path as the full
reset:

1. The server ends its start sequence, closes the API and stops its work, as the full reset does.
2. It destroys the conversation's sandbox, because the agent CLI keeps the session's transcript on
   that disk. A failed destroy stops the reset before it writes anything, and the server exits 1.
3. It writes a `model.session_invalidated` record on the thread, so the next turn opens a new
   session instead of resuming the old one, then `erasure.started`, which names the key of every
   record on the thread, the calls whose code sandboxes hold clear text, the threads whose turn
   inputs go, and the purge set of every record on the thread that a memory item quotes.
4. The runner destroys the code sandboxes of the conversation's calls, then deletes the keys and
   checkpoints the key store. It deletes the links that the web fetch tool numbered and the pages it
   stored on the thread, then removes the turn inputs of the thread, then runs the evidence purge of
   each record in the purge set, as a [record forget](../memory/store.md#forgetting) does. It scans
   the thread again after its cleanup, because a record written during the cleanup gets a key that
   the first capture missed, and shreds it too.
5. In the transaction of `erasure.finished`, it writes a `log_reset` record on the thread, with the
   mode `conversations`, the sequence of the invalidation record and the number of records it
   shredded. The tasks projection moves the conversation task's read cursor to this record, so a
   message still unread drops out of the inbox.
6. The control request answers with the number of keys it removed, the number of records it shredded
   and the reset's key backup state, which the server reads from the `erasure.finished` record as it
   reads [a forget's](../memory/store.md#a-forget-and-the-key-backups). When that read fails, the
   server logs `reset.backup_state_failed` and answers unknown, because the reset has finished and a
   retry would run it again. The server then exits 0, so the normal start creates the conversation's
   sandbox again. The `erasure.finished` record makes a
   [forget set](../deployment/backups.md#staging-a-set) due, so the backup schedule stages one at
   that start.

The memory items keep their own keys and their own text, and each quote of a shredded record goes
from them, so an item reads as backed by words that were since forgotten. The next session opens as
a rebuild after a forget: every summary on the thread is shredded, and the recent turns stop at the
newest `log_reset` record, so the model reads no line of the old conversation. A crash before stage
5 leaves the erasure open with no `log_reset` record, and the next start finishes it and writes the
`log_reset` record.

## Expiry

The text that nobody rereads expires once it is old enough: the result of a tool call, the result
that a connector returned for an action, and the working notes of a helper. The record stays as a
stub, with its envelope and payload, so a reader sees that the call happened and that its text is
gone. The age is the `erasure.expire_after_days` setting, and its default is in
[the configuration](../deployment/configuration.md).

An expiry is an erasure of the kind `expiry`, which the
[erasure runner](../memory/store.md#forgetting) runs, so expired text becomes a gap the way a
forgotten one does:

1. At the start, after the catch-up of open erasures, and then every hour, the server's expiry sweep
   asks for one erasure at a time.
2. The start transaction reads the records of those kinds that are older than the age, whose key no
   expiry has named, and that no kept moment covers. A moment covers the records on its thread from
   its first sequence to its last while it is active or retired. It keeps the keys that the key
   store still holds, up to 500 of them, and writes `erasure.started` with them and the actor
   `system`. It names no session, sandbox, turn input or memory purge, because none holds a payload
   that old.
3. The runner deletes the keys, writes `erasure.finished` and the backup floor, so the expiry makes
   a backup due as a forget does. The sweep then starts the next batch after the last record the
   previous one read, until a start finds nothing to expire.

A moment kept after the start still holds its records: the runner reads which captured keys a kept
moment now covers and deletes the rest, in one write transaction, so no keep commits in between. A
spared key stays in `expired_keys`, so a later batch never names it again.

A crash after the start leaves the erasure open, and the next start finishes it before the sweep
runs again. The `expired_keys` projection holds each key that an expiry named, so `log.read` tells
an expired record from a forgotten one, and a rebuild of the projections gives the same rows.
`log.read` shows an expired entry with a null `text` and `isExpired` true, and never as an error.
The export reads no projection: it calls a record whose key is gone `expired` when no forget covers
that key, its family or its thread, and `shredded` when one does. A forget still wins over expiry:
it names its own keys, and the key of a record that a forget removed is not an expiry's to name.

A page on screen learns of an expiry from the stream of its thread. The stream sends the start of an
expiry as a record with an `expiry` field that lists the records of that thread whose text it
removes. The page drops the text of each and shows it as expired, never as forgotten. A record that
a page loads after the expiry carries `isExpired` in place of `isRemoved`. A `log.read` cursor that
an expiry outlives gets the same gap, with a null `text` and `isExpired` true, in place of an error.
