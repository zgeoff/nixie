# 0007: Forget a memory item by destroying its keys

- Date: 2026-10-08
- Updated: 2026-12-20
- Decided by: the user
- Status: decided

## Decision

nixie forgets a memory item by destroying its entire family of encryption keys. When nixie purges
evidence from a forgotten source, it can keep the memory item's current text readable. nixie reports
local erasure and erasure from its configured backups separately. Model providers control any copies
they retain.

A copy of the store keeps its keys in a second file. A restore joins the copy's data with the newest
keys, so what was forgotten after the copy stays forgotten. Each restore starts a new line of
history. A restore refuses keys older than the data, and keys from another line, because those keys
hold what another history kept or forgot. [The event log](../architecture/event-log.md#key-ring)
says how the first start after a restore erases content whose key is gone, and
[decision 0079](0079-a-restored-store-starts-held.md) says what else that start does.

Forget is narrow. It erases the item, the data derived from it, and the summaries and tool results
of actions that read it. It never chases text the model wrote, as
[decision 0072](0072-forget-is-narrow.md) says. Without a forget, nixie erases what an action
returned once it is older than `resultsKeptMs`, a year in the standard distribution, with each send
outcome and each event that quotes it.

See
[how nixie forgets content](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/core/forgetting.md).

## Why

- nixie can make forgotten content unreadable in older backups without discarding the rest of the
  backed-up data.
- With backups on, nixie backs up the state after local erasure and prunes old copies of the deleted
  keys before it reports backup erasure complete for those keys.
- With separate keys, nixie can erase older versions and evidence while keeping current text
  readable.

## Rejected alternatives

| Option                                                   | Why not                                                                        |
| -------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Delete the memory row                                    | The item stays readable in backups that retain its data and keys.              |
| Use one key per item                                     | nixie must reseal current text before deleting a shared key.                   |
| Report one completion state for local and backup erasure | You can't tell that local erasure is complete while backup erasure is pending. |
| Report all erasure complete when local erasure finishes  | You can recover the item from a backup that still holds its old data and keys. |
| Keep immutable or unmanaged versions of key backups      | Copies of deleted keys can remain in backups that the backup job can't prune.  |
