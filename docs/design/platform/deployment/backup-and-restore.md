# Backup and restore

- Decisions: [0013](../../../decisions/0013-host-encrypted-backups.md),
  [0007](../../../decisions/0007-crypto-shredding.md)

nixie backs up its SQLite database and its key store every hour by default. nixie copies each with
`VACUUM INTO`, and the backup job sends the copies to 2 restic repos that hold only ciphertext. The
data repo keeps long retention, and the key repo keeps one snapshot. A new host restores from the 2
repos, the deployment repo and your recovery key. The
[deploy spike](https://github.com/zgeoff/nixie/tree/e232631a587680970a5c8804455415e7f97140bc/docs/design/platform/spikes/deploy-local/README.md)
ran every step here on local containers.

## What a backup holds

| Store             | Holds                                                       | Backed up                     |
| ----------------- | ----------------------------------------------------------- | ----------------------------- |
| `nixie.db`        | The event log, task state, memory and credential ciphertext | The data repo, long retention |
| `keys.db`         | Every per-item, per-record and per-contact key, wrapped     | The key repo, one snapshot    |
| SDK session cache | The live SDK transcript of each session                     | Never                         |
| Deployment repo   | The Compose file, the pin and the sops file                 | Its own git host              |
| Definitions repo  | Persona, jobs and the policy seed                           | Its own git host              |
| Host key          | The age key that decrypts the sops file on this host        | Never                         |

The host key needs no backup, because your recovery key is a second recipient of the sops file. The
SDK transcript is a cache that a task rebuilds from the event log, as
[opening a new session](../../../architecture/core/conversation-turns.md#opening-a-new-session)
describes.

A sandbox backend never backs up nixie's sandboxes, whatever snapshot or backup feature the backend
offers. A sandbox holds the SDK transcript and other working copies of what the model read, so a
backup of one would keep forgotten memory text where no forget reaches it. The event log owns
history and task state, so a lost conversation sandbox costs a session rebuild from it, as
[opening a new session](../../../architecture/core/conversation-turns.md#opening-a-new-session)
describes. A worker starts a fresh session on each call, as
[workers](../../../architecture/core/tasks.md#workers) describes, so a lost worker sandbox costs
nothing.

## nixie and the backup job

Backups run in 2 containers. nixie owns consistency: it is the single writer, so it alone opens the
databases and makes each copy. The backup job, `nixie-backup`, owns transport: it runs restic, and
it never opens a database. **Why:** the restic password and the backend credentials then live only
in the job's secret, so a fault in nixie's process never reaches them, and the backup tools stay out
of the nixie image.

The job runs on a schedule of its own: a CronJob on Kubernetes, and a container that loops in the
Compose project. Each job run on Kubernetes publishes what nixie staged since the last one and
exits, so a backup credential sits in a running container only while a job run lasts. The job's
container mounts only the staging directory on the data volume, and the 2 containers exchange 2
kinds of file there. On Kubernetes, an init container that holds no secret mounts the whole volume
first, only to create that directory. The 2 kinds of file:

- **A snapshot set:** a directory nixie writes, holding the copies, a manifest and a `complete`
  marker. The manifest records the set's kind (scheduled or forget), its sequence number and a
  checksum of each copy. nixie writes the marker last.
- **A receipt:** a file the job writes into the set once the set is published or has failed. It
  holds the restic snapshot IDs, and for a key set the results of the prune and the check.

The job publishes only a set whose marker exists and whose copies match their checksums. It
publishes sets one at a time, in sequence order, and removes a set's copies after its receipt. The
formats live in `libs/wire`. Each release reads its own format and the one before, and writes only a
format the release before reads, the rule that
[migrations](../../../architecture/core/database.md#migrations) sets for the schema. A rollback by
one release therefore leaves no set or receipt that the older containers cannot read.

## A backup run

1. nixie copies `nixie.db` and `keys.db` with `VACUUM INTO` into a new snapshot set, while writers
   continue, then writes the manifest and the marker. **Why:** `VACUUM INTO` writes one consistent
   copy from a single read transaction, and the deploy spike restored from it. SQLite's online
   backup API restarts its copy each time a write lands on another connection, so a busy database
   can delay a backup without limit.
2. The backup job backs up the database copy to the data repo, and the key store copy to the key
   repo.
3. restic applies retention to the data repo. In the key repo it keeps the new snapshot, forgets
   every other snapshot in every host and path group, and prunes with `--max-unused 0`.
4. The job writes the receipt and removes the set's copies.
5. nixie records the snapshot IDs from the receipt and removes the set.

| Setting              | Default                                 |
| -------------------- | --------------------------------------- |
| Backup interval      | 1 hour                                  |
| Data repo retention  | 24 hourly, 7 daily, 4 weekly, 6 monthly |
| Key repo retention   | One snapshot, fixed                     |
| Pre-migration copies | The newest 3, on the data volume        |

The interval and the data retention are settings. The key repo's single snapshot is part of forget,
not a tuning value. Until the offsite replica ships, the interval bounds the writes a failed disk
loses. With the replica, a key change sets the bound, as [the recovery bound](#the-recovery-bound)
describes.

nixie sends a push notice when a set gets a failed receipt or none within the interval, and
readiness reports backups unready once the last successful receipt is older than twice the interval.
The job runs `restic` with the repo password in the child process's environment only. A repo lives
on any restic backend the deployment picks.

## The key repo and forget

The key store has its own repo because a repo with normal retention keeps every old copy of the key
store, and with it every key a forget deleted. In the deploy spike, an item forgotten between 2 runs
came back in full from an older snapshot of one combined repo. With a separate key repo that keeps
one snapshot and prunes every unused byte, the item stayed unreadable while older database snapshots
still restored.

### Forget-triggered key cleanup

nixie deletes a key from the live store with SQLite's `secure_delete` on and checkpoints the
write-ahead log. A forget then stages a key set at once instead of waiting for the schedule. The
[memory store](../../../architecture/memory/store.md) owns the forget contract. Deployment meets it
this way:

1. The backup job uploads the set's key snapshot, which lacks the deleted keys, forgets every other
   key snapshot, and prunes their unused data. Forgetting snapshots without a prune left a blob that
   still decrypted the item in the
   [key-backup spike](../../../../research/forget-backups/README.md).
2. The job checks the remaining repository data and fetches every surviving key snapshot and an
   older data snapshot into a check directory. nixie opens those copies read-only and confirms that
   the forgotten items stay unreadable. nixie never opens a check copy for writing, so the check
   leaves the single writer untouched.
3. The job removes the set's copies, the check copies and its backup cache copies, then writes the
   receipt.
4. The forget stays pending until every registered key copy has a receipt. An error, a failed prune,
   an unavailable backend or a crash keeps it pending, and recovery resumes the same operation. It
   never restores an old key to reverse a partial deletion.

nixie makes key copies one at a time, and takes a key set's sequence number when its copy starts. A
forget's delete waits until any key copy in progress has written its marker, so every copy that read
a key before its delete has a lower sequence number than the forget's own set. A forget completes
only on the receipt of a key set staged after its delete. An earlier key copy can still publish
first, because the job publishes in sequence order, and the forget's own set then forgets and prunes
that copy before the forget completes. A later stage adds a generation barrier that rejects stale
staged copies, so key publication and forget run concurrently.

A backend counts as registered only if its credentials allow deletion and its versioning or
immutable retention keeps no unmanaged copy. A backend that cannot meet that condition never reports
a completed forget. The key repo serves host recovery only, never an upgrade rollback, because
restoring an older key copy brings a forgotten item back.

## The offsite replica

A later stage adds Litestream, which replicates `nixie.db` offsite to the S3-compatible storage the
deployment configures. Litestream reads the database without pause, so it and the rclone gateway run
in a long-lived backup container that the replica stage adds beside the backup job. The replica
sends its objects to the gateway, which listens on that container's loopback and uses a crypt remote
that encrypts payloads and filenames before upload, so the provider never holds readable pages. The
crypt password and salt live in that container's secrets. A restore needs that configuration as well
as the objects.

Litestream reads the live database and its write-ahead log, so its container mounts the whole data
directory. Litestream never takes the
[writer lock](../../../architecture/core/database.md#the-single-writer) and never writes a
transaction. Its WAL checkpoints go through SQLite's own locks, which hold because both containers
run on one kernel. The replica stage's spike sets nixie's checkpoint settings beside it.

Litestream never replicates `keys.db`, because its retained history would keep deleted keys. Hourly
key snapshots alone would leave new encrypted items unrecoverable for up to an hour after host loss,
so the replica ships with the key snapshot trigger that [the recovery bound](#the-recovery-bound)
describes. The
[paired recovery spike](https://github.com/zgeoff/nixie/tree/e232631a587680970a5c8804455415e7f97140bc/docs/design/platform/spikes/paired-recovery/README.md)
restores new content once the matching key snapshot exists. The
[replica encryption spike](../../../../research/replica-encryption/README.md) tests the gateway
through process outages. Neither tests a cloud provider.

### The recovery bound

Once the replica ships, a restore after total host loss loses at most 5 minutes of encrypted
content. The replica keeps the data within seconds, so the key snapshot sets the bound: new content
restores only with the key that encrypts it.

A key change makes nixie stage a key set once 60 seconds pass with no further key change, and never
later than 5 minutes after the first unpublished key change. **Why:** the quiet wait turns a burst
of new memories into one snapshot, and the cap holds the bound while keys keep changing. The hourly
key set stays as a fallback.

The bound counts until the key set is published, not until it is staged, so the cap holds it only
while publication takes seconds. The
[paired recovery spike](https://github.com/zgeoff/nixie/tree/e232631a587680970a5c8804455415e7f97140bc/docs/design/platform/spikes/paired-recovery/README.md)
published a key set in under a second on a local backend, and
[GEO-273](https://linear.app/zgeoff/issue/GEO-273) measures a real backend. A slow upload or an
earlier set ahead in the sequence can push publication past the bound, so nixie sends a push when a
key change stays unpublished for more than 5 minutes. A triggered key set follows the same sequence
and publication rules as a scheduled one, and a forget's own key set never waits for the quiet
period.

## Restoring on a new host

A restore needs 3 things the lost host does not take: the restic repos, the deployment repo and your
recovery key. On a host set up as the [Compose recipe](../../../guides/compose.md) says:

1. Clone the deployment repo, and put the recovery key where the Compose file expects the host key.
2. Fetch the newest database snapshot and the key store snapshot that belongs with it, in one
   command of the backup job. It checks each against its restic snapshot, and refuses a database
   copy that holds records whose keys the key copy lacks. `<restore_directory>` is an empty folder
   on the data volume:

   ```bash
   docker compose run --rm --no-deps nixie-backup fetch --to <restore_directory>
   ```

3. Install them with nixie, which takes the writer lock and moves the copies into the data
   directory:

   ```bash
   docker compose run --rm --no-deps nixie restore
   ```

4. Start nixie with `docker compose up -d --wait`. Expect the client to become ready once impd
   answers, with nixie paused for your review.
5. Make a new host key, add it to the sops file with `sops updatekeys`, commit, and put the recovery
   key away.

On Kubernetes, the StatefulSet scales to 0, and a one-off pod on the same volume runs the backup
job's fetch and then nixie's restore. The backup job only fetches and checks. nixie alone replaces
the database, under the writer lock, while no other nixie runs.

A restored database is up to one interval older than the lost host, so an action may have run after
the backup. The next start after a restore
[pauses nixie](../../../architecture/core/pause.md#the-pause-after-a-restore) before any runner
starts. Task claims, scheduled task runs and new actions wait until you resume. The client shows
when the pause began, each task's state and the pending actions. **Why:** a task resumed at once
would repeat its last uncommitted step, and only you can check the outside world.

The monthly restore check is built, as
[the restore check](../../../architecture/deployment/backups.md#the-restore-check) describes. A push
notice on a failed check waits for [the push notifier](https://linear.app/zgeoff/issue/GEO-1812).
