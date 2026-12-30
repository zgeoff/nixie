# 0083: nixie takes no copy of the store before an upgrade

- Date: 2026-12-30
- Decided by: the user
- Status: decided

## Decision

nixie writes a backup and restores one, and the deployment decides when to use them. nixie takes no
copy of the store before an upgrade.

An upgrade is more than one transaction, and stays so. nixie commits the migrations, in more than
one step, and only then rebuilds what it derives from the log. A start that fails after any
migration is in leaves a store that the earlier release refuses. Going back then takes a backup made
before the upgrade.

## Why

- Backups are the deployment's job, as [decision 0013](0013-host-encrypted-backups.md) sets for
  schedules and storage.
- A copy beside the store takes as much room as the store, on the volume that the upgrade needs.

## Rejected alternatives

| Option                                                     | Why not                                                                     |
| ---------------------------------------------------------- | --------------------------------------------------------------------------- |
| copy the store before each upgrade                         | It duplicates the deployment's backups, and fills the store's volume.       |
| make the whole upgrade one transaction, then drop the copy | It changes how nixie opens a store, and a bad release still needs a backup. |
