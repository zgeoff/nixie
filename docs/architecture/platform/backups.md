# Backups and forgetting

If the user forgets a note today, restoring yesterday's backup could bring the note back. To prevent
that, nixie keeps the keys separate from the data. It can pair yesterday's encrypted data with
today's keys, which can no longer open the forgotten note. The server makes local copies and a
separate backup job sends them to storage.

```mermaid
flowchart LR
    Store[Local store] --> Set[Completed copy]
    Set --> Job[Backup job]
    Files[File folder] --> Job
    Job --> Keys[Key repository]
    Job --> Data[Data repository]
    Job -->|Receipt| Server[Server]
    Server -->|Withdraw old copies| Set
```

A [forget](event-log.md#erasing) removes the selected item's keys. A conversation that repeated the
note keeps its own keys, so it remains readable after a restore too. The
[backup and restore runbook](../../runbooks/backup-and-restore.md) covers repository settings,
checks and the copies the user has to replace by hand.

## A forget during publication

A forget can happen while the backup job is still sending a copy. The server numbers its copies so
it can withdraw a whole range at once. It records the last number it withdrew, so a job that already
opened a folder can still learn that the keys in it are stale. If the job can't read that number, it
can't assume that the copy is safe.

Only one backup job at a time can publish from the shared folder. Two jobs could otherwise each
delete the other's copy of the keys. The job checks the copy, publishes keys before data and checks
again for withdrawal before removing older snapshots. If the server withdrew the copy, the job
removes the snapshots it just made and sends no receipt for that copy. The server can make a fresh
copy without waiting for the next scheduled backup.

## Why the repositories differ

The data repository can hold several generations. When [files](files.md) live in a separate folder,
the job reads that folder in place. An earlier snapshot can hold the last copy of a file missing
from a later one. The folder has to stay separate from the staged backups or the data repository
would get a copy of the keys too.

Once the job has published replacement keys, it has to remove the older keys even if publishing data
fails. An old key can still open the forgotten item. A storage service that keeps deleted versions
defeats that guarantee. The user's root key stays outside both repositories.

## Work that outlived the copy

The server [holds work after a restore](../../decisions/0079-a-restored-store-starts-held.md). A
message that was queued in the copy could have reached its recipient before the original server
stopped. Resuming treats such a [send](../policy/sends.md) as an attempt with an unknown outcome.
Going back to the copy made immediately before a failed upgrade is different. The server accepted no
intervening work, so the rollback doesn't create that uncertainty.
