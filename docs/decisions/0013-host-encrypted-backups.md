# 0013: The deployment schedules and stores backups

- Date: 2026-10-10
- Updated: 2026-12-28
- Decided by: the user
- Status: decided

## Decision

nixie [writes a consistent backup and restores one](../architecture/platform/backups.md). The
deployment schedules backups, encrypts them before they leave the host, stores them, deletes old
ones and tests restores. nixie holds no credentials for backup storage and reports nothing about
whether backups run.

## Why

- Schedulers and backup tools already handle schedules, offsite storage and retention, and a
  deployment often runs them for its other data.
- A backup is one folder that holds its own keys, so any tool can carry it.
- Encrypting only the records leaves parts of the database readable, so the whole backup needs
  encryption before it leaves the host.

## Rejected alternatives

| Option                                                                    | Why not                                                                                                                               |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| A backup job of nixie's own, with separate repositories for data and keys | It was the decision until 2026-12-28. nixie had to pair, rotate and check snapshots across two repositories, and a mistake lost keys. |
| The same job with one repository                                          | nixie would still own schedules, retention, storage credentials and health for a job that other tools do.                             |
| A scheduler inside nixie that writes backups to a local folder            | Someone still has to ship and delete the copies, and nixie would have to report on work it can't see.                                 |
| Encrypt backups at the storage provider                                   | The provider receives readable database pages.                                                                                        |
