# Threads, triggers and timers

A thread can receive a message while the assistant is busy, while nixie is paused or while nobody is
looking at the conversation. A message can wake the thread or wait until it next wakes. Several
arrivals can therefore give the assistant several things to consider in one turn.

```mermaid
flowchart LR
    Timer[Timer] -->|Due| Feature[Feature]
    Source[Outside event] --> Feature
    Feature -->|Trigger| Wait[Matching waits]
    Wait -->|Delivery| Thread[Thread]
    Thread -->|Due wake| Runner[Runner]
    Runner -->|Read and reply| Thread
```

A feature offers a trigger for something it can report. A thread sets a wait for the events it wants
to hear about. A runner does the thread's work, such as taking an [assistant turn](agent.md) or
running a [script](scripts.md).

## Which news wakes the thread

Two waits on one thread can match the same event. The thread hears that firing once, at the earliest
time either wait allows. If a feature reports a batch in one transaction, a wake it gives the thread
can carry the rest of that batch. A later arrival can join a wake still due. Grouping changes when
the assistant wakes without requiring the source to discard news.

A wait cannot give a thread a right it lacks. The thread service checks which triggers the
distribution offers now, what the thread was given and what its starter could give it. If a feature
disappears, its waits can fall silent without losing the information the feature needs to clean up
its timers when it returns.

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

nixie handles each timer in its own transaction. A failed delivery can back off while other timers
due at the same time go ahead. If the transaction itself fails to commit, a separate transaction
records the failure. Otherwise the same timer could come straight back on every pass.

A timer can also wait for a hold to lift. The worker can forget when it meant to look again on
restart because it still has the pending timer. Looking early is safe. Treating that delay as
delivery would lose the wake.
