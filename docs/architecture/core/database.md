# The database

nixie keeps its database state in two SQLite files in one data directory on one host: `nixie.db`,
which holds the event log, its projections and the other tables that outlive a restart, and
`keys.db`, the key store, which holds the keys that seal text in `nixie.db`. A forget destroys text
by deleting its key from `keys.db`, so `nixie.db` and its copies can keep the sealed text and still
lose it. The rest of the design follows from that split: `keys.db` takes no migration, nixie keeps
no copy of it that a forget can't reach, and `nixie.db` can go back in time while `keys.db` does
not, so every key ID is random. Separately, the model names most records by their short ID in place
of the UUID that keys their row.

A key ID is the name a sealed record or row stores to find its key in `keys.db`. A short ID is a
10-character ID that a row shows the model in place of its UUID. The writer is the one process that
holds the data directory and writes both files.

[The event log](./event-log.md) owns the writer, its lock and epoch, write transactions and the
projections. [Forgetting](./forgetting.md) owns what a forget seals and destroys, and
[backups](../platform/backups.md) owns how both files are copied off the host and restored.
[Releases](../platform/releases.md) owns which older release can still open the database.

## The data directory

The file locks that keep a second writer out, nixie's and SQLite's, hold only between processes on
one kernel. Keep the data directory on a local disk. The writer refuses the network filesystems it
recognizes, such as NFS and SMB, and a filesystem it doesn't recognize passes the check.

The directory also holds the copies of `nixie.db` that the writer takes before a migration. A backup
copies only `nixie.db` and `keys.db`, so the copies taken before a migration never leave the host,
and nixie never copies `keys.db` beside them.

## Connections and transactions

Every handle opened through the database opener in `libs/db` runs SQLite in a worker thread of its
own, because `bun:sqlite` blocks the thread that calls it and a long query would stall the server's
event loop. A handle has one connection, and Kysely runs one query or transaction on it at a time,
because its SQLite adapter declares that it can't share one. A long transaction on the writer's
handle on `nixie.db` stalls every other query on that handle, reads included, so follow the write
transaction rules in [the event log](./event-log.md#write-transactions).

Each such connection that can write opens with these settings:

- WAL mode on a file, so a read-only handle, such as the one a backup copies from, reads while the
  writer writes.
- A full fsync on every commit, so a write that nixie committed, such as the claim of an outside
  action, survives a power loss.
- Foreign keys enforced. The writer turns them off around the migrations, as
  [Migrations](#migrations) explains.
- A busy timeout, so a connection waits for another's lock before it fails with `SQLITE_BUSY`.

Every transaction on such a handle takes the write lock as it begins, because SQLite can't turn a
plain transaction's read snapshot into a write after another connection commits. So a transaction
that reads and then writes never loses an update to a write between the two. A transaction that only
reads takes the write lock too, so read outside a transaction when the reads need not agree with
each other.

SQLite rolls a transaction back on its own after some errors, and a statement after that would
commit on its own, outside the transaction. The worker notices that rollback and fails every later
statement of that transaction and its commit. So a caller that catches such an error and carries on
commits nothing. After an error that SQLite didn't roll back, such as a failed constraint, the
transaction stays open, and a caller that catches the error commits the statements before it.

## Migrations

`nixie.db` reaches its schema through numbered migrations in `libs/db/src/migrations/`, which the
writer runs as it starts, before it opens the key store. Each migration runs in its own transaction
with the bump of the stored schema version, so a failed migration leaves the database at the last
one that committed, and the next start runs the rest. At start, the writer's epoch check runs first
in each of those transactions, so a writer that another process replaced applies nothing.

Before the first pending migration, the writer copies `nixie.db` to `nixie-schema-<version>.db` in
the data directory. It writes the copy under a temporary name and renames it once synced, so a crash
never leaves a partial copy under the final name. A database with no schema yet gets no copy. The
writer then keeps that copy and the 2 others of the highest versions, so after a rollback by hand it
can delete a copy newer than the one it took. A crash before that pruning can leave one more. A
build that refuses to open a newer schema names in its error the copy whose file name gives the
highest version it can open, without checking that copy, or says to restore a backup when there is
none.

The writer turns foreign keys off around the migrations, because SQLite ignores the setting inside a
transaction and a table rebuild's `DROP TABLE` would otherwise cascade into the child rows. Each
migration then runs SQLite's foreign key check before it commits, and fails when it leaves a
violation.

These rules govern a migration:

- Never edit, rename or remove a released migration. A database that already ran it never runs it
  again, so an edit reaches only the databases that haven't, and two installs end up with different
  schemas. The release fails when a released migration's name, or a schema object it builds, differs
  from the last release's.
- Add only tables, optional columns, indexes that an old insert can't fail, triggers on new tables,
  and backfills of new columns, so the release before can still open the database. The release
  replays each new migration and fails on any other statement it runs except a `SELECT`, such as a
  drop, a rename or a `NOT NULL` column with no default. The release passes such a statement when
  the build declares that the release before can no longer read the schema, as
  [releases](../platform/releases.md) explains.
- Keep each module's table types true to the migrations. A module that declares its tables through
  the checked table type in `libs/db` gets a type check that fails on a table or column that no
  migration creates, a read type the migration doesn't give, or a column declared not null that the
  migration lets hold null. A unit test fails when the committed types differ from what the
  migrations build.

A migration reaches only `nixie.db`. The log's table refuses updates and deletes through triggers,
so a migration that must rewrite or remove records runs that work inside the trigger helper in
`libs/db`. The helper drops the triggers and restores them before the transaction ends.

When a migration removes records, run the two orphan checks in `libs/db`: the record check before
the removal, and the projection check after it removes the rows due to go. The record check stops
the migration when a kept record still points at a removed one through its parent or a sequence in
its payload or decision. The projection check stops it when a projection row it scans still points
at one, so a projection check before the removal would refuse a row that the migration was about to
delete. Each check leaves the data as it was. The keys of removed records stay in `keys.db`.

## The key store

The key store is one table in `keys.db` that maps a key ID to bytes wrapped under the deployment
key. These are the 256-bit AES keys that seal text, the vault's secrets, and the copies of a locked
vault entry's key. A copy of `keys.db` alone decrypts nothing. A key that no longer unwraps reads as
missing, the same as a forgotten one.

The key store creates its table when the table is missing, and takes no migrations, because the copy
taken before a migration would keep every key that a later forget deletes. Never add a migration, a
pre-migration copy, or any other copy of `keys.db` that a forget can't delete. A pair that
`nixie backup --to` writes is such a copy, outside nixie's reach, so the
[restore runbook](../../runbooks/restore.md#restore-from-a-local-copy) tells the user to delete each
one written before a forget.

`keys.db` runs with SQLite's secure delete on, and every removal of keys ends with a WAL checkpoint
that truncates the WAL. Without both, the key's bytes would stay in the file's free pages or in the
WAL. The delete commits before the checkpoint, so a removal whose checkpoint is busy or leaves
frames behind throws after the key is gone from the table, and its bytes can stay in the WAL until a
later checkpoint succeeds. Before it deletes keys outside a write transaction, the writer commits an
empty write transaction in `nixie.db`. That transaction's epoch check stops a writer that another
process had already replaced, and doesn't stop one replaced after the check. An erasure deletes the
keys written after it started inside the transaction that records its finish, so that delete has no
such gap.

The two files share no transaction, so keep these orders:

- Create a key before a row that reads as stored, or a record, refers to it. A crash between the two
  leaves a key that nothing refers to.
- When such a key must not outlive the crash, first commit a mark or a placeholder row in `nixie.db`
  that holds the key ID. Then make the subsystem's start try to remove each key and mark left
  behind. The vault's secrets, a connection's token and the body of a turn input work this way. A
  subsystem that doesn't start, such as a vault the config leaves out, leaves both until it does.
- Commit the start of a forget in `nixie.db` before deleting its keys. A crash between the two
  leaves an open forget that the erasure runner finishes, never a record that reads as forgotten
  while the log says it isn't. The runner leaves a forget open while the feature it belongs to is
  off.

The full reset is the one exception to the third order: it deletes every key before it commits the
removal of the log's rows, so a crash between the two leaves every record that had a key shredded,
and a second reset finishes.

A backup relies on the first and third orders. It copies `keys.db` after `nixie.db`, and keeps the
pair only when nothing committed to `keys.db` from before the `nixie.db` copy to after the `keys.db`
copy. Such a pair holds every key that the records in the `nixie.db` copy still had when it was
taken. A record whose key was already gone, such as one in an open forget or an interrupted reset,
stays unreadable in the pair.

## Key store IDs

Every key ID is a random UUID, or a family ID built from random UUIDs, and never a row number, a
record's sequence number, or any other count. `nixie.db` can go back in time while `keys.db` does
not. A restore from a backup can pair an older `nixie.db` with a newer `keys.db` that still holds
the keys of records written after that backup, as [backups](../platform/backups.md) explains. A user
who puts back a copy taken before a migration by hand pairs an older `nixie.db` with the current
`keys.db` too. After either, a count in `nixie.db` hands out its numbers again. A key ID built from
one can name a key that `keys.db` still holds for another record, so the new key fails to write.
Random UUIDs make such a clash vanishingly unlikely, and the key store's primary key refuses one
that happens.

A key family groups a root key ID with every key whose ID is the root, a `/`, and a random UUID,
such as the keys of a memory item's versions under the item's own ID. A forget of the family deletes
the root and every ID that starts with the root and a `/`. A root that is not a random UUID could
put an unrelated key inside that range, so build each family ID from a random root and a random
suffix.

## Short IDs

Give every new record the model can see a short ID, and let the model read and pass that ID in place
of the record's UUID. A UUID costs 36 characters in every prompt, tool result and tool call that
names the record, and the model gains nothing from the length. A tool whose result shows short IDs
can keep the matching UUIDs in a hidden field of its call record, which the model never reads.

Most short IDs are a random draw from the short ID generator in `libs/db`, made when the record is
written. Memory proposals, and some rows written before their table had short IDs, take a hash of
the row's UUID instead, because their record holds none. Other older rows, such as older actions,
have no short ID, so the model sees their UUID, and some tools, such as the image tools, accept a
UUID that a conversation holds from before.

A short ID must survive a rebuild of its projection, because the model may already hold it in a
conversation. Draw the random short ID when the record is written and put it in the record, so the
rebuild reads it back. Never draw a new one in a projection. Never change the hash, because a
rebuild derives each ID again and must give the one the model already saw.

Two rows in one table that share a short ID would let a tool call name the wrong row. Most tables
with short IDs refuse a second row with the same one through a unique index, so a collision fails
the write. The places and proposals tables index their short IDs without that check. To make such a
failure rarer, draw again when a draw is taken, as the vault does up to 8 times before it throws.
Short IDs need not differ across tables.

The link IDs of the web fetch and search tools, such as `L12`, are not short IDs: they come from a
count per conversation session, as [outbound requests](../connectors/outbound-requests.md) explains.
