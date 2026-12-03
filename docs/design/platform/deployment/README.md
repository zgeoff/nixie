# Deployment design

The architecture docs in [`docs/architecture/deployment/`](../../../architecture/deployment/)
describe how nixie runs on a host: the server and its image, the configuration, Kubernetes, the
release pipeline, and the backup job with its Restic snapshots. This folder holds the offsite
replica design: the replica, the key publication on every key change, and the generation barrier
that refuses a stale staged copy of the key store.

- [The offsite replica](offsite-replica.md) — the Litestream replica, the recovery bound and the
  generation barrier
