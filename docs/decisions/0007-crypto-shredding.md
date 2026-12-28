# 0007: Forget a memory item by destroying its keys

- Date: 2026-10-08
- Updated: 2026-12-28
- Decided by: the user
- Status: decided

## Decision

nixie forgets a memory item by destroying the keys for all its versions. Forgetting a source the
item cites leaves the item readable. Model providers control any copies they retain.

With managed backups enabled, nixie withdraws staged copies and makes a fresh copy after a forget.
The [backup job](../architecture/platform/backups.md) removes old keys from storage once it
publishes their replacements. A copy you made by hand or fetched before the forget still opens with
your root key. [Replace those copies](../runbooks/backup-and-restore.md#after-a-forget) yourself.

A copy of the store keeps its keys in a second file. A restore over a live store joins the copy's
data with the live store's newer keys, so what was forgotten after the copy stays forgotten. With no
live store, a restore uses the supplied keys. Old keys can bring forgotten items back. Each restore
starts a new line of history. nixie refuses keys older than the data or from another line of history
because they could restore items you forgot or omit items you kept. On the first start after a
restore, nixie [erases content whose key is gone](../architecture/platform/event-log.md#key-ring)
and [holds work until you resume it](0079-a-restored-store-starts-held.md).

When you forget an item, you erase its own contents. Other records keep their words, as
[decision 0072](0072-forget-is-narrow.md) says. When an action result is older than `resultsKeptMs`,
nixie erases the result, each send outcome and each event that quotes the result. The standard
distribution sets that limit to a year. An old result in a
[damaged record](../architecture/platform/event-log.md#what-the-root-key-protects) stays until you
forget the record because only you may destroy it.

## Why

- With keys apart from the data, you can restore an older backup over a live store and get the rest
  of its data back, while what you forgot since stays unreadable.
- nixie can't reach a backup folder that you copied by hand, so it can't promise that a forget
  erases the text from every backup.
- Separate keys let you forget a source without losing a memory that cites it.

## Rejected alternatives

| Option                                       | Why not                                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Delete the memory row                        | A restore from an older backup brings the row back, even over a live store.                                   |
| Use one key per item                         | The original design allowed erasing evidence separately, which would require resealing the current text.      |
| Delete the backups made before a forget      | nixie can't reach a folder that you copied by hand, so a copy could remain after nixie reports the text gone. |
| Say that a forget erases the text everywhere | You can recover the item from an older backup, which still holds its old data and keys.                       |
