# Backups and forgetting

Each backup captures the store at one point in time. If the user forgets a note today, restoring
yesterday's backup can bring it back, even over the same installation. A
[forget](event-log.md#erasing) removes the note's keys from the live store. The user decides which
[older backups to delete](../../runbooks/backup-and-restore.md#after-a-forget).

```mermaid
flowchart LR
    Store[Local store] --> Set[Staged backup]
    Files[Encrypted files] --> Set
    Set --> Job[Backup job]
    Job -->|Keys first| Keys[Key repository]
    Job -->|Data and files| Data[Data repository]
    Job -->|Receipt| Server[Server]
```

## A forget during publication

The server stages a copy of each encrypted [file](files.md) in the store's inventory. The job can
finish sending that copy even if the user forgets a file while the job works. A forget neither
withdraws the copy nor requests a replacement. For older staged backups that still refer to the live
files folder, the job checks whether the server withdrew the copy before it starts.

## Backup pairs

The user's root key stays outside both repositories. Only one job at a time can publish from the
shared folder. It tags both snapshots with the same `paired-publish-N` number and marks the data
unfinished until the uploaded file names match the list in the staging manifest. A fetch skips
unfinished data and checks that both snapshots name the same copy, including its position in the
store's history.

Before rotating backups, the job checks the keys and confirms that the data snapshot is complete. It
keeps the new pair and applies the user's retention settings to older data. It removes matching keys
only for paired data it removed. It keeps older `publish-N` keys because data in another repository
can still need them. An interrupted upload can leave keys behind. When the new backup lacks files or
reads from a legacy live folder, the job skips rotation because an older backup may hold the last
copy.

Rotation can stop after restic removes packs from the key repository index but before it deletes the
packs from storage. Even when no snapshots need removing, the job runs prune again and checks for
unindexed packs. Storage can refuse to delete a pack even when restic reports success.

Earlier releases normally kept only the newest keys. For data tagged `publish-N`, the job looks for
the original keys first. When the user asks for a specific snapshot whose keys are gone, the job
checks the newest keys from those releases against the snapshot's history. It cannot recover words
whose keys those releases removed.

A restore checks the marks in both databases and refuses an unmarked backup. Older releases removed
the keys from local upgrade copies after a successful start. For one of those copies beside its
store, nixie can use the store's remaining keys. It locks the store and checks that its history
includes the copy's position. This recovery always starts held.

## Work that outlived the copy

The server [holds work after a restore](../../decisions/0079-a-restored-store-starts-held.md). A
message that was queued in the copy could have reached its recipient before the original server
stopped. Resuming treats such a [send](../policy/sends.md) as an attempt with an unknown outcome.

A failed upgrade leaves a mark naming the copy made just before it began. With the store locked, a
rollback to that copy checks that the store still has the same history and no later events. Only
then can it preserve the previous hold state without imposing a new hold.
