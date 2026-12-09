# 0011: SQLite for application state on one host

- Date: 2026-10-09
- Decided by: the owner
- Status: decided

## Decision

nixie keeps the event log, task state, approvals, action queue, and memory records in one SQLite
database on one host.

## Why

- nixie can commit log records and task state in one transaction for
  [durable task execution](0001-durable-layer.md).
- In October 2026, the testers killed and paused prototype workers while claims were locked. They
  found no duplicate claims on either SQLite or Postgres.
- In October 2026, the prototype ran 50 transactions per second and synced commits to disk. Median
  transaction times were 3.9 ms for SQLite on the main thread and 3.5 ms for Postgres.

## Rejected alternatives

| Option                  | Why not                                            |
| ----------------------- | -------------------------------------------------- |
| Postgres from the start | The operator would run a separate database server. |
