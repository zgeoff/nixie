# Forget a vault entry from a record

- **Status:** agreed
- **Related work:** [locked vault entries](https://linear.app/zgeoff/issue/GEO-2814)

You can [forget a vault entry](../../architecture/connectors/credentials.md#vault-entries) from a
record that identifies it. Reuse the cleanup for page dumps from forgotten failed-fill records when
nixie forgets an entry through
[the erasure runner](../../architecture/core/forgetting.md#the-erasure-runner).

## Contracts

- When you ask to forget an entry from a vault record, nixie looks up the entry by its ID and
  applies the same passkey check as when you forget the entry from the vault. If the record
  identifies only a group, nixie rejects the request to forget the entry.
- When nixie forgets a vault entry, remove the page dumps tied to that entry's failed fills, whether
  the entry is locked or unlocked. Leave dumps tied to other entries in place.
