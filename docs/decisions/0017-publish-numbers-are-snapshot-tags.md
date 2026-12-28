# 0017: Store backup publish numbers in snapshot tags

- Date: 2026-11-13
- Decided by: the designer
- Status: decided

## Decision

The backup job counts up from the highest publish number it can read in the restic tags. When the
job writes both snapshots in one publish, it gives them the same number.

When you fetch a [managed backup](../architecture/platform/backups.md), the job selects the newest
keys. By default, exactly one data snapshot must match both their publish number and their copy ID.
If you name an older data snapshot, the job checks that the newest keys cover it.

See the original
[backup pairing rules](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/platform/backups.md#backup-pairs).

## Why

- After you restore, nixie can reuse a local backup set number. When the backup job can list both
  repositories, it uses new publish numbers to tell backups with the same set number apart.
- On a replacement host, you can fetch a backup pair without the local database or the original
  host's staging state.
- The backup job can keep the counter without changing nixie's database schema or the formats the
  job and nixie use for staged backups.

## Rejected alternatives

| Option                                                       | Why not                                                                                                   |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Store the publish number in the backup manifest or receipt   | After recording the receipt, nixie clears the staged set.                                                 |
| Store the publish number in the local database               | When you restore a backup, you replace the local database and can roll back the counter.                  |
| Keep a lower limit on the sequence and track gaps in staging | Before you publish from a replacement host, you would have to recover that limit and the history of gaps. |
| Pick both snapshots by hand using times and set numbers      | After a restore or interrupted publish, you could pick the wrong pair.                                    |
