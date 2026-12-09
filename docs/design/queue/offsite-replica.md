# The offsite replica

- Decisions: [0013](../../decisions/0013-host-encrypted-backups.md),
  [0007](../../decisions/0007-crypto-shredding.md)
- **Work item:**
  [stream the database offsite with Litestream](https://linear.app/zgeoff/issue/GEO-2897)

With [backups](../../architecture/platform/backups.md) enabled, nixie schedules copies of both
databases regularly and after a forget. If you restore from offsite storage, you can lose writes
since the last published set. Add an offsite replica of `nixie.db` to cut replication lag to
seconds, a key snapshot trigger for key changes, and a generation barrier to stop stale key copies
from publishing during a forget.

Build the replica and key snapshot trigger together because the replica alone still relies on
scheduled copies of the keys to recover encrypted content. Build the barrier after them.

## The offsite replica

Use Litestream to replicate `nixie.db` offsite to the S3-compatible storage configured for the
deployment. Run Litestream and the rclone gateway in a long-lived backup container beside the backup
job. Send replica objects to the gateway over loopback and use a crypt remote to encrypt payloads
and filenames before upload, so the provider receives encrypted pages. Keep the crypt password and
salt in that container's secrets. Use matching crypt settings to restore from the replica.

Mount the whole data directory in the backup container because Litestream reads the live database
and its write-ahead log. Litestream never takes the
[writer lock](../../architecture/core/event-log.md#the-writer) or writes to nixie's tables. Run both
containers on one host with the data directory on a local filesystem so SQLite's locks can
coordinate checkpoints. Use the replica stage's spike to choose nixie's checkpoint settings for
running alongside Litestream.

Keep `keys.db` out of the replica because Litestream would retain deleted keys in its history. With
scheduled key snapshots alone, you can lose access to encrypted items after host loss if their keys
have yet to reach offsite storage, so ship the replica with the
[key snapshot trigger](#the-recovery-bound). You can restore new content once the matching key
snapshot exists, as shown in the
[paired recovery spike](https://github.com/zgeoff/nixie/blob/e232631a587680970a5c8804455415e7f97140bc/docs/design/platform/spikes/paired-recovery/README.md).
The gateway test in the [replica encryption spike](../../../research/replica-encryption/README.md)
included process outages. Neither test covered a cloud provider.

### The recovery bound

After total host loss, aim to lose no more than 5 minutes of encrypted content. Recovery requires
both the data and its key to reach offsite storage.

Wait for 60 seconds with no further key changes before staging a key set so nixie can group nearby
changes into one snapshot. Stage the set within 5 minutes of the first unpublished key change even
if keys keep changing. Keep the scheduled key set as a fallback.

Count publication time toward the recovery bound. Publishing a key set took under a second on a
local backend in the
[paired recovery spike](https://github.com/zgeoff/nixie/blob/e232631a587680970a5c8804455415e7f97140bc/docs/design/platform/spikes/paired-recovery/README.md),
excluding repository setup and snapshot copy time. Measure publication time on a real backend in the
[offsite replica spike](https://linear.app/zgeoff/issue/GEO-273). A slow upload or an earlier set
can delay publication past the bound. Send a push notification when a key change stays unpublished
for more than 5 minutes. Apply the scheduled sets' sequence and publication rules to triggered sets.
Let nixie request staging for a forget without waiting for the quiet period.

## The generation barrier

Add a generation barrier that rejects stale staged copies even after the backup job's last floor
check.

With backups enabled, nixie can publish keys during a forget. Nixie records a floor when an erasure
finishes, and the job
[skips stale sets or tries to remove their snapshots](../../architecture/platform/backups.md#data-and-key-repositories).
If an erasure finishes after the last floor check, the job can still publish deleted keys, and nixie
[keeps backup erasure pending](../../architecture/core/forgetting.md#forgetting-and-backups) until
it records a successful receipt for a set that covers the forget.
