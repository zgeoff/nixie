# Event log

Nixie records what happened in one append-only sequence. With one writer per data directory, the
server commits records, the views derived from them and the caller's related state together. Readers
resume from the last sequence number they read. Nixie can replay the log to rebuild the rows that
folds produce in the same database as other durable state.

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

When you change how nixie writes, reads or replays the log, trace the affected code and check the
change against the rules below.

## Records

Order records and resume reads by sequence number, since timestamps can tie or move backwards.
SQLite refuses updates and deletes on records and attachments during normal operation. Some
migrations and the full log reset suspend those triggers inside a transaction. During a full server
reset, nixie keeps the last record until the replacement records have higher sequence numbers, so
readers can resume from the last sequence number before the reset.

Stamp records with the hash of the [definitions snapshot](definitions.md) in effect for the work.
The writer rejects a batch before appending it if a hash is missing or empty or if the writer cannot
parse a policy decision. Keep decision contexts registered even when their features are off, because
readers parse stored decisions. When a record carries a step key, SQLite refuses a second record
with that key.

Keep the codec of a record kind that nixie no longer writes, because an older log still holds it. To
drop such a codec, remove its records in a migration first. When other rows still hold the sequences
of those records, turn each record into an empty `record.purged` record in its place, on no thread,
and rebuild the thread counts. When a migration deletes the newest record, write a `record.purged`
record at its sequence, on no thread. SQLite gives a new record the sequence after the highest one
left. Without the `record.purged` record, the next record would take the removed sequence, and a
reader that had already read past that sequence would skip the new record. No reader decodes a
`record.purged` record, so the kind needs no codec. The API serves a record on no thread only when
its kind is a place kind, and `record.purged` is not a place kind.

## Reading the log from a tool

`log.read` and its search read the caller's own thread: the conversation's for the conversation, and
a task's own for a task. A `thread` argument of `log.read` names another thread. A task names the
conversation as `conversation`, and any caller names a task by its short ID. A name that no task
created gets an error that says how to fix the call. A task has no setting that grants or withholds
this, so every task that lists `log.read` can read every thread.

`record` on `log.read`, `log.read_image`, `image.import`, `audio.listen` and the notebook's event
links open one event by its ID from any thread, because `records.sequence` is unique across threads.
An outside tool result opened this way reads inside the same `tool-result` tag, with
`source="untrusted"`, as the first time. A task that cites such an event in `eventIDs` of
`memory.remember` has the event read as a source from any thread. A task definition that still sets
`log` loads, and the seed warns that the option does nothing.

## The writer

Use a local filesystem for the data directory because the locks work only between processes on the
same host. The writer refuses known network filesystem types. A second process cannot claim the data
directory while the first holds the lock. Lock the directory to keep the writer lock separate from
SQLite's locks on the database file. Opt in when opening a data directory after a completed restore.
The writer refuses to open a data directory after an interrupted restore. See
[Backups and restores](../platform/backups.md).

The writer raises the epoch, a number stored in the main database, before migrations start. To raise
the epoch, the writer opens a transaction and waits for any write in progress to release SQLite's
write lock. The write helper refuses a mismatched or missing epoch before the caller can write.

## Write transactions

Put related writes and the guards that authorize them in the same write transaction. Take the
database handle from the writer and use the transaction passed to the callback for reads that must
see pending writes. The main database commits the rows written in that transaction together. The key
store commits separately, so rolling back an append can leave its key behind.

Let a failed fold abort the transaction, since catching the error and committing can leave a record
with incomplete projections. If SQLite rolls back on its own, the database worker refuses later
statements so the caller cannot write outside the transaction. The worker also refuses the commit.

Use the write helper's transaction to queue commit hooks and mark topics whose readers need to
refresh. The writer rejects transactions from other sources for both operations and discards the
queued hooks and marked topics on rollback. Register topics for each record kind only once per
writer. The writer sends the commit event even if a hook fails after the write commits. On a record
wake-up, read from the last sequence number. A wake-up can arrive without a new record. Readers in
another process can watch the write-ahead log and poll for changes.

## Projections

Keep folds deterministic. The server assembles module folds even for features that are off.
Appending and replay use the same folds without opening sealed fields. Return the keys to include in
projection changes, which capture each row after the fold or mark it missing.

Use records to change state that a fold rebuilds. During replay, nixie clears the registered tables
in reverse order, starting with the dependent tables. In the same transaction, nixie replays records
in sequence order and regenerates their projection changes, so a failed fold leaves the previous
views in place. Replay rebuilds tables without running task steps. A module can restore state from
readable sealed fields after that transaction commits. If that work fails, the rebuilt projections
stay committed. When you change a fold, compare both the live rows and the changes attached to
records with their rebuilt versions.
