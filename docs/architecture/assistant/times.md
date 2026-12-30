# Schedules and the user's time zone

A reminder for a particular instant stays put when the user travels. A daily reminder for nine in
the morning can follow the user or stay in a named time zone. For a schedule that follows the user,
nixie learns the zone from messages the user sends.

```mermaid
flowchart LR
    Message[Latest arrival with a usable zone] --> Zone[User's zone]
    Home[Home zone] -->|Until a message supplies one| Zone
    Zone -->|Schedule follows the user| Next[Next occurrence]
    Fixed[Schedule names its own zone] --> Next
    Next --> Due{Still in time?}
    Due -->|Yes| Deliver[Deliver]
    Due -->|No| Skip[Record why it passed]
```

A schedule determines when work is due. A [timer](threads.md#when-a-timer-comes-due) gives nixie a
chance to post a reminder or open a scheduled thread.

## How a message moves a schedule

The user can supply a time zone by posting in a thread. The last message to arrive with a zone nixie
recognises wins, so an older message sent from a device that was offline can move the zone back.

Forgetting the message removes it from consideration. An earlier message can supply the zone again,
or nixie can fall back to the home zone. A schedule keeps the zone it used to work out its next
occurrence. It doesn't need to keep the words of the message.

When the zone changes, nixie works out the next local time for schedules that follow the user.
Suppose a daily reminder has already arrived at nine on Tuesday. Flying west can bring nine on
Tuesday around again. Nixie remembers the local date and time it handled, so it skips that second
Tuesday morning. If the user moved a particular occurrence to another instant, that choice stands
even after a change of zone.

## When the clocks change

A local time can disappear when the clocks go forward or happen twice when they go back. If the
assistant tries to set a single time in that gap or overlap, nixie needs a specific offset to know
which instant the assistant means. The assistant can ask the user.

A daily, weekly, monthly or yearly schedule needs an answer even when nobody is there to ask. A time
in the gap moves to the end of the gap. A time that occurs twice fires the first time only.

## What happens after a pause

A reminder set for one instant still arrives if nixie comes back hours late. A moved occurrence also
remains due unless a later occurrence takes its place. A repeating schedule can miss several times
while nixie is down. Nixie considers the latest one and counts the earlier ones as missed.

A repeat normally has half its interval to catch up. A daily scheduled thread due at 03:00 can still
open at breakfast but has missed its chance by 20:00. A schedule with catch-up disabled has only a
minute. If the schedule restricts work to certain hours, even a short delay can put it outside those
hours.

An earlier thread can still be active when nixie
[opens the next scheduled thread](threads.md#when-a-timer-comes-due). When nixie skips a time for
lateness or because it fell outside permitted hours, it records the reason.

## Changes that leave a schedule in place

Editing the words of a reminder leaves a skip or a move in place when the schedule stays the same.
Reordering a list of times makes no difference. Changing the date the schedule counts from can
change which days qualify, so nixie treats that as a new schedule.

Pausing all of nixie keeps timers waiting unless the user lets the relevant work through. When the
user forgets a reminder, nixie cancels its schedule. Messages the reminder has already delivered
stay in its thread.

## A quiet conversation

An agent can wait for a period of silence during particular local hours. The user might write again
or travel before the silence lasts long enough. nixie checks both the last message and the current
zone again when the timer comes due. One long silence can wake the waiting thread at most once in
each day's window.

The wait belongs to its thread, so it wakes every agent there when it fires. If the agent that set
it leaves or is retired, the wait passes to an agent that stays. A message to any agent in the main
conversation breaks the silence.

The heartbeat, which wakes an idle conversation, belongs to the main conversation in the same way.
Every agent there gets one after its own last turn there has been over for the set time.
