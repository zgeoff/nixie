# 0081: Agents work in ordinary threads, without tasks

- Date: 2026-12-28
- Updated: 2026-12-29
- Decided by: the user
- Status: decided

## Decision

Build nixie without tasks. An agent works in ordinary threads by answering messages, using its
tools, setting reminders and scheduling new threads. A reminder brings a note to an existing thread.
A scheduled thread opens fresh each time, with its opening message. A thread works the same way
whoever or whatever opened it. Until that design is built, nixie still runs
[tasks](../architecture/assistant/tasks.md).

An agent keeps one continuing context in each thread where it takes part. It has its own identity,
tools and rules, which stay the same in every thread. An upgrade never widens older work. An action
keeps the limits recorded on it, and nixie holds other work whose narrower limits it can't keep.

An agent tells another thread something by sending an ordinary message there. Nixie never returns a
result to another thread and never decides that a piece of work is finished. An agent with a read
tool can look up any ordinary thread. Neither reading nor receiving a message grants a right to act.
[Capabilities](0064-capabilities-decide-reach.md) still decide that.

The [design](../design/work-in-a-thread.md) holds the contracts. The user settled `threads.schedule`
for opening a fresh thread each time and `reminders.set` for a note to an existing thread. The
design's other names, defaults and signatures are proposals.

## Why

- The user can enter any thread and talk before, during and after an action, with one agent that
  remembers all of it.
- A waiting approval belongs to its action, so chat can continue without a second worker.
- Nixie can tell that it delivered a reminder. It can't tell that the user's goal is met.
- An agent's tools already decide what it can do. A second set of limits for each piece of work
  would be one more thing for the user to manage.

## Rejected alternatives

| Option                                                       | Why not                                                                                                    |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Give each piece of work its own assignment, limits and inbox | Nixie has to route each message, detect completion and start a successor before the user can keep talking. |
| Return each result to the agent that asked                   | Needs destinations, wakes and waits. An agent can send a message or read the other thread.                 |
| Run scheduled work through a separate scheduler              | The timers behind reminders already handle recurrence, time zones and missed times.                        |
| Let a reminder without a thread open a fresh one             | A missing thread ID would decide where work happens. Two separate calls state it.                          |
| Let only participants read a thread                          | The same agent couldn't look up what it did elsewhere.                                                     |
| Give independent reviews a separate blind mode               | A fresh thread and a plain brief already start a review without the earlier discussion.                    |
