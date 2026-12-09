# Event log

Nixie records what happened in one append-only sequence. A single writer per data directory lets the
server commit records, the views derived from them and the caller's related state together. Readers
pick up from the sequence they last read. Nixie can replay the log to rebuild the rows that folds
produce in the same database as other durable state.

```mermaid
flowchart LR
    subgraph Transaction["Write transaction"]
        Record[Record] --> Fold[Projection fold]
        Fold --> View[Projection rows]
        View --> Changes[Projection changes]
        State[Related state]
    end
    Caller --> Transaction
    Transaction --> Commit --> Wake[Reader wake-up]
```

A record is one entry in the log. Its envelope holds the metadata and payload that remain readable
without a key. A projection folds records into a table. A fold handles one record at a time and
reports which rows to include in projection changes.

For storage and schema changes, see [Database](database.md). For what happens to a record's sealed
contents when the user forgets them, see [Forgetting](forgetting.md).

## Records

Order records and resume reads by sequence number, since timestamps can tie or move backwards.
SQLite refuses updates and deletes on records and attachments during normal operation. Some
migrations and the full log reset suspend those triggers inside a transaction. In the server's full
reset, nixie keeps the last old record until the replacements have higher sequence numbers, so
readers can resume from the old head.

Stamp records with the hash of the [definitions snapshot](definitions.md) in effect for the work.
Before appending a batch, the log refuses a missing or empty hash or a policy decision it cannot
parse. Keep decision contexts registered even when their features are off, because readers parse
stored decisions. When a record carries a step key, SQLite refuses a second record with that key.

## The writer

Find writer startup in `modules/log/src/writer/`. The writer refuses known network filesystem types
because the locks protect processes on one host. A second process cannot claim a data directory
while the holder has the lock. Lock the directory to keep the writer lock separate from SQLite's
locks on the database file. The writer refuses an interrupted restore and requires callers to opt in
to opening a finished restore. See [Backups and restores](../platform/backups.md).

The writer raises the epoch, a number stored in the main database, before migrations start. SQLite
takes the write lock when the transaction opens, so the epoch claim waits behind writes already in
flight. The write helper refuses a mismatched or missing epoch before the caller can write.

## Write transactions

Put related writes and the guards that authorize them in the same write transaction. Take the
database handle from the writer and use the transaction passed to the callback for reads that must
see pending writes. The main database commits the rows written in that transaction together. The key
store commits separately, so rolling back an append can leave its key behind.

Let a failed fold abort the transaction, since catching the error and committing can leave a record
with incomplete projections. If SQLite has rolled back on its own, the database worker refuses later
statements so they cannot write outside the transaction. It refuses the commit too.

Use the write helper's transaction to queue commit hooks and mark topics whose readers need to
refresh. Both operations refuse a transaction from another source, and rollback discards both. The
log refuses a second registration of topics for a record kind on the same writer. The writer sends
the commit event even if a hook fails after the write commits. Treat a record wake-up as a prompt to
read from the last sequence, since it can arrive without a new record. The write and subscription
code lives in `modules/log/src/record/`. Readers in another process can watch the write-ahead log
and poll for changes with the code in `modules/log/src/wal/`.

## Projections

Keep folds deterministic. The server assembles the module folds in `apps/server/src/server/`,
including folds for features that are off. Appending and replay use the same folds without opening
sealed fields. Return the keys to include in projection changes, which capture each row after the
fold or mark it missing.

Use records to change state that a fold rebuilds. The rebuild clears the registered tables in
reverse order so dependent tables clear first. It replays records in sequence order and regenerates
their projection changes in the same transaction, so a failed fold leaves the previous views in
place. Replay rebuilds tables without running task steps. A module can restore state from readable
sealed fields after that transaction commits. If that work fails, the rebuilt projections have
already committed. When you change a fold, compare both the live rows and the changes attached to
records with their rebuilt versions.
