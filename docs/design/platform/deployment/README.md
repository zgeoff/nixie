# Deployment design

The architecture docs in [`docs/architecture/deployment/`](../../../architecture/deployment/)
describe how nixie runs on a host: the server and its image, the configuration, Kubernetes, the
release pipeline, and the backup job with its Restic snapshots. This folder holds the backup and
restore design, whose open parts are the offsite replica, the key publication on every key change,
the generation barrier that refuses a stale staged copy of the key store, and a push notice on a
failed backup or restore check.

- [The offsite replica](offsite-replica.md) — the Litestream replica, the recovery bound and the
  generation barrier
