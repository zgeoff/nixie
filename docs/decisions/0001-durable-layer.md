# 0001: nixie owns durable task execution

- Date: 2026-10-07
- Updated: 2026-10-09
- Decided by: Not recorded
- Status: decided

## Decision

nixie runs and recovers its own tasks. It uses the event log as the authoritative record of task
progress, approvals, and action outcomes. nixie keeps a copy of current task state that it can
rebuild from the log.

## Why

- nixie can recover a task and check its approvals and action outcomes in the same database.
- If current task state drifts, nixie can recover it from the recorded events.
- nixie can find tasks ready to run without reading their history.

## Rejected alternatives

| Option                                        | Why not                                                                                              |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Restate                                       | nixie would have to reconcile its event log with the Restate server's journal.                       |
| DBOS for TypeScript                           | nixie would have to keep workflow state in Postgres alongside its SQLite database (checked 2026-12). |
| Store task state only in task rows            | nixie could not rebuild task state from the log.                                                     |
| Rebuild task state from the log on every read | nixie would reread the task's history for every claim.                                               |
