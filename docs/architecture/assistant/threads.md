# Threads, triggers and timers

A thread is a line of work with its own messages. In an ordinary thread, nixie keeps the agent's
inputs and reading position in an inbox. The agent uses the same inbox on later turns, whether a
message or an action result wakes it. A message can wake the agent or wait for its next turn.
Several messages can reach the agent in one turn.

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

## Who gets the next step

The runner marks what it read, and nixie keeps track of an unfinished step. A restart after the read
can therefore resume work even though the messages no longer look new. A thread whose step failed
goes behind other ready threads, so a fault in one task cannot take every turn.

When someone posts to an ordinary thread, nixie stores the message, its deliveries and its receipt
together. On a retry, nixie returns the original receipt without delivering the message again. An
agent's post can wake another thread up to the wake limit. At the limit, nixie saves the message and
reports in the receipt that nobody woke.

## When a timer comes due

A timer gives a feature a chance to act. A reminder can deliver its note to the
[conversation](conversation.md), including when it was due and how late it is. A wait for a quiet
conversation has to check again. The user might have written since the timer was set, or moved to
another [time zone](times.md).

nixie records the timer's delivery and its effects together. A restart can't leave a reminder in the
conversation and the timer still waiting to deliver it. If delivery fails, nixie waits before trying
again. Other timers due at the same time can still go ahead.

While a pause keeps the work waiting, the timer remains due. When the pause ends, the
[schedule](times.md) determines whether the work can still start.
