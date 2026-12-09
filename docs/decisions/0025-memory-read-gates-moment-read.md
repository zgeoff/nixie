# 0025: Directly started tasks need `memory: read` to open kept moments

- Date: 2026-11-22
- Decided by: Not recorded
- Status: decided

## Decision

A task started directly needs `memory: read` to open a kept moment. The task reads the moment on the
thread where nixie kept it, regardless of the task's log grant.

## Why

- A task can follow a remembered fact back to the moment that gives it context.
- A task can read a kept moment without access to the rest of its thread.

## Rejected alternatives

| Option                                       | Why not                                                         |
| -------------------------------------------- | --------------------------------------------------------------- |
| Base access to kept moments on the log grant | A task with log access alone would gain access to kept moments. |
| Read kept moments only on the task's thread  | A task would lose access to moments kept in the conversation.   |
