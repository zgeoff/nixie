# 0013: Encrypt offsite backups on the host

- Date: 2026-10-10
- Updated: 2026-10-29
- Decided by: the owner
- Status: decided

## Decision

The built-in backup job encrypts offsite backups on the host before upload. The job runs separately
from nixie and holds the publishing credentials. nixie keeps the deployment key in its own process.

## Why

- Encrypting individual records leaves parts of the database readable. Encrypting the whole backup
  keeps those parts private from the storage provider.
- Keeping the publishing credentials out of nixie prevents direct changes to offsite copies from
  nixie's process.
- Someone who can retrieve a backup still needs the deployment key to read its encrypted records.

## Rejected alternatives

| Option                                          | Why not                                                 |
| ----------------------------------------------- | ------------------------------------------------------- |
| Encrypt backups at the storage provider         | The provider receives readable database pages.          |
| Publish backups from nixie using shared secrets | nixie would hold the publishing credentials.            |
| Publish backups from a sidecar in nixie's pod   | The credentials would stay for the life of nixie's pod. |
