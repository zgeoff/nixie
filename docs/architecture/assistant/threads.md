# Threads, triggers and timers

A thread is a line of work with its own messages. The conversation has one, and a task can have one
too. A message can wake the assistant or wait for the next time it works on that thread. Several
arrivals can therefore give the assistant several things to consider in one turn.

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

## What one thread can read of another

The user can ask in the conversation why a task chose a shop, because the conversation can read what
its tasks said. It doesn't work the other way round. A task that reads mail from strangers can't
look up what the user told the assistant in the conversation.

A task answers to the work that asked for it. When a check starts a task, the check can read what
the task said and see which of its proposals wait for the user. The conversation can do neither, but
it hears the task's report. Briefs and reports are open more widely. Any thread that has the tools
to look up tasks can read the brief and the reports of every task, whoever asked for it.

When the assistant opens a check with only a few tools, the check also starts without what the other
tools would have shown it. A check that can't use memory gets no pinned memory, and one that can't
open skills never hears which skills exist.

A blind review is a check that judges only the messages it was sent, with no working tools, memory
or persona. nixie adds nothing to those messages about who the user is. It leaves out their name,
their time zone and the device they wrote on, and gives each time in UTC.

The user can write in a check's thread after the check has finished. The assistant then carries on
from what was said there and keeps the check's limits. It can't read other checks that the finished
one started, or the raw results of that check's tools, because the right to read them ended with
that check.

## Who gets the next step

The runner marks what it read, and nixie keeps track of an unfinished step. A restart after the read
can therefore resume work even though the messages no longer look new. A thread whose step failed
goes behind other ready threads, so a fault in one task cannot take every turn.

Two threads can wake each other. The service counts successive wakes when a step begins and carries
that count through an interrupted step. Counting only unread messages after a restart would let a
pair of threads escape the limit by starting over.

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
