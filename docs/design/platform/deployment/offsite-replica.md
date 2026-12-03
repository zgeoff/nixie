# The offsite replica

- Decisions: [0013](../../../decisions/0013-host-encrypted-backups.md),
  [0007](../../../decisions/0007-crypto-shredding.md)
- **Work item:**
  [stream the database offsite with Litestream](https://linear.app/zgeoff/issue/GEO-2897)

nixie's [backups](../../../architecture/deployment/backups.md) copy both databases on an interval,
so a failed disk loses the writes since the last published set. Add an offsite replica of `nixie.db`
that keeps the data within seconds, a key snapshot that follows each key change, and a generation
barrier that lets key publication and forget run at once.

To build the replica stage of the work item, build the replica and the key snapshot trigger
together, because the replica alone gives no recovery bound. Build the barrier after them.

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
[writer lock](../../../architecture/core/database.md#the-single-writer) and never writes nixie's
tables: the only transaction it opens writes its own `_litestream_lock` table, and it rolls that
back. Its WAL checkpoints go through SQLite's own locks, which hold because both containers run on
one kernel. The replica stage's spike sets nixie's checkpoint settings beside it.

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

## The generation barrier

A later stage adds a generation barrier that rejects stale staged copies, so key publication and
forget run concurrently.

Key publication and forget already overlap. A finished erasure writes a floor, and the job withdraws
a set at or below it at each floor read, as
[staging a set](../../../architecture/deployment/backups.md#staging-a-set) describes. A set whose
last floor read came before the erasure finished still publishes with the deleted keys, and the
forget waits for a later set, as
[a forget's backup state](../../../architecture/deployment/backups.md#a-forgets-backup-state) sets
out. The barrier closes that gap.
