# 0065: A cause is a list of subject references

- Date: 2026-12-17
- Updated: 2026-12-23
- Decided by: the user
- Status: decided

## Decision

An action's cause is a list of references to the subjects that led to it, such as a task, a task
run, a message or a thread. A task run's cause holds both the task's own subject, which stays the
same across its runs, and the task run. A [capability](../architecture/features.md) carries the
cause: whoever makes the capability sets it, as the threads service does for each step of a thread,
and narrowing a capability can add to it. An action never sets its cause from its input. Each
reference names a subject type that an installed feature or a core-tier package declares, and start
refuses an unknown type. A reference can repeat a type.

Rules match a cause by subject type, or by one subject, such as one task. Stopping a cause matches
its reference. In activity, you can open every reference in a cause.

## Why

- The kernel stores and matches causes without knowing what a task is, so the core tier names no
  feature.
- A rule can match task runs by their `tasks.run` cause.
- You can follow any action back to what led to it.

## Rejected alternatives

| Option                                     | Why not                                                                                                             |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| typed task and run ID fields in the kernel | The kernel would name the tasks feature, and each new kind of cause, such as a phone call, would change the kernel. |
| a map of keys with a feature prefix        | A map can't hold two references of one type, and its values aren't subjects that activity can open.                 |
