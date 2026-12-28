# Backups and forgetting

A backup taken before the user forgot something can undo the forget. nixie can keep old copies of
the encrypted data only if it replaces the keys that open them. The server makes the copies and a
separate backup job publishes them, so a forget can happen while a copy is on its way out.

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

The [event log](event-log.md) explains which keys disappear on a forget. The
[backup and restore runbook](../../runbooks/backup-and-restore.md) covers repository settings,
checks and the copies the user has to replace by hand.

## A forget during publication

The server can withdraw a whole range of local copies at once. It records the last number it
withdrew, so a job that already opened a folder can still learn that the keys in it are stale. If
the job can't read that number, it can't assume that the copy is safe.

The job takes an exclusive lock on the shared folder. Two publishers could otherwise each see the
other's key snapshot as one to delete. The job checks the copy, publishes keys before data and
checks again for withdrawal before removing older snapshots. A withdrawn copy loses its own
snapshots and gets no receipt. The server can make a fresh copy without waiting for the next
scheduled backup.

## Why the repositories differ

The data repository can hold several generations. When [files](files.md) live in a separate folder,
the job reads that folder in place. An earlier snapshot can hold the last copy of a file missing
from a later one. The folder has to stay separate from the staged backups or the data repository
would get a copy of the keys too.

Once the job has published replacement keys, it has to remove the older keys even if publishing data
fails. An old key can still open forgotten words. A storage service that keeps deleted versions
defeats that guarantee. The user's root key stays outside both repositories.

## Work that outlived the copy

The server [holds work after a restore](../../decisions/0079-a-restored-store-starts-held.md). A
message that was queued in the copy could have reached its recipient before the original server
stopped. Resuming treats such a [send](../policy/sends.md) as an attempt with an unknown outcome.
Going back to the copy made immediately before a failed upgrade is different. The server accepted no
intervening work, so the rollback doesn't create that uncertainty.
