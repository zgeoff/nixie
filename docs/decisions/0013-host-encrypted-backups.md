# 0013: Encrypt offsite backups on the host

- Date: 2026-10-10
- Updated: 2026-12-28
- Decided by: the user
- Status: decided

## Decision

The built-in backup job encrypts offsite backups on the host before upload. The job runs separately
from the server and holds the publishing credentials. The server keeps the root key. The job sends
data and record keys to [separate repositories](../architecture/platform/backups.md) so existing
installations can keep their repositories and credentials. Under
[decision 0072](0072-forget-is-narrow.md), the job retains each new pair until rotation removes the
data or you delete the backup.

## Why

- If you encrypt only individual records, the storage provider can read parts of the database.
  Encrypting the whole backup keeps those parts private.
- nixie has no publishing credentials, which limits what its process can change directly in offsite
  storage.
- After decrypting a backup, you still need the root key to unwrap record keys.

## Rejected alternatives

| Option                                             | Why not                                                    |
| -------------------------------------------------- | ---------------------------------------------------------- |
| Encrypt backups at the storage provider            | The provider receives readable database pages.             |
| Publish backups from nixie using shared secrets    | nixie would hold the publishing credentials.               |
| Publish from a long-running sidecar in nixie's pod | The pod would hold publishing credentials between backups. |
