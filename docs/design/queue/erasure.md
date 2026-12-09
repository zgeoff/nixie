# Forget a vault entry from a record

- **Status:** agreed
- **Related work:** [locked vault entries](https://linear.app/zgeoff/issue/GEO-2814)

You can start a vault entry forget from a record that identifies the entry. Extend the
[vault entry forget](../../architecture/connectors/credentials.md#vault-entries) to remove the
entry's page dumps through
[the erasure runner](../../architecture/core/forgetting.md#the-erasure-runner).

## Contracts

- If you start a forget from a vault record, resolve the entry by its ID and apply the same passkey
  check as a forget started from that entry in the vault. If the record identifies a group without
  an entry, refuse the entry forget.
- When you forget a vault entry, remove the page dumps tied to that entry's failed fills, whether
  the entry is locked or unlocked. Leave dumps tied to other entries in place.
