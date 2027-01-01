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
already existed at that point. The folder takes its name only once the copy has ended.

One lost file must not stop every later backup, so the server copies the rest and lists each file
that is missing. A file the user forgets during the copy can be on that list too. A folder with none
of the files looks the same as a disk that isn't mounted, so the server refuses the backup and
leaves nothing behind. A restore also brings back everything else and lists what is missing.

The root key stays outside the backup. Without it, the sealed contents stay closed, but someone can
still read other parts of the database pages. The deployment encrypts the folder before it reaches
storage.

## Data and keys that belong together

The server records the copy ID, time and key count in both databases. Before joining them, it checks
that the records match and the keys database holds that many rows. The count detects missing rows
but cannot identify which keys are missing.

## Held work after a restore

The server [holds work after a restore](../../decisions/0079-a-restored-store-starts-held.md). A
message that was queued in the copy could have reached its recipient before the original server
stopped. Resuming treats such a [send](../policy/sends.md) as an attempt with an unknown outcome.

## Upgrades

The server takes no copy of the store before an upgrade, so going back from an upgrade
[can need a backup taken before it](../../decisions/0083-nixie-takes-no-copy-before-an-upgrade.md).
Each distribution supplies its features and actor roles. The server compares the installed revisions
and checksums against the distribution before opening a store for writes. The first revision of the
event log distinguishes the current schema from the earlier one. The server also checks event
migrations, projection versions, installation identity and key binding.

When restoring, the server checks the joined backup in a private folder. It can repair a damaged
installation on a compatible schema. It refuses an incompatible destination before replacing the
store or adding files. Keep
[the original store and its release](../../decisions/0087-start-from-current-schemas.md) for
rollback. Writes made after the copy stay in the new installation.
