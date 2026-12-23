# 0025: Directly started tasks need `memory: read` to open kept moments

- Date: 2026-11-17
- Decided by: the user
- Status: decided
- Not built yet: [Moments](../design/features/moments.md)

## Decision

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
