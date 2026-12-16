# 0024: Task definition Undo is for the user

- Date: 2026-11-12
- Decided by: the user
- Status: decided

## Decision

Only you can use Undo on task definition changes from chat. The conversation agent can replace a
task definition version only if your rules allow the change and the agent can express that version.

## Why

- You can reverse the change yourself when
  [Undo is available](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/core/definitions.md#task-changes-from-the-conversation).
- If the agent could use Undo, someone could use instructions on a web page or in a message to trick
  it into restoring a task definition with tools you removed.

## Rejected alternatives

| Option                                     | Why not                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------ |
| Give the agent an Undo tool                | Someone could trick the agent into reversing a change you meant to keep. |
| Ask you to approve the agent's use of Undo | When Undo is available, you can use it directly.                         |
