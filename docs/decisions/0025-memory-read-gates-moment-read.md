# 0025: Tasks need memory to open kept moments

- Date: 2026-11-17
- Updated: 2026-12-28
- Decided by: the user
- Status: decided

## Outcome

Every task still needs memory to open a kept moment, however the task starts. Memory is now a
setting that is on or off, in place of v1's `memory: read`. If you give the task a list of tools,
name the moment read tool in it too. nixie refuses to create a task without memory whose list names
that tool. The tool still opens a moment from another thread for a task that can't read the log.

## Decision at the time

Give a directly started task `memory: read` and its starter's moment read tool to open kept moments.
The tool opens moments on their original threads regardless of the task's log grant.

## Why

- A task can follow a memory item's link to an active moment for context.
- A task can read a kept moment without access to the rest of its thread.

See
[Moments and expiry](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/core/memory.md#moments-and-expiry).

## Rejected alternatives

| Option                                       | Why not                                                           |
| -------------------------------------------- | ----------------------------------------------------------------- |
| Base access to kept moments on the log grant | A task with only memory access would lose access to kept moments. |
| Read kept moments only on the task's thread  | The moment read tool would stop opening conversation moments.     |
