# Backups and restores

nixie backs up the data and its keys as a pair. When the backup job publishes the pair offsite, it
keeps the data snapshot history and prunes replaced key snapshots before reporting success. A
restore replaces both databases. On the next start, nixie pauses work on tasks because the backup
can predate actions outside nixie. A restore check tests the offsite copies without replacing the
live databases.

```mermaid
flowchart LR
    live[Live databases] --> set[Staged backup set]
    set --> job[Backup job]
    job --> data[Data repository]
    job --> keys[Key repository]
    data --> fetch[Fetch a backup pair]
    keys --> fetch
    fetch --> restore[Offline restore]
    fetch --> check[Restore check]
    live --> local[Local backup]
    local --> restore
    restore --> paused[Startup under a restore pause]
```

Before you edit backup or restore code, use the diagram to trace the path your change affects. Check
the code on that path against the rules below.

A backup set is the pair of SQLite copies nixie places in staging for the backup job. A backup pair
is the key snapshot and data snapshot that the fetch selects from restic.

See the [database architecture](../core/database.md) for what each file holds and
[forgetting](../core/forgetting.md) for what key deletion erases.

## Database copies

For local and staged backups, copy the data before the keys because nixie creates keys before
committing records that use them and commits the start of a forget before deleting its keys. If the
key store changes while making the copies, retry both copies. If the key store keeps changing, fail
the backup.

`nixie backup` can copy from a running server. Claim a new output directory and keep the unfinished
marker there until both copies are in place so `nixie restore` refuses an interrupted backup. Keep
the local copy lock shared among backups and exclusive for restore.

## Staged sets and receipts

Write the completion marker after the copies and their manifest reach disk. The job can pick up a
set as soon as it sees the marker, even if the server stops before recording the set as staged. At
startup, the server reconciles waiting rows in SQLite with the markers in the shared staging
directory and abandons rows without a marker.

Defer periodic staging while a set is staged so an unavailable job cannot fill the staging directory
one set per interval. nixie can stage a set when a forget finishes, even if a set is still waiting
to ship. The host command `nixie stage-backup` uses the same schedule and checks for a waiting set
after recording any receipts that have arrived. It refuses when the schedule is unavailable, a set
still waits, or the restore pause blocks staging.

Verify the manifest against the directory and both copies before publishing. Record a waiting set's
receipt before clearing its folder. If the receipt is malformed or has the wrong set number, the
server marks the waiting row as failed so staging can continue. The server refuses receipts without
a waiting row. If the server cannot read the receipt, the set stays waiting. When the server records
a successful receipt, it supersedes notices for earlier failed or overdue sets.

## Data and key repositories

The backup job mounts staging and holds the repository credentials. Restic encrypts copies on the
host before upload. Keep the deployment key in nixie so the backup job cannot unwrap record keys.

Use separate repositories to keep a history of data snapshots while replacing the key snapshot.
Prune the key repository and check it before reporting success in the receipt. Use key storage that
lets restic physically delete unused blobs without leaving copies outside its control, because
removing a snapshot entry can leave key material in those blobs. Hold the staging lock throughout
publishing so concurrent backup jobs cannot remove each other's key snapshots.

Use the backup floor to withdraw sets that started before an erasure's closing record. Skip sets at
or below the floor, and stop the publish attempt if the job cannot read the floor. Check the floor
again after writing the keys and after attempting the data upload. If either check shows that the
set was withdrawn, try to remove that attempt's snapshots and keep earlier ones. An erasure can
still finish after the last check. With backups enabled, count a forget with a closing record as
complete in backups only after a successful receipt for a set whose starting log position includes
that record.

## Backup pairs

Use the same publish number for both snapshots from one upload attempt. Count up from the highest
publish tag in the repositories because a restore can roll back the local set sequence. The job
writes keys first, so an interrupted upload can leave the newest keys without matching data. For
numbered snapshots, `nixie-backup fetch` requires a unique match by default. You can name an older
data snapshot if the newest keys cover it. Fetch refuses a data snapshot with a publish number above
the keys' publish number or below the keys' `proven-from` tag.

Record the fetched key snapshot ID in the restore note when available. If the job cannot use that ID
to match the restored keys to the newest repository keys, it starts coverage at the new publish
number. For unnumbered keys, fetch defaults to the latest unnumbered data snapshot with the same set
tag. Numbered keys can cover unnumbered data through a recorded legacy set when the keys carry no
publish lower bound.

Fetch into an empty directory or a path that does not exist. Keep the unfinished marker until both
copies and their identities are in place. The standalone command reads without a restic lock so
read-only credentials work. If a prune runs at the same time, the copy can fail. If both copies
finish but the newest key snapshot has changed, fetch retries the pair within a limit.

## File replacement and the restore pause

`nixie restore` requires confirmation because it discards writes made since the backup. It holds the
writer lock and the exclusive local copy lock, so it refuses while a server or local backup holds
the data directory. Before replacing the live files, reject incomplete sources, pair metadata that
does not parse, and copies that fail SQLite integrity checks or lack required tables. Stage both
files on the target filesystem before replacing either. Remove the old SQLite side files so an old
write-ahead log cannot replay against the restored files.

Keep the restore marker on disk from before the first replacement until nixie clears the old sets
under the staging lock. If a busy job stops the restore after file replacement, nixie refuses to
start while the replacing marker is present. Retry the restore to finish. After replacing the files
and clearing staging, record the recovery ID in the marker. Include the time of the newest record in
the backup when available.

Allow the writer to open with a holding marker only if its caller takes responsibility for
installing the restore pause. Commit the recovery and pause before the restart sweep, then clear the
marker. If the server stops after the commit and before clearing the marker, it uses the recovery ID
on restart to avoid recording the recovery twice. Set a minimum reader version so releases that
cannot honor the pause refuse the database. Block periodic and forget staging during a restore pause
because a publish could replace the keys used for the restore.

In the recovery record, list tasks that were running, had a started step, or had uncancelled actions
without outcomes in the backup. The user can check those tasks before resuming because replacing the
database cannot undo [outside actions](../core/actions.md).

## Restore checks

After a recorded successful publish, nixie can ask the job to fetch the default pair. Keep the
request and result in staging so nixie can check the copies read-only without replacing its
databases or passing its deployment key to the job. nixie checks SQLite integrity, required tables
and sample decryption. Allow for missing keys after a forget. Require at least one successful
decryption when the sample is nonempty, and require every attempted decryption to succeed. Schedule
the next check sooner after a failed or unanswered check than after a successful one.
