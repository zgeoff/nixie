# Storage

The user can send a message from a phone and read the reply on a laptop because both devices talk to
the same server. One process on that server manages the store, a SQLite database on local disk. It
keeps the [event log](event-log.md), the views built from that log and the keys that open the
protected content. The server can keep the encrypted contents of [files](files.md) in a separate
folder.

```mermaid
flowchart LR
    Phone --> Server
    Laptop --> Server
    Server --> Store[(SQLite database)]
    Server --> Folder[Optional file folder]
    Store --> Data[Backup data]
    Store --> Keys[Backup keys]
```

The server separates the data from the keys when it makes a [backup](backups.md). The two files
share a copy ID. Restore both files from the same backup.

## One writer

Two servers could each rebuild a view while the other was using it. The server therefore locks the
store for as long as it has it open. A second server finds the same lock even if it follows a
symbolic link. The server refuses a database with a second hard link because the two names would
give it two different places to lock.

## What commits together

A transaction is a group of changes the database accepts or discards as a whole. When a trigger for
a time fires, nixie can post its note and mark its timer handled together. A crash leaves both
changes in place or neither, so the next server knows whether to post the note.

Ordinary reads and writes take turns on one connection. A slow web request inside a write would make
even an unrelated page wait. The store rolls back a write if it detects a wait outside the database.
For work that has to change something outside nixie, the server can record a
[send](../policy/sends.md) and deal with the reply in a later transaction.

Making a copy can take much longer than reading a page. The server uses a separate connection for
the copy so the user can keep working.

## Installing nixie

The kernel marks a new store as staged before it prepares the features. The standard distribution
then writes the starter rules on the user's behalf. The kernel keeps workers idle and refuses
operations that would send anything. A distribution with no setup actions skips starting the host.

Only the final transaction marks the installation active. If setup stops halfway through, the server
refuses to start from the staged store. The installer leaves an existing file alone.

## Opening a store after an upgrade

A migration changes how the database stores information. The server keeps a record of migrations it
has applied to each feature, including a checksum that lets it detect a change to an old migration.
If an installed feature has changed or lost a step the store already went through, the server
refuses to start. It can't tell whether the database still holds the information the feature
expects.

A [distribution](../server/features.md) can leave a feature out entirely. Its recorded migrations
stay in the store for when the feature returns. The server commits table migrations in stages. One
last transaction then runs the [event migrations](event-log.md#event-migrations) and rebuilds
projections. A failed upgrade can leave earlier stages committed. See the
[upgrade runbook](../../runbooks/backup-and-restore.md#go-back-after-an-upgrade).

## Scrubbing after a forget

SQLite can retain old bytes in unused space and in the journal it uses to recover after a crash.
Once a forget commits, nixie scrubs those places too. A reader still using the journal can delay the
scrub, so nixie retries it. Scrubbing the live store can't change a copy someone made earlier.
