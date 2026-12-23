# Storage

nixie keeps everything it knows in two SQLite files: one for the event log and the tables, and one
for the keys that open the log's sealed payloads. One process holds both. Every reader and writer in
that process shares one connection, so a write never meets another writer, and a transaction must be
short.

[The event log](./event-log.md) says what the files hold and how a forget erases it.

## One process

The store holds a lock beside the file's real path, so a second nixie finds it held through a
symlink too. A file with a second hard link is refused, because the other name would have a lock of
its own. The second nixie refuses to start, because two processes that each rebuild tables from the
log would undo each other's work.

## Transactions

A feature reaches the store only inside a transaction that the kernel opens for it, on tables whose
names start with the feature's own. So the kernel sees each event a feature appends, and a feature
can't change another's rows.

A transaction may wait only for the database. One that waits for a request, a timer or a file rolls
back with an `OutsideWaitError`, because every other read and write waits behind it. Code that needs
an outside answer gets it before the transaction opens.

A second connection for reads would let a long read run beside a write. nixie has none, because no
measurement shows that reads wait long enough behind writes for anyone to notice.

## Migrations

The start runs the missing migrations of every feature in one transaction, so a failure leaves the
store as it was. The store records a checksum of each migration it ran. It refuses to open when this
nixie holds another text of a migration that ran, or doesn't know it, because the tables may then
differ from what the code expects.

## Scrubbing

SQLite leaves a deleted value in the file and in its write-ahead log until something overwrites it.
After a forget commits, a scrub rewrites both. It fails while another reader holds the write-ahead
log, so whoever asks for a scrub tries again.
