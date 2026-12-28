# 0064: Capabilities, not roles, decide reach

- Date: 2026-12-17
- Decided by: the user
- Status: decided

## Decision

An actor acts through its capability and reaches only what that capability reaches. The kernel keeps
each actor as an identity with no role. The distribution gives each operation it installs at startup
a row in its capabilities table. Each row names the callers who can ask for that operation. For
operations a feature brings in later, such as tools from a connected server, the distribution
chooses callers for the feature as a whole.

The capability derived for a task can only narrow the reach of the capability it came from, and
stopping the task's cause revokes the task's capability.

## Why

- One place decides reach, so the policy never checks again what the capability settled.
- The model gets access only when the distribution names its caller. Find how to add a row in
  [Add a feature](../runbooks/add-a-feature.md).
- A task holds only the reach it needs, and loses it when it stops.

## Rejected alternatives

| Option                                                   | Why not                                                                  |
| -------------------------------------------------------- | ------------------------------------------------------------------------ |
| roles in the kernel, with the policy checking them again | Two places would decide reach, and they could disagree.                  |
| grant lists beside derived clients                       | The grant and the client that carries it are two things to keep in step. |
