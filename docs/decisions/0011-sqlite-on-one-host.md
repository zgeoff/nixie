# 0011: SQLite for application state on one host

- Date: 2026-10-09
- Decided by: the owner
- Status: decided

## Decision

nixie keeps its event log and application state in one SQLite database on one host.

## Why

- nixie can commit log records and the state they change in one transaction, as the
  [durable layer decision](0001-durable-layer.md) requires.
- The event log prototype test killed and paused workers and found zero double claims on either
  SQLite or Postgres (measured 2026-10).
- The prototype ran 50 transactions per second and synced each commit to disk. Median transaction
  times were 3.9 ms on SQLite and 3.5 ms on Postgres (measured 2026-10).

## Rejected alternatives

| Option                  | Why not                                            |
| ----------------------- | -------------------------------------------------- |
| Postgres from the start | The operator would run a separate database server. |
