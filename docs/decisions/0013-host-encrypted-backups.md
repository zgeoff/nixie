# 0013: Encrypt offsite backups on the host

- Date: 2026-10-10
- Updated: 2026-10-29
- Decided by: the user
- Status: decided

## Decision

The built-in backup job encrypts offsite backups on the host before upload. The job runs separately
from nixie and holds the publishing credentials. nixie does not pass the deployment key to the job.

See
[how backups and restores work](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/platform/backups.md).

## Why

- If you encrypt only individual records, the storage provider can read parts of the database.
  Encrypting the whole backup keeps those parts private.
- nixie has no publishing credentials, which limits what its process can change directly in offsite
  storage.
- After decrypting a backup, you still need the deployment key to unwrap record keys.

## Rejected alternatives

| Option                                             | Why not                                                    |
| -------------------------------------------------- | ---------------------------------------------------------- |
| Encrypt backups at the storage provider            | The provider receives readable database pages.             |
| Publish backups from nixie using shared secrets    | nixie would hold the publishing credentials.               |
| Publish from a long-running sidecar in nixie's pod | The pod would hold publishing credentials between backups. |
