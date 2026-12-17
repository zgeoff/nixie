# 0064: Capabilities, not roles, decide reach

- Date: 2026-12-17
- Decided by: the user
- Status: decided

## Decision

A capability decides what an actor can reach, and it is the handle the actor acts through. The
kernel keeps each actor as an identity with no role. Your capability reaches every operation except
a short list the distribution keeps for the host. The assistant's capability is an explicit list, so
a new power for the model is a deliberate choice. A capability derived for a task can only narrow
the reach of the capability it came from, and stopping the task's cause revokes it.

## Why

- One place decides reach, so the policy never checks again what the capability settled.
- A new operation reaches the model only when the distribution adds it to the assistant's list.
- A task holds only the reach it needs, and loses it when it stops.

## Rejected alternatives

| Option                                                   | Why not                                                                  |
| -------------------------------------------------------- | ------------------------------------------------------------------------ |
| roles in the kernel, with the policy checking them again | Two places would decide reach, and they could disagree.                  |
| grant lists beside derived clients                       | The grant and the client that carries it are two things to keep in step. |
