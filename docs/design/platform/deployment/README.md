# Deployment design

The architecture docs in [`docs/architecture/deployment/`](../../../architecture/deployment/)
describe how nixie runs on a host: the server and its image, the configuration, Kubernetes, the
release pipeline and backups. This folder holds the deployment design that is still open.

- [Backup and restore](backup-and-restore.md) — the backup job, Restic snapshots, the key repo and
  forget, the offsite replica, and restoring on a new host
