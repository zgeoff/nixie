# Storage

nixie keeps the event log, the tables and the keys that open the log's sealed payloads in one SQLite
file. The bytes of saved files are in it too, unless the deployment names a folder for them. A copy
or a backup puts the keys in a file of their own, so the data can be kept for long without them. One
process holds the store. Every reader and writer in that process, except a copy of the store, shares
one connection, so a write never meets another writer, and a transaction must be short.

[The event log](./event-log.md) says what the store holds and how a forget erases it.

## One process

The store holds a lock beside the file's real path, so a second nixie finds it held through a
symlink too. A file with a second hard link is refused, because the other name would have a lock of
its own. The second nixie refuses to start, because two processes that each rebuild tables from the
log would undo each other's work.

## Transactions

A feature reaches the store only inside a transaction that the kernel opens for it, on tables whose
names start with the feature's own. So the kernel sees each event a feature appends, and a feature
can't change another's rows.

A transaction may wait only for the database. A write that waits for a request, a timer or a file
rolls back with an `OutsideWaitError`, because every other read and write waits behind it. Code that
needs an outside answer gets it before the transaction opens.

A second connection for reads would let a long read run beside a write. Only a copy of the store
uses one, because the copy takes seconds. Other reads have none, because no measurement shows that
they wait long enough behind writes for anyone to notice.

## Migrations

The start runs the missing migrations of every feature in one transaction, so a failure leaves the
store as it was. The store records a checksum of each migration it ran. It refuses to open when this
nixie holds another text of a migration that ran, or lacks one of a feature that it has, because the
tables may then differ from what the code expects. The store still opens when it ran migrations of a
feature that was left out.

## Scrubbing

SQLite leaves a deleted value in the file and in its write-ahead log until something overwrites it.
After a forget commits, a scrub rewrites both. It fails while another reader holds the write-ahead
log, so whoever asks for a scrub tries again.
