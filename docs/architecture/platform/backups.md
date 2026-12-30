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
already existed at that point. The folder takes its name only once everything is in it.

One lost file must not stop every later backup, so the server copies the rest and lists each file
that is missing. A file the user forgets during the copy can be on that list too. A folder with none
of the files looks the same as a disk that isn't mounted, so the server refuses the backup and
leaves nothing behind. A restore also brings back everything else and lists what is missing.

The root key stays outside the backup. Without it, the sealed contents stay closed, but someone can
still read other parts of the database pages. The deployment encrypts the folder before it reaches
storage.

## Data and keys that belong together

Both databases carry the same mark, which names the copy and the time that nixie took it. New
backups also record how many keys the store had when nixie copied it. A restore requires matching
marks and checks the number of keys when the mark records it. That count detects a change in the
number of rows. It can't identify which keys are missing.

## Held work after a restore

The server [holds work after a restore](../../decisions/0079-a-restored-store-starts-held.md). A
message that was queued in the copy could have reached its recipient before the original server
stopped. Resuming treats such a [send](../policy/sends.md) as an attempt with an unknown outcome.

## Upgrades

The server takes no copy of the store before an upgrade, so going back from an upgrade
[can need a backup taken before it](../../decisions/0083-nixie-takes-no-copy-before-an-upgrade.md).
