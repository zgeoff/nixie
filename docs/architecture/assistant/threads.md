# Threads, triggers and timers

A thread is a line of work with its own messages. In an ordinary thread, nixie gives each
participant an inbox with its own inputs and reading position. The agent uses that inbox for as long
as it takes part, whether a message or an action result wakes it. A message can wake the agent or
wait for its next turn. Several messages can reach the agent in one turn. The user can return and
write again after an agent finishes a turn. Each participant takes turns independently while other
agents work or wait.

```mermaid
flowchart LR
    Post[Message or reminder] --> History[Thread history]
    History --> First[First agent's inbox]
    History --> Second[Second agent's inbox]
    Trigger[Matching event] --> First
    First --> Turn[Agent turn]
    Turn -->|Reply| History
```

When an agent posts to another thread, nixie saves an ordinary message there. An agent can finish
silently, or send a result to another thread by posting it there.

## Which news wakes the thread

An agent can wait in a thread for an event such as [mail](../connections/mail.md). If two waits for
the same inbox match an email, the inbox hears about it once, at the earliest time either wait
allows. Other news can arrive before the agent starts work and join the same wake-up.

A trigger uses the access of the agent who set it and delivers news to that agent's inbox. When the
agent leaves, nixie stops the triggers it set there. If the agent rejoins, it gets a new inbox and
can set new triggers.

## Who gets the next step

The runner marks what it read and remembers an unfinished step. A restart can resume that work even
though the messages no longer look new. A step that failed goes behind other ready work.

When someone posts to an ordinary thread, nixie stores the message, its deliveries and its receipt
together. On a retry, nixie returns the original receipt without delivering the message again. An
agent's post can wake another inbox in the same thread or in another thread, up to the wake limit.
At the limit, nixie saves the message and reports in the receipt that nobody woke. The user can
remove the limit by setting it to 0.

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
