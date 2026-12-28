# 0007: Forget a memory item by destroying its keys

- Date: 2026-10-08
- Updated: 2026-12-23
- Decided by: the user
- Status: decided

## Decision

nixie forgets a memory item by destroying its entire family of encryption keys. When nixie purges
evidence from a forgotten source, it can keep the memory item's current text readable. Model
providers control any copies they retain.

A forget erases the text from the live store only. A backup made before the forget keeps the text
and its keys, and opens with the root key, until you delete that backup. nixie never deletes your
backups. The web client says so in each of its forget confirmations, and
[the backup runbook](../runbooks/backup-and-restore.md#after-a-forget) says how to replace older
backups.

A copy of the store keeps its keys in a second file. A restore over a live store joins the copy's
data with the live store's newer keys, so what was forgotten after the copy stays forgotten. With no
live store, a restore uses the copy's own keys, and what was forgotten since comes back. Each
restore starts a new line of history. A restore refuses keys older than the data, and keys from
another line, because those keys hold what another history kept or forgot.
[The event log](../architecture/platform/event-log.md#key-ring) says how the first start after a
restore erases content whose key is gone, and [decision 0079](0079-a-restored-store-starts-held.md)
says what else that start does.

Forget is narrow. It erases the item, the data derived from it, and the summaries and tool results
of actions that read it. It never chases text the model wrote, as
[decision 0072](0072-forget-is-narrow.md) says. Without a forget, nixie erases what an action
returned once it is older than `resultsKeptMs`, a year in the standard distribution, with each send
outcome and each event that quotes it. nixie leaves a
[damaged record](../architecture/platform/event-log.md#what-the-root-key-protects) as it is, because
only you may destroy one. An old result in a damaged record stays until you forget it.

## Why

- With keys apart from the data, you can restore an older backup over a live store and get the rest
  of its data back, while what you forgot since stays unreadable.
- nixie can't reach a backup folder that you copied by hand, so it can't promise that a forget
  erases the text from every backup.
- With separate keys, nixie can erase older versions and evidence while keeping current text
  readable.

## Rejected alternatives

| Option                                       | Why not                                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Delete the memory row                        | A restore from an older backup brings the row back, even over a live store.                                   |
| Use one key per item                         | nixie must reseal current text before deleting a shared key.                                                  |
| Delete the backups made before a forget      | nixie can't reach a folder that you copied by hand, so a copy could remain after nixie reports the text gone. |
| Say that a forget erases the text everywhere | You can recover the item from an older backup, which still holds its old data and keys.                       |
