# Threads, triggers and timers

A thread is a line of work with its own messages. In an ordinary thread, nixie gives each
participant an inbox with its own inputs and reading position. The agent uses that inbox for as long
as it takes part, whether a message or an action result wakes it. A message can wake the agent or
wait for its next turn. Several messages can reach the agent in one turn. The user can return and
write again after an agent finishes a turn. Each participant takes turns independently while other
agents work or wait.

```mermaid
flowchart LR
    Post[Message] --> History[Thread history]
    History --> First[First agent's inbox]
    History --> Second[Second agent's inbox]
    Trigger[Trigger fires] --> First
    Trigger --> Second
    Trigger -->|Note| History
    First --> Turn[Agent turn]
    Turn -->|Reply| History
```

No thread is special. A new installation has no thread until the user starts one, and the rest of
nixie works before that. The web client opens the thread last open on the device. Each device keeps
its own, because the user can work in a different thread on each.

When an agent posts to another thread, nixie saves an ordinary message there. An agent can finish
silently, or send a result to another thread by posting it there.

## Which news wakes the thread

An agent or the user can set a trigger that waits for an event such as
[mail](../connections/mail.md), a time, or a [platform issue](../server/starting.md#platform-issues)
that starts or clears. If two triggers that wake one inbox match an email, the inbox hears about it
once, at the earliest time either allows. Other news can arrive before the agent starts work and
join the same wake-up.

A trigger belongs to a thread, and by default wakes every agent there. nixie reads who is there when
the trigger fires, so an agent that joined later hears it. The trigger stands when its setter leaves
or is retired. nixie skips an agent that may not use the events, such as one without the mail
account. The thread holds the trigger, so it carries none of its setter's limits. A trigger that
names one agent keeps the limits set for that work and wakes that agent alone. Changing the agent's
tools leaves the trigger in place. The next turn uses the tools the agent has then. nixie stops the
trigger when the agent leaves or is retired.

A trigger can carry a note. When it fires, nixie posts one message to the thread with the note and
who set it, and wakes the agents with the news in the same step.

## News goes back to its thread

Some news is about work that one thread did, such as a tap on a page that the thread put on a
screen, a take-over of the computer it used, or the start of a permission it proposed. That news
goes to the thread whose action caused it, and to no other. No thread is special, so when no thread
caused the news, such as when the user made the page, nixie tells nobody. A call's own thread stops
being read once the call ends, so later news of it goes to the agent's inbox in the thread the call
came from.

## Who gets the next step

When nixie opens an inbox, it records which agent the inbox belongs to, even if the first message
can wait. If that assignment no longer matches the thread membership, the inbox waits.

The runner marks what it read and remembers an unfinished step. A restart can resume that work even
though the messages no longer look new. A step that failed goes behind other ready work.

When someone posts to an ordinary thread, nixie stores the message, its deliveries and its receipt
together. On a retry, nixie returns the original receipt without delivering the message again. An
agent's post can wake another inbox in the same thread or in another thread, up to the wake limit.
At the limit, nixie saves the message and reports in the receipt that nobody woke. The user can
remove the limit by setting it to 0.

## When a timer comes due

A timer gives a feature a chance to act. The user or an agent sets a trigger for a time and gives it
a note. When the trigger comes due, nixie posts the note once in the trigger's thread, with the due
time, and says if the note is late. nixie delivers the note to the agents there and lets their
drafts continue.

nixie records the timer's delivery and its effects together. A retry or restart cannot post the same
occurrence twice. If delivery fails, nixie waits before trying again. Other timers due at the same
time can still go ahead.

When a scheduled thread comes due, nixie uses the stored message and the chosen agent to open a
fresh thread. If nixie cannot read the message or use the agent, it holds the schedule and posts a
notice. The message keeps its author. If someone edits the message, the editor becomes its author. A
retry cannot create a second thread for the same due time.

A wait for a quiet conversation has to check again. The user might have written since the timer was
set, or moved to another [time zone](times.md).

While a pause keeps the work waiting, the timer remains due. When the pause ends, the
[schedule](times.md) determines whether the work can still start.
