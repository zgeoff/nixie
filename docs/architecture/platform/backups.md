# Backups and forgetting

Each backup captures the store at one point in time. If the user forgets a note today, restoring
yesterday's backup can bring it back, even over the same installation. A
[forget](event-log.md#erasing) removes the note's keys from the live store. The user decides which
[older backups to delete](../../runbooks/backup-and-restore.md#after-a-forget).

nixie writes a backup and restores one. The deployment
[schedules backups and stores them](../../decisions/0013-host-encrypted-backups.md).

```mermaid
flowchart LR
    Store[Local store] --> Folder[Backup folder]
    Files[Encrypted files] --> Folder
    Folder -->|Deployment| Storage[Offsite storage]
    Storage -->|Deployment| Folder
    Folder -->|Restore| Held[Held store]
```

## What a backup holds

A running server writes the backup itself, because only one process may open the store. The backup
holds the store's data, its keys and, when they live outside the database, the encrypted
[files](files.md). The server copies the database first. Every file the copied database names
already existed at that point. If the user forgets a file before the server copies it, the backup is
missing a file it needs, so the server refuses it and leaves nothing behind. The folder takes its
name only once everything is in it.

The root key stays outside the backup. Without it, the sealed contents stay closed, but someone can
still read other parts of the database pages. The deployment encrypts the folder before it reaches
storage.

## Data and keys that belong together

Both databases carry the same mark, which names the copy, its position in the store's history and
the number of keys. A restore refuses two files whose marks differ, and refuses keys whose number
differs from the number in the mark. The count checks the backup's structure: it shows that rows
were lost, and doesn't prove which keys the rest are. The server doesn't work out why a key is
missing. A store restored from an old backup can lack keys that nobody forgot, and a backup of that
store records the keys it has.

Backups from earlier releases carry no such count. Their keys could come from a later copy, so a
restore checks that both copies share a history and that the keys aren't older than the data. It
can't recover words whose keys those releases removed.

Older releases also removed the keys from local upgrade copies after a successful start. For one of
those copies beside its store, nixie can use the store's remaining keys. It locks the store and
checks that its history includes the copy's position. This recovery always starts held.

## Held work after a restore

The server [holds work after a restore](../../decisions/0079-a-restored-store-starts-held.md). A
message that was queued in the copy could have reached its recipient before the original server
stopped. Resuming treats such a [send](../policy/sends.md) as an attempt with an unknown outcome.

A failed upgrade leaves a mark naming the copy made just before it began. With the store locked, a
rollback to that copy checks that the store still has the same history and no later events. Only
then does the rollback keep the previous hold state and add no new hold.
