# Threads, triggers and timers

A thread is a line of work with its own messages. In an ordinary thread, nixie gives each
participant an inbox with its own inputs and reading position. The agent uses that inbox for as long
as it takes part, whether a message or an action result wakes it. A message can wake the agent or
wait for its next turn. Several messages can reach the agent in one turn.

```mermaid
flowchart LR
    Timer[Timer] -->|Due| Feature[Feature]
    Source[Outside event] --> Feature
    Feature -->|Trigger| Wait[Matching waits]
    Wait -->|Delivery| Thread[Thread]
    Thread -->|Ready for work| Runner[Runner]
    Runner -->|Read and reply| Thread
```

A trigger is something nixie can report, such as the arrival of [mail](../connections/mail.md). A
wait describes which news a thread wants. The runner is the part of nixie that picks up work on a
thread. Depending on the thread, it can start an [assistant turn](agent.md) or continue a
[script](scripts.md).

## Which news wakes the thread

Suppose a task waits both for mail from a shop and for a reply to an order enquiry. One email can
match both waits. The thread hears about the email once, at the earliest time either wait allows.
Other news can arrive before the assistant starts work and join the same wake-up.

A wait can't grant access. A task can listen only for events that nixie offers it and that whoever
started the task could let it receive. If a feature disappears, a wait for its news can fall silent.

In an ordinary thread, a trigger delivers news to the inbox where the agent set it. When the agent
leaves, nixie stops the triggers it set there. If the agent rejoins, it gets a new inbox and must
set any triggers again.

## Who gets the next step

The runner marks what it read, and nixie keeps track of an unfinished step. A restart after the read
can therefore resume work even though the messages no longer look new. A thread whose step failed
goes behind other ready threads, so a fault in one task cannot take every turn.

When someone posts to an ordinary thread, nixie stores the message, its deliveries and its receipt
together. On a retry, nixie returns the original receipt without delivering the message again. An
agent's post can wake another inbox in the same thread or in another thread, up to the wake limit.
At the limit, nixie saves the message and reports in the receipt that nobody woke.

## When a timer comes due

A timer gives a feature a chance to act. The user or an agent sets a reminder for an existing
[conversation thread](conversation.md). When the reminder comes due, nixie posts one note there with
its due time and how late it is. nixie delivers the note to each current participant and lets their
drafts continue. If the thread is unavailable, nixie holds the reminder.

nixie records the timer's delivery and its effects together. A retry or restart cannot post the same
reminder occurrence twice. If delivery fails, nixie waits before trying again. Other timers due at
the same time can still go ahead.

When a scheduled thread comes due, nixie uses the stored message and the chosen agent to open a
fresh thread. If nixie cannot read the message or use the agent, it holds the schedule and posts a
notice. The message keeps its author. If someone edits the message, the editor becomes its author. A
retry cannot create a second thread for the same due time.

A wait for a quiet conversation has to check again. The user might have written since the timer was
set, or moved to another [time zone](times.md).

While a pause keeps the work waiting, the timer remains due. When the pause ends, the
[schedule](times.md) determines whether the work can still start.
