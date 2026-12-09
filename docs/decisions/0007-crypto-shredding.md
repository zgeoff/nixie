# 0007: Forget a memory item by destroying its keys

- Date: 2026-10-08
- Updated: 2026-11-22
- Decided by: Not recorded
- Status: decided

## Decision

nixie forgets a memory item by destroying its entire family of encryption keys. When nixie purges
evidence from a forgotten source, it can keep the memory item's current text readable. nixie reports
local erasure and erasure from its configured backups separately. Model providers control any copies
they retain.

## Why

- nixie can make forgotten content unreadable in older backups without discarding the rest of the
  backed-up data.
- A restore can recover forgotten text while a backup still holds its keys. nixie reports backup
  erasure complete only after removing those keys from its configured backups.
- With separate keys, nixie can erase older versions and evidence while keeping current text
  readable.

## Rejected alternatives

| Option                                                   | Why not                                                                       |
| -------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Delete the memory row                                    | Older backups keep the item readable until they expire.                       |
| Use one key per item                                     | Deleting that key would also erase the current text during an evidence purge. |
| Report one completion state for local and backup erasure | The single state hides local completion while backup erasure is pending.      |
| Report all erasure complete when local erasure finishes  | A restore can still recover the item from older backups.                      |
| Keep immutable or unmanaged versions of key backups      | nixie cannot remove every recoverable copy of a deleted key.                  |
