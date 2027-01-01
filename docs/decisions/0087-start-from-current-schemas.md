# 0087: Start from current schemas

- Date: 2027-01-01
- Decided by: the user
- Status: decided

## Decision

For this pre-1.0 change, start new installations from current schemas. Transfer the existing
installation once on a stopped copy. Make a single exception to the rule that released migrations
stay unchanged. Each package starts with its current tables. After this change, append new
migrations and keep [migrating stored events](0085-old-events-are-migrated.md).

Preserve setup, sign-in, connections, grants, records, files and work in progress. List any history
that has no current equivalent and leave it in the original. The user can no longer read or erase
those records through the new installation. Stop the offline conversion on any unresolved work or
reference, including a private instruction still waiting for delivery.

Prove the conversion, restart, replay, backup restore and rollback on disposable copies before the
change ships. Keep the original installation and its release intact. Refuse incompatible stores and
backups before changing the database, files or keys. See
[backup and recovery](../architecture/platform/backups.md#upgrades).

## Why

Starting a new installation took it through schemas for work the user can no longer start. The
checks and readers for those formats also made current features depend on retired ones.

## Rejected alternatives

| Option                                          | Why not                                                                      |
| ----------------------------------------------- | ---------------------------------------------------------------------------- |
| Start the existing installation empty           | The user would lose their setup and work.                                    |
| Keep upgrading from every old format at startup | Every distribution would carry readers and tests for a transfer needed once. |
