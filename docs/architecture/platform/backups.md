# Backups and restores

nixie backs up the data and its keys as a pair. A successful offsite publish keeps a history of data
snapshots and prunes replaced key snapshots. A restore replaces both databases. On the next start,
nixie pauses task work because the backup can be behind what has already happened outside nixie. A
restore check exercises the offsite copies without replacing the live databases.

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

A backup set is the pair of SQLite copies nixie places in staging for the backup job. A backup pair
is the key snapshot and data snapshot that the fetch selects from restic.

The [database](../core/database.md) describes what the two files hold.
[Forgetting](../core/forgetting.md) explains what key deletion erases.

## Database copies

Local and staged backups share the copy rule in `modules/log/src/data/`. Copy the data before the
keys and retry the pair if the key store changes across the copies. The order matters because nixie
creates keys before committing records that use them and commits the start of a forget before
deleting its keys. If the key store keeps changing, fail the backup.

`nixie backup` can copy from a running server. It claims a new output directory and leaves an
unfinished marker until both copies are in place, so a restore refuses an interrupted copy. Keep the
local copy lock shared among backups and exclusive for restore.

## Staged sets and receipts

The server's schedule in `modules/backup` reconciles the set rows in SQLite with the shared staging
directory. The job can pick up a set as soon as it sees the completion marker, even if the server
stops before it records the set as staged. Write the marker after the copies and their manifest
reach disk. At startup the schedule reconciles waiting rows against the markers and abandons rows
without one.

Periodic staging waits while a set is staged so an unavailable job cannot fill staging one set per
interval. A finished forget can bring a set forward before a waiting set ships. The host command
`nixie stage-backup` shares the schedule and checks for a waiting set after recording arrived
receipts. It refuses when the schedule is unavailable, a set still waits, or the restore pause
blocks staging.

The job verifies the manifest against the directory and both copies before publishing. When
processing a waiting set's receipt, the server records it before clearing the folder. A malformed or
misnumbered receipt fails the waiting row, so staging can continue. A receipt with no waiting row is
refused. If the server cannot read the file, the set stays waiting. A successful receipt supersedes
notices for earlier failed or overdue sets.

## Data and key repositories

The backup job in `apps/backup-job` mounts staging and holds the repository credentials. Restic
encrypts copies on the host before upload. Keep the deployment key in nixie so the backup job cannot
unwrap record keys.

Use separate repositories to keep a history of data snapshots while replacing the key snapshot. A
successful receipt requires key pruning and a repository check. Removing a snapshot entry can leave
key material in unused blobs, so key storage must allow physical deletion without retained copies
outside restic's control. Keep the staging lock across publishing so two job passes cannot remove
each other's key snapshots.

Use the backup floor to withdraw sets that started before an erasure's closing record. The job skips
sets at or below the floor, fails closed on an unreadable floor, and rechecks after writing the keys
and again after attempting the data upload. If the job finds a withdrawn set on a recheck, it tries
to remove that attempt's snapshots and keeps earlier ones. An erasure can still finish after the
last recheck. With backups enabled, backup completion for a forget with a closing record needs a
successful receipt for a set whose starting log position includes that record.

## Backup pairs

A publish number ties two snapshots from one upload attempt together. The job counts above the
highest publish tag it reads from the repositories because a restore can roll back the local set
sequence. It writes keys first, so a stopped publish can leave the newest keys without matching
data. For numbered snapshots, `nixie-backup fetch` requires a unique match by default. An explicit
data snapshot can be older if the newest keys cover it. Fetch refuses a data publish newer than the
key publish or an older one below the keys' `proven-from` tag.

The restore note carries the fetched key snapshot ID when available. When that note cannot tie the
restored keys to the newest repository keys, the job starts coverage at the new publish number. For
unnumbered keys, fetch defaults to the latest unnumbered data snapshot with the same set tag.
Numbered keys can cover unnumbered data through a recorded legacy set when the keys carry no publish
lower bound.

Fetch needs an empty or absent destination and leaves an unfinished marker until both copies and
their identities are in place. The standalone command reads without a restic lock so read-only
credentials work. A concurrent prune can fail the copy. If both copies finish but the newest key
snapshot has changed, fetch retries the pair within a limit.

## File replacement and the restore pause

`nixie restore` requires confirmation because it discards writes made since the backup. It holds the
writer lock and the exclusive local copy lock, so it refuses while a server or local backup holds
the data directory. Before replacing live files, it refuses incomplete sources, pair metadata that
fails to parse, and copies that fail SQLite integrity or lack required tables. It stages both files
on the target filesystem before replacing either and removes the old SQLite side files so an old
write-ahead log cannot replay against the restored files.

Keep `restore-incomplete` on disk from before the first replacement until nixie clears the old sets
under the staging lock. A busy job can stop a restore after replacement, so the replacing marker
still blocks startup and lets a retry finish. Once replacement and staging cleanup finish, the
marker holds the recovery ID and the time of the newest record in the backup, when present.

The writer refuses a holding marker unless its caller takes responsibility for installing the
restore pause. The server commits the recovery and pause before the restart sweep, then clears the
marker. If it stops between the commit and clearing the marker, the recovery ID prevents a duplicate
recovery. The pause sets a minimum reader version so releases that cannot honor it refuse the
database. The schedule blocks periodic and forget staging under a restore pause because a publish
could replace the keys the restore came from.

The recovery lists tasks that were running, had a started step, or had uncancelled actions without
outcomes in the backup. The user can check them before resuming, since replacing the database cannot
undo [outside actions](../core/actions.md).

## Restore checks

After a recorded successful publish, nixie can ask the job to fetch the default pair. Keep the
request and result in staging so nixie can check the copies read-only without replacing its
databases or passing its deployment key to the job. nixie checks SQLite integrity, required tables
and sample decryption. Missing keys can be legitimate after a forget, but a nonempty sample must
yield a successful decryption, and any decryption that nixie attempts must succeed. A failed or
unanswered check becomes due sooner than a successful one.
