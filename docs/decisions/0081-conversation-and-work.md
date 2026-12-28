# 0081: A conversation can outlive the work in it

- Date: 2026-12-28
- Decided by: the user
- Status: decided

## Decision

Keep the conversation people read separate from the work that produces its replies. Keep that
distinction even with one person, one agent and one conversation.

The same agent can talk and do scheduled work in one conversation under different limits. Changing
who answers the next message never transfers an outstanding action, its permissions or its result.
Choosing where to send a report grants no access to the work behind it. The
[capability for each assignment](0064-capabilities-decide-reach.md) limits what the agent can do.

## Why

A scheduled check can wait for approval while the user keeps talking. The user can stop that check
without losing the conversation or cancelling the schedule. The agent answering a new question needs
neither the check's restrictions nor its private results.

## Rejected alternatives

| Option                                         | Why not                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------------------ |
| Give the conversation one active assignment    | An unrelated question inherits the waiting assignment's limits or has to wait. |
| Give each agent one execution per conversation | The same agent can have two independent assignments there.                     |
