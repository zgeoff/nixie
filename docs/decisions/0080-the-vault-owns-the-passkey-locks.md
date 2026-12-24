# 0080: The vault owns the passkey locks, and secrets knows only that a value is sealed

- Date: 2026-12-17
- Updated: 2026-12-24
- Decided by: the user
- Status: decided

## Decision

The vault is a feature on top of the secrets service. Secrets stores bytes and never knows about
passkeys. The vault keeps the key pair, the passkey copies, the recovery code and the key of each
lock, with their tables, workers, operations and page. Secrets knows only that a value is sealed,
and whom to ask to open it for one action.

An app that leaves the vault out has no table, worker, operation or page of a lock. No core package
holds locks for a second feature.

The [design of the vault's locks](../design/features/vault-locks.md) holds the contract between the
two.

## Why

- Secrets serves every feature, and an app can have no vault.
- A core service that knows of passkeys must change with each way to open a value.
- Secrets still opens every value and checks where it goes, so there stays one place to check where
  a value goes.

## Rejected alternatives

| Option                               | Why not                                                                  |
| ------------------------------------ | ------------------------------------------------------------------------ |
| the locks inside the secrets service | An app with no vault carried the tables, the workers and a page of them. |
| a core package for locks             | Only the vault locks anything.                                           |
