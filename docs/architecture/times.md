# Times and the user's zone

A feature sets a time, once or on a schedule, and hears when it comes. nixie stores the time, and
commits the mark that it was handled together with whatever the feature writes for it. No crash can
separate the two, so a time that a feature handled never comes again, and one that failed is tried
again. A schedule in the user's zone follows the zone of the user's newest message that names a
usable one, so 09:00 stays 09:00 where the user is.

```mermaid
flowchart LR
  message[the newest message with a usable zone] --> zone[the user's zone]
  home[NIXIE_OWNER_ZONE, until there is one] --> zone
  zone --> schedules[schedules in the user's zone]
  feature[a feature] -->|sets| schedules
  schedules --> due[a due time]
  due -->|comes| feature
  due -->|too late, or outside its hours| passed[passed, with the reason]
```

A repeat is a time on a schedule, and has at most its next time armed. A time passes when it goes by
without coming.

[Threads and triggers](../design/core/threads-and-triggers.md) owns the waits that a time can wake,
and [the agent](../design/core/agent.md) owns the zone that a transcript shows an old time in.

## The user's zone

The part that keeps messages supplies the zone, because it holds what the user wrote to every task
as well as to the conversation. The zone comes from the user's newest message that names a zone the
runtime can format. Newest means the last to arrive, so a message that was written earlier in
another zone and arrives late moves the zone back until the next message with a zone. Opening a page
doesn't change the zone.

The zones sit in a table of their own. An action that opened the message to read its zone would name
the message as a source, and a forget of the message would then erase the result of every action
that read a local time. A forget removes the message's row. When that message supplied the zone, an
older one or the setting supplies it again. A schedule that follows the user keeps, in the clear,
the name of the zone it was armed in, and a forget of the message leaves that name there.

The distribution hands one reader of the zone to every part that needs the user's zone now. An
offset in the text or a zone that a schedule names takes precedence over it. A step of a thread
reads the zone once, and uses it wherever its words for the model need the user's zone now. The hint
on a time field says "local time" and never the zone's name, so a change of zone rewrites nothing
that a model was already sent.

Two rules settle a local time that a change of the clocks skips or repeats, and they differ on
purpose. A time that the model writes without an offset is refused, because the model can ask or add
an offset. A repeat by day, week, month or year takes the end of the gap, or the first of the two
repeated times, because nobody is there to ask.

## A change of zone

Each schedule that follows the user is armed again in a write of its own once the zone changes. One
that can't be opened is logged and tried again later, and holds back neither the others nor the
times that are due. A schedule with a zone of its own, a single time and a time the user moved stay
where they are.

A repeat by day, week, month or year keeps the local date and time of the last one it handled. When
a move west brings that date and time round again, the repeat passes over it. If the repeat went by
the instant alone, a daily task could work twice on the day of the flight.

When the zone can't be read, a due time is judged in the zone its schedule was last armed in, and
the next one is armed there too once that time is over. Setting a new schedule in the user's zone,
skipping one of its times or moving one fails then, because a guess there would last.

## Late times

A single time comes however late, and so does a time the user moved, unless a later time of its
repeat comes in its place. A repeat comes late only within half its interval, so a daily task of
03:00 doesn't start at 20:00 after a day off. When its schedule catches nothing up, it has one
minute to come. It passes outside its hours too, however slightly late it is. When several times
were missed, the newest one comes or passes for them all, and carries how many went before it.

A time that came more than a minute late, or passed, leaves a record in the clear of when it was
due, and of when it came or why it passed. The feature that set the time reads the records back, so
a page can say why nothing happened with no model in between. A time that its feature cancels or
replaces as it comes leaves no record.

A feature can answer that whoever would hear the time still works. The time then stays due and
counts no failed try, and the limit on lateness still counts from when it was due. A repeating task
therefore never works beside itself. The last look at a waiting time is planned for a second before
the limit, so the repeat passes when the work ends within that second.

## Setting a schedule again

A feature may set a schedule again whenever it likes, such as each time its own record changes. When
the schedule is the same and its record can be read, the repeat keeps its start date, a skipped
time, a moved time and its next time, takes the new payload and subjects, and reads no zone. Two
schedules are the same when all their fields match, once the defaults and a start date that was left
out are filled in and the clock times are put in order. A feature that writes today's date as the
start date makes a new schedule each day, and loses the skip. An hourly repeat with an interval of 1
needs no date to count from, so nixie fills none in. Adding or dropping a start date on such a
repeat makes a new schedule. A schedule whose record was erased or can no longer be opened counts as
a different one, so setting it again replaces it.

## Subjects and pauses

A time names the subjects it serves, such as the task it wakes. Each name settles what a forget and
a pause do to the time:

- A forget of the subject erases the time, because the time's events count as copies of it.
- In a pause of all of nixie, the time may come once the user lets the subject through, such as a
  task that the user resumed alone.

A time that names nothing waits out the whole pause, and outlives a forget of what it was for. A
time that waited comes or passes by the rules for late times once the pause lets it through.

A hold on one of the subjects alone doesn't stop the time. The feature gets it and decides, because
one feature drops the time of a paused task while another delivers a reminder into a paused
conversation.

A wait on a time, or on a quiet conversation, hands its own subjects to the timer behind it, so a
forget takes the wait and its timer together. A wait on a time goes by when the time was due, so it
hears a time that was due before the wait's end however late that time comes.

## Quiet times

The conversation offers a trigger that fires once the user has written nothing there for a while,
within hours in the user's zone. The trigger has no schedule that a change of zone could move, so
its timer is set for an hour ahead at most, and works out the next quiet moment again when it comes.
The timer therefore often comes and fires nothing. After it fires, it goes on from the end of those
hours, so one long silence fires it at most once in each day's hours.
