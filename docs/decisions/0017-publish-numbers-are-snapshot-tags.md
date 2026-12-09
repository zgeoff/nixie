# 0017: Store backup publish numbers in snapshot tags

- Date: 2026-11-13
- Decided by: an agent, with the design owner's approval
- Status: decided

## Decision

The backup job counts up from the highest publish number it can read in the restic tags. When the
job writes both snapshots in one publish, it gives them the same number. By default, nixie requires
a unique match by publish number when you fetch a numbered pair. If you name an older data snapshot,
nixie checks whether the keys cover it.

See the [backup pairing rules](../architecture/platform/backups.md#backup-pairs).

## Why

- After you restore, nixie can reuse a local backup set number. When the backup job can list both
  repositories, it uses new publish numbers to tell backups with the same set number apart.
- On a replacement host, you can fetch a backup pair without the local database or the original
  host's staging state.
- The backup job can keep the counter without changing nixie's database schema or the formats the
  job and nixie use for staged backups.

## Rejected alternatives

| Option                                                                 | Why not                                                                                                       |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Store the publish number in the backup manifest or receipt             | After recording the receipt, nixie clears the staged set.                                                     |
| Store the publish number in the local database                         | When you restore a backup, you replace the local database and can roll back the counter.                      |
| Keep a lower limit on the sequence and track gaps in staging           | Before you publish from a replacement host, you would have to recover that limit and the history of gaps.     |
| Give each set a random ID and record in nixie how the sets are related | You could match snapshots by ID. To recover the publish order without timestamps, you would need that record. |
| Pick both snapshots by hand using times and set numbers                | After a restore or interrupted publish, you could pick the wrong pair.                                        |
