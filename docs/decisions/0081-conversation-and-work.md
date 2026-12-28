# 0081: A conversation can outlive the work in it

- Date: 2026-12-28
- Decided by: the user
- Status: decided

## Decision

Keep the conversation people read separate from the work that produces its replies. Keep that
distinction even with one person, one agent and one conversation.

The same agent can talk and do scheduled work in one conversation under different limits. Changing
who answers the next message never transfers an outstanding action, its permissions or its result.
Writing to another thread changes no permission. The
[capability for each assignment](0064-capabilities-decide-reach.md) limits what the agent can do.

A thread is a context boundary, and an agent is an identity. An agent automatically gets only the
messages that it sent or received in its own thread, including results returned to it. An agent with
a read tool can deliberately read any ordinary thread, whoever started it or worked there. Reading
grants no right to act.

In the initial build, an agent tells another thread something by sending an ordinary message there.
The agent decides whether to send one, and everyone in that thread can read it. Nixie has no
separate report, never publishes a final reply in another thread and has no setting that hides an
agent's reply from other agents. The agent that asked for the work can still
[receive its result](../design/work-in-a-thread/continuity.md#contracts).

## Why

A scheduled check can wait for approval while the user keeps talking. The user can stop that check
without losing the conversation or cancelling the schedule. The agent answering a new question works
without the check's restrictions, and can look up the check when the answer depends on it.

The tools an agent holds already decide what it can do. A second set of reading rules for each
thread would make the user manage access, and would leave an agent unable to recall its own work.

## Rejected alternatives

| Option                                                          | Why not                                                                                               |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Give the conversation one active assignment                     | An unrelated question inherits the waiting assignment's limits or has to wait.                        |
| Give each agent one execution per conversation                  | The same agent can have two independent assignments there.                                            |
| Let only participants or the work that started a thread read it | The same agent cannot look up what it did elsewhere.                                                  |
| Give independent reviews a separate blind mode                  | A fresh thread and a plain brief already start a review without the earlier discussion.               |
| Publish a final reply to a chosen thread or to the user alone   | Needs a destination, an audience and private reading rules. The initial build uses ordinary messages. |
