# Triggers, wake-ups and schedules

Nixie can start a task run or deliver a reminder to the conversation on a schedule without waiting
for a user message. It can wake an existing task or conversation when mail, a text or a coding event
arrives. A wake takes effect when nixie commits the input, so delivery can finish before the task
runner or the assistant starts work.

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
ready for a step. The wake flush delivers arrivals that nixie held for later.

See [Definitions](./definitions.md) for where task definitions come from. For what happens once a
step takes input, see [Tasks](./tasks.md) and [conversation turns](./conversation-turns.md).

## Delivery and restart

Keep event acceptance and source progress in the same write transaction. The trigger core commits a
batch's records and its changed cursor together. The core passes each source its last committed
cursor at startup. When the core records a fire, skip or accepted input, it claims a key for the
source and event to prevent duplicates within a batch and on replay. The core can advance the cursor
past events it ignored. On each tick, the schedule source reads its progress from the armed
schedules.

Bind tasks and create the conversation before starting the schedule source so a fire has a target
from the first tick. In the write transaction, check that the candidate's source and version match
the armed trigger. Reject recurring slots at or before the stored watermark. The core fails the
batch if a deliverable slot has no task bound to its task definition.

## Schedule slots

When nixie arms a recurring task definition or changes its schedule, it sets the watermark at or
after the change so earlier slots stay out. When nixie records a fire or skip, it advances the
watermark to that slot. Changing only the version of an armed trigger keeps the watermark and any
snooze. Without a snooze, the source considers the newest due slot and counts earlier slots as
missed, so downtime does not create a backlog of task runs. Once an ordinary recurring slot is past
the on-time allowance, the source can fire it only if catch-up is enabled and the slot is at most
half a nominal interval late. If the repeat schedule specifies allowed hours, the source skips an
ordinary late slot when the current time falls outside those hours. When checking an idle window,
the source measures quiet from the user's latest message and marks a closed window for skipping.

Resolve the zone at evaluation for schedules that follow the user. The server reads it from the
latest user message with a zone and falls back to the configured default. For calendar schedules,
expand local dates and times without a zone so the recurrence library cannot discard times in a
clock gap. Nixie maps a skipped clock time to the first instant after the gap and takes the first
occurrence of a repeated time. Keep calendar keys tied to the intended local slot so a change of
zone does not repeat that slot. Minute and hour schedules key by instant, so an hourly schedule can
fire in both occurrences of a repeated hour.

Validate repeat schedules before arming them. Require compatible fields and a start date when the
recurrence depends on one. Require a fire within the search horizon and enforce the caller's minimum
spacing between upcoming fires. Nixie validates repeat schedules from file definitions against a
fixed clock and zone so the verdict stays stable. Reminder tools read an offset-free one-time date
in the user's zone and refuse past times. For a one-time task in a definition file, give the date an
offset. The task can be due when nixie first reads the file.

A one-time trigger stays due however late it is. Withdraw the trigger in the transaction that
records its fire or skip. When seeding definitions, check the key for a previous fire or skip before
binding and arming the trigger again. Keep changes to the reminder and its arming in the same
transaction so delivery sees the right version. When nixie skips a reminder, it advances the
watermark to the skipped slot. After a snooze ends, skip the lateness check if the snoozed slot is
still the newest due slot. Skip or snooze only an active recurring reminder with a next slot. Set
the snooze to end in the future, after the next slot and before any following slot.

## Scheduled targets

Nixie uses one thread for all task runs of a definition. If a task run is in progress or an unread
fire can open one, skip the eligible slot so a busy task cannot build a backlog. An eligible fire
can revive a failed task and open a fresh task run. During an applicable system hold, such as
nixie's pause or the spending stop, leave the scheduled slot and its key available for another tick.
Nixie skips the slot for a stopped task, even under a system hold. Without a system hold, nixie
records a skip if the task has reached its own limit or is paused. Scheduled delivery can put a
reminder in the conversation inbox while the user's pause still holds the conversation's next step.

## Mail and text wake rules

When setting a wake rule, specify a mailbox or text source and a filter. If you omit the target,
nixie uses the caller. Nixie rejects a missing or finished task as the target and rejects invalid
timing, including a window longer than the rule's lifetime. Setting the same filter for the same
mailbox and target replaces an unexpired live rule in place, so it keeps its creation time and the
time of its last wake. Delivery checks that the mailbox belongs to the source. Match against the
host's receipt time so a late poll can still deliver mail received before expiry. Treat a sender
match as a filter because a matching From header does not prove the sender's identity.

A rule can cause a wake as soon as it is set. After a rule takes part in a wake, wait until its
window ends before using that rule to wake the target again. One ready rule is enough to wake the
target, and the other matching rules for that target join the same wake. If none is ready, the core
stores the matches and the wake flush later groups ready arrivals by target in the order nixie
recorded them, with separate inputs for mail and texts. Check whether a rule is ready in the
transaction that writes the wake so arrival handling and the flush each see wakes the other has
committed.

When you cancel a rule, nixie stops matching new arrivals against it and keeps accepted matches for
the flush. When the core encounters a finished target during wake processing, it ends the target's
rules and drops its held matches. Before flushing a held match, check that its source is enabled and
that the text is still readable. Reread a text from its source when accepting it so forgetting can
prevent delivery after the source has picked the event. Once held matches are gone, cleanup can
erase the arrival's stored content without removing its deduplication key.

## Direct inputs and task timers

For coding events, use the task bound to the session. The coding source can record an event on the
thread without waking a step. A session ending or answering a message can wake the task, as can
states and notes selected by the binding's wake settings. The core drops input to a missing, stopped
or finished task and leaves the event key free so a later delivery can reach the task that takes
over the session. See [Coding tasks](../connectors/coding.md) for how nixie binds sessions to tasks.

User messages, task timers and action outcomes can wake through the inbox without going through a
trigger source. Nixie can record a task message without waking the task. A restore notice never
wakes a task on its own. The task runner checks pending timers during normal work and on restart.
Recheck that a due timer is still pending in the transaction that records its fire, because a stop
can withdraw the timer after the runner selects it. An input can commit while a step is running.
When the runner commits a wait, it keeps the task ready if it finds an unread input or resolution
that would wake the task.
