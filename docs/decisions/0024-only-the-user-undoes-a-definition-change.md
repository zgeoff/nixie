# 0024: Only the user undoes a definition change

- Date: 2026-11-22
- Decided by: Not recorded
- Status: decided

## Decision

Only you can undo a change to a task definition. The conversation agent can edit task definitions
within your rules.

## Why

- You can recover from a mistaken edit without relying on the agent that made it.
- If the agent could undo changes, someone could use instructions on a web page or in a message to
  trick the agent into restoring a task definition that includes tools you removed.

## Rejected alternatives

| Option                               | Why not                                                    |
| ------------------------------------ | ---------------------------------------------------------- |
| Give the agent an Undo tool          | A misled agent could reverse a change you meant to keep.   |
| Ask you to approve undo by the agent | You can undo the change yourself without an approval step. |
