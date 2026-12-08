# Backups

When backups are on, nixie backs up its two databases, the log in `nixie.db` and the key store in
`keys.db`, by copying them into a staging folder on its data volume, where a separate backup job
picks them up and publishes them to two restic repositories. A sealed record's text is encrypted
under a key in the key store, wrapped under the deployment key, so the key store decides what a
backup can still read. The design follows from that: the data repository keeps snapshots for months,
and the key repository keeps only the newest key snapshot once a publish has removed and pruned the
others. So after a key leaves the live key store, one later set that publishes and prunes makes that
text unreadable in every backup in the two repositories. A pair that `nixie backup --to` writes
keeps its own keys.

After a restore, the server's next start pauses nixie until the user checks what happened since the
backup.

```mermaid
flowchart LR
  server[nixie server] -->|stages a set| staging[(staging folder)]
  staging -->|publishes each marked set| job[backup job]
  job -->|writes a receipt| staging
  job --> keyrepo[(key repository: one snapshot)]
  job --> datarepo[(data repository: retention)]
  keyrepo -->|fetch| pair[fetched pair]
  datarepo -->|fetch| pair
  pair -->|nixie restore| datadir[(data directory)]
```

A backup set is one copy of `nixie.db` and one of `keys.db`, staged in a folder of its own and
numbered by a sequence. The job publishes a set as a key snapshot and a data snapshot, and writes
into the set's folder a receipt with the outcome of the publish. A publish number is the number that
one publish gives to both of its snapshots, so the fetch can tell which data snapshot belongs with
which key snapshot.

[Forgetting](../core/forgetting.md) owns what a forget destroys and when it counts as finished.
[The database](../core/database.md) owns the two files and the key store,
[the event log](../core/event-log.md) owns the writer and its transactions, and
[deployment](./deployment.md) owns the containers. The [restore runbook](../../runbooks/restore.md)
holds the steps an operator follows.

## Backup sets and the staging folder

The server and the job meet only in the staging folder, so the server never calls restic.

A set's folder holds the two copies, a manifest of their sizes and checksums, and a `complete`
marker that nixie writes after the copies and the manifest are on disk. The job publishes only a set
with a marker, so a set that nixie was still copying, or that a crash stopped, never publishes. When
backups are on, nixie's start removes each folder with no marker and settles each waiting row by
whether its marker exists. The job checks each copy against the manifest before it publishes, and
fails the set when a checksum differs. Keep the marker the last write of a set.

nixie gives each new set a sequence above both its newest set row and every set folder in staging,
because a restored database can hold an older newest row than a folder still on the volume. A
restore removes those folders, so a set staged after it can take a sequence that an earlier set
published under. The job publishes waiting sets in sequence order, but a newer set can fail before
it writes its key snapshot, which leaves an older set's key snapshot the newest.

nixie records a receipt and then removes the set's folder, so staging holds only the sets the job
has still to answer, and a folder whose receipt nixie recorded before a crash goes at the next
start. A receipt that does not parse, or that names another set, fails its set when the set still
waits, and the row keeps the receipt's text: a set left waiting would block every scheduled set
after it. A failed set, or a set that waits staged for a whole interval, raises a backup notice,
which a later set that publishes ends.

The job takes an exclusive lock on `job.lock` in staging for a whole pass, from listing the sets to
the restore check's fetch, because each publish removes every other key snapshot and two passes at
once could each remove the other's. nixie takes the same lock before it withdraws a set and before a
restore removes the set folders, so a set the job is publishing stays in place until the pass ends.

### The copy of the pair

A set's `keys.db` copy must hold every key that the records in its `nixie.db` copy still had when
nixie copied them, or a restore from it loses text. nixie copies `nixie.db` first and `keys.db`
second, and starts both copies again when the key store committed anything between the two reads of
its `data_version`. It gives up after a few tries, so a key store that something writes without
pause fails the set.

The pair holds every such key because the writer creates a record's key before it commits the
record, and a forget commits its start record before it deletes the key. Keep both orders: a key
written after its record, or a copy taken in the other order, gives a pair that can miss a key. A
record whose key was already gone, as in an open forget or an interrupted full reset, stays
unreadable in the pair, as [the database](../core/database.md) explains. `nixie backup --to` uses
the same copy.

## The key repository and the data repository

After each key snapshot it writes, the job removes every other key snapshot, whatever host or path
it names, then prunes and checks the repository, because removing a snapshot alone leaves its data
readable in the repository. It does this even when the data snapshot of the same publish failed. A
forgotten key is therefore gone from the key repository once a set staged after the forget publishes
and its prune succeeds; a crash or a failed prune before then leaves older key snapshots or their
data in place until a later publish. The data repository keeps snapshots under a retention policy of
hourly, daily, weekly and monthly counts. Give the two repositories separate locations, since
retention in a shared one would keep old key snapshots. The job refuses only an identical repository
string for both.

Sealed values in a retained data snapshot stay there, unreadable once their keys are gone, until
retention drops the snapshot. Text that nixie keeps outside a sealed record, such as a table's plain
columns, stays readable in each data snapshot until retention drops that snapshot. A forget or a
reset reaches such text in backups only through retention.

The job writes the key snapshot before the data snapshot. A job that stops between the two leaves a
newest key snapshot with no data snapshot of its own publish, and the fetch then refuses to guess.
When it finds an older data snapshot that the key snapshot permits, it names that snapshot, and the
operator passes it to the fetch by hand.

A publish number is one above the highest that the job can list in the two repositories, so a
publish whose snapshots a withdrawal removed leaves its number free for the next. By default the
fetch pairs the newest key snapshot with the data snapshot of its publish number. Asked for an older
data snapshot, the fetch permits it unless the key snapshot's tags rule it out. A permitted older
pair decrypts every sealed value whose key was still in the key store when the key snapshot was
taken; text whose key an erasure, a purge or another key delete removed in between stays unreadable.
The job tags the key snapshot where the key store itself lost keys the older data needs:

- After a restore, the first publish whose previous key snapshot is not the one the restore came
  from records its own publish number as the oldest it vouches for, because the restored key store
  lacks every key created after the backup. A restore from a local pair names no key snapshot, so it
  always sets the tag. The tag carries forward to later key snapshots.
- When key snapshots without publish numbers precede the first numbered one, the tag records how far
  back the fetch may pair unnumbered data, by set number.

## When a backup is due

While backups are on, nixie runs a pass on a minute tick and soon after record commits, and folds
the ticks and commits that arrive during a pass into at most one more. Each pass stages at most one
set, of one of two kinds:

- A forget set, at once, when a forget's closing record has a higher sequence than the newest set's
  log head. It stages even beside a set that waits, because only a newer key snapshot takes the
  forgotten key out of the key repository, so several forget sets can wait together.
- A scheduled set, once the configured interval has passed since the newest staged, published or
  failed set, and only when no set waits. A failed set counts, so a backend that stays down fails
  one set per interval, while a job that stays down holds back every scheduled set after the one
  that waits.

A set covers a forget when the log head its row stores is at or beyond the forget's closing record.
The forget's backup state reads complete once such a set publishes, and stays open after a failed
one until a later set publishes. Two cases differ: the state reads off while backups are off, and
complete for a forget that deleted nothing.

A closing record is `erasure.finished`, or an older end record that an erasable kind lists for
itself. Each commits after its keys are gone from the key store, so a set that starts after it can't
hold them. A key delete with no closing record leaves its key in the key repository until the next
set of either kind that publishes. A full reset stops nixie's work and empties the table of sets, so
a scheduled set is due once the schedule starts again. When you add a key delete that must leave
backups at once, commit a closing record after the delete, or add its end record to its erasable's
list.

When backups are on, a finished erasure also writes a backup floor into staging, and the job
withdraws each set that started before the erasure unless that set already passed its last floor
check, as [forgetting](../core/forgetting.md) explains.

nixie stages nothing while a pause from a restore stands, because the first publish would remove the
key snapshot that the restore came from. The `nixie stage-backup` command stages the kind a pass
would pick, at once, and refuses while backups are off or a set is still copying or waits.

## Restores

The job's `fetch` command copies the newest key snapshot and the data snapshot of its publish into
an empty folder, and refuses a pairing the tags above rule out. It takes no restic lock, so it runs
with read-only credentials. It writes an unfinished marker first and removes it last, and
`nixie restore` refuses a folder that still holds it. When both copies succeed and a relisting finds
a different newest key snapshot, the fetch starts again; a prune that removes a snapshot mid-copy
fails the fetch instead.

`nixie restore` takes the writer lock, so it refuses while a server runs on the data directory, and
takes the backup lock exclusively, so it refuses while `nixie backup --to` copies. It checks each
database's SQLite integrity and required tables, and it reads which snapshots a fetch paired;
nothing proves that two files without that record belong together. It copies both onto the data
directory's own filesystem and only then replaces anything, so a full volume stops it before it
removes a database.

Under the job's lock, the restore then removes every set folder in staging and writes the restore
note, so a set staged from the replaced database never publishes after the restore. Other staging
files, such as the backup floor, stay. A job pass that holds the lock fails the restore after the
databases moved, and the marker then keeps the server from starting until the restore runs again.
The restore takes that lock only at the end, so a job that still runs can publish an old set during
the restore: stop the job first, as
[the restore runbook](../../runbooks/restore.md#1-stop-nixie-and-its-backup-job) says.

A pair from `nixie backup --to` restores the same way, with no fetch. It carries its own `keys.db`,
so a copy written before a forget brings the forgotten key back.

## The restore marker

The restore marker, `restore-incomplete` in the data directory, keeps a writer from starting on two
databases from different backups.

```mermaid
stateDiagram-v2
  [*] --> replacing: restore syncs an empty marker
  replacing --> holding: databases and staging in place
  holding --> [*]: server start commits the pause
```

A replacing marker stops every writer start and `nixie backup --to`, so running the restore again is
the only way forward. A holding marker carries the recovery: a recovery ID, the restore time, and
the time of the newest record in the backup, or the restore time when the log is empty. Only the
server's start accepts it among writer starts; `nixie backup --to` also copies under it.

The server installs the restore pause in one write transaction with a `recovery.started` record that
lists each task to check, then removes the marker. A crash between the two leaves the marker, and
the next start finds the recovery already recorded, so nixie stays paused and writes no second
record. The pause stops tasks, actions, schedules and staging until the user resumes nixie, and the
user can exempt a task from it before then. Remove the marker only after the pause commits, or a
crash in between starts nixie unpaused on a restored log.

## What each side holds

In the supplied Compose recipe and Pulumi component, the server holds the deployment key and no
backup credential: the repository passwords and the storage backend's credentials live only in the
job's environment. The job holds those and never the deployment key, so it publishes `keys.db`
without being able to unwrap any key in it, though it can read the plain columns of `nixie.db`. The
server reaches the repositories only through the sets it stages, so a fault in the server can
publish bad sets but can't call restic.
[Decision 0013](../../decisions/0013-host-encrypted-backups.md) gives the reasons.

In those deployments the job's container mounts only the staging folder of the data volume; the
Pulumi job's init container, which holds no credential, mounts the whole claim to create that
folder. A Pulumi deployment that supplies its own backup script runs that script with the whole data
claim mounted. [The restore runbook](../../runbooks/restore.md) gives the mounts for the fetch and
the restore.

The restore check needs both sides, so it runs across the staging folder. Once a published set
exists, the server writes a request into staging at a long interval, and sooner after a failed
check. After its publishing work in each pass, the job fetches the newest pair into staging under
its lock. The server then checks the copies' integrity and decrypts a sample of sealed records and
memory versions with the deployment key; it skips a sampled value whose key is missing, and fails
when no value in a nonempty sample has its key. So the check proves the pair opens, and doesn't
prove that it holds every key. A request that the job leaves unanswered fails the check after a set
time. The server overwrites one check record in staging and writes nothing to the live database.
