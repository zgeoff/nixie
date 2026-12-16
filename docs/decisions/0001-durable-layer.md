# 0001: nixie owns durable task execution

- Date: 2026-10-07
- Updated: 2026-10-09
- Decided by: the user
- Status: decided

## Decision

nixie runs and recovers its own tasks. The event log is the authoritative record of task progress,
approvals, and recorded action outcomes. nixie can rebuild its copy of task progress and control
state from the log.

See
[task claims and recovery](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/core/tasks.md#claims-and-leases).

## Why

- nixie can recover task progress and check approvals and recorded outcomes in the same database.
- nixie can rebuild its copy of task state from the log if the copy drifts.
- nixie can find tasks ready to run without replaying their history.

## Rejected alternatives

| Option                                | Why not                                                                                     |
| ------------------------------------- | ------------------------------------------------------------------------------------------- |
| Restate                               | nixie would have to reconcile its event log with the Restate server's journal.              |
| DBOS for TypeScript                   | nixie would need a separate database for workflow state alongside SQLite (checked 2026-12). |
| Store task progress only in task rows | nixie could not rebuild task progress from the log.                                         |
| Replay the log to read task progress  | nixie would rebuild progress to check whether it can claim a task.                          |
