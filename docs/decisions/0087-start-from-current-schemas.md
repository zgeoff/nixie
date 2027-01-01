# 0087: Start from current schemas

- Date: 2027-01-01
- Decided by: the user
- Status: decided

## Decision

Start new installations with each package's current tables. Transfer the existing installation once
by converting a stopped copy. Replace released migrations once, before 1.0. After this change, leave
released migrations unchanged, append new ones and keep
[migrating stored events](0085-old-events-are-migrated.md).

Preserve setup, sign-in, connections, grants, records, files and work in progress. List the history
that has no current equivalent and keep it in the original installation. The new installation cannot
read or erase those records. Stop the offline conversion if any work or reference remains
unresolved, including a private instruction still waiting for delivery.

Verify the conversion, restart, replay, backup restore and rollback on disposable copies before the
change ships. Keep the original installation and its release intact. Refuse incompatible stores and
backups before changing the database, files or keys. See
[backup and recovery](../architecture/platform/backups.md#upgrades).

## Why

To start a new installation, nixie had to apply migrations for workflows it had retired. Current
features still depended on the checks and readers for those formats.

## Rejected alternatives

| Option                                          | Why not                                                                      |
| ----------------------------------------------- | ---------------------------------------------------------------------------- |
| Start the existing installation empty           | The user would lose their setup and work.                                    |
| Keep upgrading from every old format at startup | Every distribution would carry readers and tests for a transfer needed once. |
