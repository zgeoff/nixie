# 0064: Capabilities, not roles, decide reach

- Date: 2026-12-17
- Decided by: the user
- Status: decided

## Decision

A capability decides what an actor can reach, and it is the handle the actor acts through. The
kernel keeps each actor as an identity with no role. The distribution's capabilities table has one
row for each installed operation, and the row names who may ask for it: you, the conversation, a
task, the host command, sign-in, or the context a turn starts with. Each capability reaches one
column of the table, so a new power for you or for the model is a deliberate choice. A task reaches
only operations in the task column. The capability derived for a task can only narrow the reach of
the capability it came from, and stopping the task's cause revokes it.

## Why

- One place decides reach, so the policy never checks again what the capability settled.
- A new operation reaches the model only when its row in the table names the conversation or a task.
  [A feature from start to end](../architecture/features.md#a-feature-from-start-to-end) shows how
  to add a row.
- A task holds only the reach it needs, and loses it when it stops.

## Rejected alternatives

| Option                                                   | Why not                                                                  |
| -------------------------------------------------------- | ------------------------------------------------------------------------ |
| roles in the kernel, with the policy checking them again | Two places would decide reach, and they could disagree.                  |
| grant lists beside derived clients                       | The grant and the client that carries it are two things to keep in step. |
