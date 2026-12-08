# The event log

The event log is nixie's history of what it did: messages, tool calls, decisions, task steps and the
outcomes of outside actions land in it as records, each numbered in the order it was appended.
Records are append-only. A projection is a table that folds each record as the record is written,
and other tables hold state that module code writes beside the records. One process, the writer,
holds the database, and changes to `nixie.db` run in write transactions that the writer opens. So
the records and rows written in one transaction commit together or not at all, and a reader that
follows the log by sequence number sees records in the order they were appended.

The log holds what nixie chose to record, and not every change. An outside action reaches its
provider before nixie records the outcome, so a crash in between leaves an action with no outcome
record. Some tables, such as push subscriptions, change with no record at all.

```mermaid
flowchart LR
  caller[Module code] -->|write transaction| tx
  subgraph tx[One SQLite transaction]
    epoch[Check writer epoch] --> rows[Module rows]
    epoch --> record[Append record]
    record --> fold[Fold every projection]
    fold --> changes[Store changed projection rows]
  end
  tx -->|after commit| hooks[Commit hooks]
  hooks --> events[Commit event, then records event and changed event when they apply]
  events --> readers[Record subscribers and live clients]
  alone[Change with no transaction] -->|records event or changed event| readers
```

A record has an envelope, which is the part that decodes without the record's key: its plain
columns, with the payload parsed. Its optional erasable fields are sealed under a key of the
record's own. A record's sequence number is its place in the log, and the only order the log keeps.
The writer epoch is a counter in the database that rises each time a process becomes the writer. A
fold is the function a projection runs on each new record, and it returns the keys of the rows it
changed, for the log to store as changes.

[The database](database.md) owns the SQLite files, migrations and the key store.
[Forgetting](forgetting.md) owns the erasable fields and what a forget destroys.
[Definitions](definitions.md) owns the snapshot every record names, and [tasks](tasks.md) owns the
step key a step's record carries.

## Records

A trigger refuses every update and every delete of a record, so an ordinary write never corrects a
record in place. To correct a fact in the log, append a record that supersedes the old one, and let
the projections fold it. Two paths drop the triggers:

- A migration that must rewrite or remove records drops them for its own transaction, as
  [the database](database.md#migrations) explains.
- The [full reset](#the-full-reset) drops them to delete every record.

Because an ordinary write can't fix a record, the log checks each batch before any of its rows go
in. It refuses the whole batch when a record's snapshot hash is empty, and it never checks that the
hash names the snapshot the work ran under. It parses each policy decision, because every read that
decodes the envelope parses the decision again, and a decision that fails the parse would make the
record unreadable for good. The log checks no other part of a payload.

A task step's commit record carries the step key, and the log keeps step keys unique, so a step
commits at most once. A retry of a step whose commit record is already in the log fails on the
unique key, unless its lease check refuses it first, and [tasks](tasks.md) reports the key failure
as a step that already committed.

Put text that a forget must be able to destroy in a record's erasable fields, never in its payload.
The type checker allows erasable fields only on the record kinds that a module lists as erasable.
Each record that has erasable fields or attachments gets its own random key in the key store, and
its attachments are sealed under that key too. A forget deletes that key and leaves the sealed bytes
behind, so a reader then gets the record's envelope with its erasable fields marked shredded.

## The writer

One process writes to a data directory, and the writer enforces that at start:

- nixie needs local storage, so the writer refuses a data directory on any network filesystem type
  it recognizes, such as NFS or SMB. A filesystem type outside its list passes.
- The writer takes an exclusive flock on the data directory, so a second server on the same
  directory exits with the writer lock error. The lock sits on the directory and never on
  `nixie.db`, because SQLite locks `nixie.db` with POSIX locks, and closing any descriptor on that
  file drops every POSIX lock the process holds on it.
- The writer raises the writer epoch, in a transaction that takes SQLite's write lock, before the
  first migration runs.

Every later write transaction, and every migration the writer runs, checks that the database still
holds the writer's own epoch, inside the transaction and before any change. A writer whose epoch is
stale fails with the stale writer error and commits nothing. The epoch claim waits behind any write
transaction already open, so once a new writer has its epoch, no checked transaction of the old
writer commits after it. That holds however the old writer got past the lock. The transaction at
start that syncs the pause gate runs without the check, and so does a migration run by a caller that
passes no check.

The writer refuses a data directory that an unfinished restore left behind. It opens one that holds
a finished restore only for the server's start, which installs the restore pause.
[Backups](../platform/backups.md) owns that marker and the restore pause.

## Write transactions

Run every change to `nixie.db` through the write transaction that the log module opens, and read
through that transaction while it is open, so a read sees what the transaction wrote. No lint rule
enforces this. A change that opens its own transaction skips the epoch check, so a stale writer
could commit it, and it wakes no reader.

Each write transaction takes the write lock on `nixie.db` before its first statement and holds it to
its commit, and writes to `nixie.db` run one at a time. `keys.db` has its own lock, so the writer
can store a key while a transaction holds the lock on `nixie.db`. Keep calls to outside systems out
of the callback, because every other write to `nixie.db` waits while the lock is held. When
in-process work must follow a commit, queue it as a commit hook.

A commit hook is an in-process callback that runs after the transaction commits, in the order it was
queued, and never when the transaction rolls back. When a hook throws, the hooks after it never run,
but the transaction has still committed, the readers still wake, and the call that opened the
transaction rejects. So a caller that queues hooks can't take a rejection as proof that nothing was
written. A process that dies after the commit runs none of the hooks it had not reached, so keep
work that must follow every commit out of hooks.

Write a record and the rows it explains in the same transaction. Then a crash leaves both or
neither, and a reader never sees a row whose record is missing. A record's key is the exception: the
writer stores it in `keys.db` before the record commits, so a crash in between leaves a key with no
record, as [the database](database.md#the-key-store) explains.

## Projections

The server lists every module's projections in one ordered list. For each record, the log runs each
fold in that list order, inside the transaction that appends the record. A fold's error that escapes
the transaction's callback rolls back the record and everything else in the transaction.

These rules keep a projection equal to what the records say:

- Change a projection's table only in its fold, because a rebuild deletes and refolds every row, and
  loses what no record explains. A migration writes a projection's table directly when it must fill
  existing rows, because a migration refolds nothing. Outside migrations, two writers break this
  rule: the suggested-rule check sets its group's checked cursor, and the full reset seeds the
  runtime task definitions.
- Read only the record's envelope and the database in a fold. A fold never gets the erasable fields,
  and deleting a key reruns no fold, so a forget changes a projection only through the records it
  appends. A projection that needs state from erasable fields builds it in an after-rebuild step,
  which runs after a rebuild commits.
- List a projection after every projection whose table it reads or references. A fold sees an
  earlier projection's changes for the same record, and a rebuild empties the tables in reverse list
  order.
- Let a fold's error end the transaction. A caller that catches the error inside the transaction and
  commits keeps a record that some projections never folded.

For each key a fold returns, the log stores the row as it stands after the fold, or no row when the
fold deleted it, and a reader of the log gets these changes with each record. A fold can write a row
without returning its key, and then the log stores no change for that row. The live API sends a
client the records it may see and the topics that changed, but never these stored changes.

A rebuild empties every projection table and the stored changes, then folds every record again in
sequence order, in one write transaction. Each projection's after-rebuild step runs after that
transaction commits, so a step that fails leaves the refolded tables in place. Nothing in the
running server rebuilds the projections. Tests rebuild a module's projections and report each table
that differs from the tables as written, which catches a fold that depends on something other than
the records, for the state those tests write. A migration refolds nothing, so a migration that
changes a projection's table fills any existing rows itself, or leaves them with the column's
default.

## Waking readers

Readers in the server process wake on events that the writer sends:

- The commit event follows every write transaction that commits.
- The records event follows a commit only when the transaction appended a record, so a record
  subscriber that writes rows but no records doesn't wake itself in a loop. A change that no record
  write makes, such as a hold that ended after its end record failed to write, sends the records
  event on its own, with no commit.
- The changed event follows a commit only when the transaction marked a live topic. A live topic
  stands for a part of what a client shows, and a live client reads that part again when its topic
  arrives. Each record kind maps to the topics it changes, and the server registers each map at
  start, the maps of a feature only when that feature is on. A transaction that appends no record
  can mark topics itself. A change that makes no write, such as the gateway's spending stop, sends
  the changed event on its own.

Each event means "read again", never "this record arrived". A record subscriber reads in batches
from the last sequence number it saw, so when several commits arrive under one wake, it still reads
every record that is in the log and matches its filter. A rollback sends no event and drops the
topics its transaction marked.

## The full reset

The full reset deletes every record, with the triggers dropped, and empties every table the server
doesn't keep. It keeps the writer epoch, the schema version, and the tables the server keeps:
identities, devices, passkeys without the revoked ones, and the rule store. A reset of the
conversations is a different path, which runs as a forget and appends a boundary record, as
[forgetting](forgetting.md) explains.

The server stops its other work, then the reset checks the writer epoch and deletes every record key
before it deletes any row. A crash between the two leaves the old rows in place, and each record
that had a key reads as shredded. A reset after a restart finishes the wipe. Until a restart, the
server returns the first reset's result to each later request, even when that reset failed.

New records continue from the old highest sequence number, because the reset deletes the old last
record only after the first new records take the numbers after it. A device that resumes from the
old last sequence number therefore reads the new records it may see next. After the new records
commit, the reset removes the database copies taken before migrations, finished or partial, and
vacuums and checkpoints both database files. Old bytes can still survive it: old pages stay in the
WAL of `nixie.db` while a reader holds it, because the reset never checks that the checkpoint
finished, and old payloads stay in each backup, because the reset never touches backups.
