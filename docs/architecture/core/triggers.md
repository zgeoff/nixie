# Triggers, wake-ups and schedules

Triggers give tasks and the conversation work without a new message from the user. A scheduled fire
can start a task run or bring a reminder into the conversation. Mail, texts and coding events can
wake a target that already exists. A wake takes effect when nixie commits the input, so delivery can
finish before the task runner or the assistant starts work.

```mermaid
flowchart LR
    Schedule["Schedule slot due"] --> Delivery["Trigger delivery"]
    Arrival["Mail, text or coding event"] --> Delivery
    Delivery -->|accepted wake| Inbox["Task or conversation inbox"]
    Delivery -->|held match| Flush["Wake flush"]
    Flush --> Inbox
    Inputs["User messages, task timers and action outcomes"] --> Inbox
    Inbox --> Runner["Task runner"]
```

A trigger source submits candidates from the clock or an event stream. A wake makes a waiting target
ready for a step. The wake flush delivers arrivals that rules held for later.

[Definitions](./definitions.md) covers where task definitions come from. [Tasks](./tasks.md) and
[conversation turns](./conversation-turns.md) cover what happens once a step takes input.

## Delivery and restart

Keep event acceptance and source progress in the same write transaction. In
`modules/triggers/src/core`, the trigger core commits a batch's records and its changed cursor
together. The core passes each source its last committed cursor at startup. The core takes a key for
the source and event when it records a fire, skip or accepted input. That key blocks a duplicate
within a batch as well as a replay. A batch can advance its cursor past events it ignored. The
schedule source instead reads its progress from the armed schedules on its next tick.

The server binds tasks and creates the conversation before it starts the schedule source. Keep that
order so a fire has a target from the first tick. In the write transaction, scheduled delivery
checks that the candidate's source and version match the armed trigger. It rejects recurring slots
at or before the stored watermark. The core fails the batch if a deliverable slot has no task bound
to its task definition.

## Schedule slots

When nixie arms a recurring task definition or changes its schedule, it sets the watermark at or
after the change so earlier slots stay out. A fire or recorded skip then advances it to the slot it
handles. Changing only the version of an armed trigger keeps the watermark and any snooze. Without a
snooze, the source considers the newest due slot and counts earlier slots as missed, so downtime
does not create a backlog of task runs. For an ordinary recurring slot past the on-time allowance,
catch-up must be enabled and the slot must be no more than half a nominal interval late. For a
repeat schedule with allowed hours, an ordinary late slot is skipped if the clock is already outside
those hours. When checking an idle window, the source measures quiet from the user's latest message
and marks a closed window for skipping.

Resolve the zone at evaluation for schedules that follow the user. The server reads it from the
latest user message with a zone and falls back to the configured default. For calendar schedules,
expand local dates and times without a zone so the recurrence library cannot discard times in a
clock gap. Nixie maps a skipped clock time to the first instant after the gap and takes the first
occurrence of a repeated time. Keep calendar keys tied to the intended local slot so a change of
zone does not repeat that slot. Minute and hour schedules key by instant, so an hourly schedule can
fire in both occurrences of a repeated hour.

Validate repeat schedules before arming them. The check refuses incompatible fields, a missing start
date when the recurrence depends on it, a schedule with no fire within the search horizon, and
upcoming fires closer together than the caller allows. Nixie validates repeat schedules from file
definitions against a fixed clock and zone so the verdict stays stable. Reminder tools read an
offset-free one-time date in the user's zone and refuse past times. A one-time task definition in a
file requires an offset and can already be due when nixie first reads the file.

A one-time trigger stays due however late it is. A committed fire or skip withdraws it in the same
transaction, and the definition seed consults the spent key before binding and arming it again. In
`modules/reminders`, keep changes to the reminder and its arming in the same transaction so delivery
sees the right version. A reminder skip advances the watermark to the slot it drops. After a snooze
ends, the source skips the lateness check if the snoozed slot is still the newest due slot. Both
operations require an active recurring reminder with a next slot. Snooze must end in the future,
after that slot and before the following one if there is one.

## Scheduled targets

A task definition shares one thread across its task runs. If a task run is working or an unread fire
can open a task run, nixie records the eligible slot as skipped so a busy task cannot build a
backlog. An eligible fire can revive a failed task and open a fresh task run. An applicable system
hold, such as nixie's pause or the spending stop, leaves a scheduled slot and key available for
another tick. A stopped task skips the slot even under a system hold. Without a system hold, a
task's own pause or limit records a skip. Scheduled delivery can put a reminder in the conversation
inbox while the user's pause still holds the conversation's next step.

## Mail and text wake rules

A wake rule names a mailbox or text source, a filter and a target. The target defaults to the
caller. Rule creation refuses a missing or finished task and invalid timing, including a window
longer than the rule's lifetime. Setting the same filter for the same mailbox and target replaces an
unexpired live rule in place, so it keeps its creation time and the time of its last wake. Delivery
checks that the mailbox belongs to the source. It matches against the host's receipt time, so a late
poll can still deliver mail received before expiry. Treat a sender match as a filter because a
matching From header does not prove the sender's identity.

A rule can cause a wake as soon as it is set. After it wakes its target, its window measures how
long it must wait before causing another wake. One ready rule is enough to wake the target, and the
other matching rules for that target join the same wake. If none is ready, the core stores the
matches and the wake flush later groups ready arrivals by target in arrival record order, with
separate inputs for mail and texts. Decide readiness in the transaction that writes the wake so a
flush or arrival sees the wake the other just committed.

Cancellation stops new matches and leaves accepted matches for the flush. When the core encounters a
finished target during wake processing, it ends the target's rules and drops its held matches. The
flush checks that a held match's source is enabled before waking its target. Check that arrival text
is still readable before flushing it, and reread a text from its source when accepting it, so
forgetting can prevent delivery after the source has picked the event. Once held matches are gone,
cleanup can erase the arrival's stored content without removing its deduplication key.

## Direct inputs and task timers

Coding events name the task bound to the session. The coding source can record an event on the
thread without waking a step. A session ending or answering a message can wake the task, as can
states and notes selected by the binding's wake settings. The core drops input to a missing, stopped
or finished task without taking its key, so a later delivery can reach the task that takes over the
session. [Coding tasks](../connectors/coding.md) covers session binding.

User messages, task timers and action outcomes can wake through the inbox without going through a
trigger source. A task message can be recorded with its wake turned off. A restore notice has no
wake of its own. The task runner checks pending timers during normal work and on restart. It
rechecks that a due timer is still pending inside the transaction that records its fire, so a stop
that withdrew it after selection wins. An input can commit while a step is running. When a step
commits a wait, the runner keeps the task ready if it finds unread waking input or an unread
resolution that wakes the task.
