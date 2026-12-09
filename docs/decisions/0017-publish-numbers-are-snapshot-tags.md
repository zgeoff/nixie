# 0017: Store backup publish numbers in snapshot tags

- Date: 2026-11-13
- Decided by: an agent, with the design owner's approval
- Status: decided

## Decision

The backup job assigns publish numbers from the snapshot tags in the restic repositories. It gives
the key and data snapshots from one publish the same number. When fetching numbered backups, nixie
uses the tags to determine which data snapshots the newest key snapshot covers.

## Why

- After a restore, nixie can reuse a local backup set number. Publish numbers distinguish backups
  that share a set number.
- On a replacement host, you can fetch a backup pair without the local database or the original
  host's staging state.
- The backup job can keep the counter without changing nixie's database schema or the formats it
  shares with nixie for staged backups.

## Rejected alternatives

| Option                                                     | Why not                                                                                        |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Store the publish number in the backup manifest or receipt | If you lose the host, you lose access to both files.                                           |
| Store the publish number in the local database             | A restore replaces the database and can roll back the counter.                                 |
| Keep a sequence floor and track gaps in staging            | You would have to recover the floor and gap history before publishing from a replacement host. |
| Give each set a random ID and store its lineage in nixie   | You could match the snapshots by ID. You would still need the lineage to order older backups.  |
| Pick both snapshots by hand using times and set numbers    | After a restore or interrupted publish, you could pick the wrong pair.                         |
