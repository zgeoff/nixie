# Triggers and wake-ups

A trigger wakes a task or the conversation without the user asking: a schedule comes due, a mail or
a text arrives that a wake rule watches for, or a coding session reports an event. Every trigger
reaches nixie through a source, a loop that reads one outside thing and hands what it found to the
trigger core. The core writes each hand-off in one write transaction, with a key per event that
marks it delivered and the source's new cursor, so a source can hand over the same event many times
and nixie acts on it once.

A restart loses nothing a source needs: the schedule source reads its armed schedules from the
database at each tick, and every other source resumes from its committed cursor. A wake rule wakes
its target at most once per window, and the matches that arrive inside the window wait as held
matches until a periodic flush wakes the target with all of them.

```mermaid
flowchart LR
  schedule[schedule source] --> core[trigger core]
  mail[mail and text sources] --> core
  coding[coding source] --> core
  core -->|fire or skip| task[task inbox]
  core -->|wake now| task
  core -->|held match| held[(held matches)]
  flush[wake flush] --> held
  flush -->|wake once the window ends| task
```

A wake rule is a standing order on the assistant's mailbox, a connection's mailbox, or a text
source: when an arrival matches it, wake this task or the conversation. A fire is a schedule slot
that the core delivered to its target, and a skip is a slot that the core recorded and did not
deliver. The watermark of an armed schedule is the time of the last slot it fired or skipped, and
the next slot comes strictly after it. A task input is an event that names its task directly, such
as a coding session's event. A cursor is a source's own record of how far it has read its outside
system, such as a mail host's change token.

[The event log](./event-log.md) owns records, projections and the write transaction.
[Tasks](./tasks.md) owns what a fire or a wake does once it lands in a task's inbox, and the holds
that make a fire wait or skip. [Definitions](./definitions.md) owns the seed that decides which
definitions are in force. [Forgetting](./forgetting.md) owns sealing text under a key and destroying
the key. [The mailbox](../connectors/mailbox.md), [texts](../connectors/texts.md) and
[coding](../connectors/coding.md) own the sources that read mail, texts and coding sessions.

## Sources and delivery

The core stores each source's cursor and its delivery keys under the source's ID, so give a source
an ID that never changes. A source that takes a new ID starts with no cursor, and reads its outside
system again from the start.

One hand-off is one write transaction: each event's record and delivery key, and the cursor, commit
together or not at all. Store an outside thing, such as a received mail, before the hand-off that
delivers its event, as the mail and phone sources do. A crash between the two then delivers the
event again, and the delivery key drops the copy.

Only an event that writes a record takes a delivery key. A fire that waits, a mail that no rule
matches and a task input for a stopped task take none, so the same event can land when it is
delivered again. The delivery keys are never deleted, so the seed can tell that a one-shot fired, in
a restored backup too.

Drop an event that writes nothing, and throw only for a broken invariant. A throw rolls back the
whole hand-off, every other event of its batch included, and the source delivers the same batch
again at its next tick. The schedule source puts every due schedule into one batch, so one throwing
event stops every schedule until the cause is fixed. The core throws for a schedule whose definition
has no task, because the seed binds a task to each definition before it arms the definition.

A task input reads no definition and no wake rule. The core drops it when its task is missing,
stopped or finished, and otherwise writes it on the task's thread, in the inbox when the event wakes
the task. A dropped task input leaves its delivery key free, so the task that takes over the coding
session next receives the same event.

## Arming a schedule

A schedule fires only while it is armed, which means its stored row holds the hash of the definition
version in force. Two writers arm schedules, each in its own transaction:

- The seed arms every task definition in force that is enabled and holds a trigger, and withdraws
  every armed row it is not handed. A one-shot whose delivery key exists is left out, so a fired
  one-shot stays withdrawn when its definition is enabled again.
- A reminder arms its own trigger, which targets the conversation. Its ID carries a prefix with a
  colon, which a definition ID never holds, so the two never collide.

The seed withdraws whatever it is not handed, so each seed passes the reminders' armed triggers into
its arming step, and every seed in the server does. When you add a seed entry point or another
writer that arms its own triggers, hand its triggers to the seed the same way, or the next seed
withdraws them.

The core drops a schedule event whose definition hash differs from the armed row, or whose row
belongs to another source. A source computes each event from the row it read, so an event built from
a version that an edit replaced lands nowhere.

## The watermark and catch-up

At each tick the schedule source walks the slots after each armed schedule's watermark up to now,
and builds one event from them: the newest slot is the fire, and the earlier slots are listed as
missed. Downtime of any length therefore ends in one fire or one skip per schedule, never a burst. A
slot just past its time fires. A later slot fires as a catch-up only when catch-up is on and the
slot is at most half the schedule's interval late, and is skipped otherwise. A schedule with hours
skips a late slot that now falls outside them.

A fire or a skip moves the watermark forward to the slot it covers, and never back. Arming a
schedule sets its watermark:

- A new schedule, or one whose trigger changed, starts at the later of its old watermark and the
  time it was armed, so it never fires a slot from before it existed.
- An arming that carries its own watermark writes it as given. A definition that nixie turns into a
  reminder carries its old watermark this way, so the reminder fires no slot that the definition
  covered.
- A one-shot never moves its watermark. It fires however late it is, and leaves force on its first
  fire or skip.

A daily, weekly, monthly or yearly slot takes its delivery key from its local date and time, and a
minutely or hourly slot from its instant. A schedule in the user's zone resolves that zone at each
tick, from the newest message the user sent. When the user moves to another zone, a calendar slot
taken under the old zone keeps its key, so the user's morning schedule fires once that morning.

A reminder's snooze holds one slot until a time, and the slots after it wait behind it. The held
slot fires when its hold ends, however late that is. A reminder's skip moves the watermark to the
slot it drops. Arming a schedule with a new trigger drops its hold, and arming it again with the
same trigger, such as after a rename, keeps the hold.

## Where a fire lands

A schedule with a task target fires into its definition's task. In the transaction that delivers the
fire, the task's state decides what happens to it:

- The fire waits while nixie is paused or a hold that a feature adds stands, such as the spending
  stop. The core writes nothing and takes no key, so the same slot comes back at the next tick and
  fires once the hold lifts, under the catch-up rules.
- The fire is skipped when the task is stopped, closed, done, paused or at a limit, or its last task
  run is still pending or working. A stopped task skips even while nixie is paused.
  [Decision 0022](../../decisions/0022-a-busy-task-skips-a-fire.md) gives the reason a busy task
  skips a fire and never queues it.
- A failed task is revived in the same transaction, and the fire opens a fresh task run.
- Otherwise the fire lands in the task's inbox.

A schedule with a conversation target, which is a reminder, waits only for nixie's pause and the
spending stop. It fires into a conversation that the user paused, so a reminder still lands.

A one-shot leaves force when it fires or is skipped, in the same transaction: the core withdraws its
armed row and, for a definition, the definition's task. A one-shot that waits stays armed, and fires
once the wait ends.

## Wake rules

A wake rule matches on the sender, the subject, the thread, or a text's body. Every field it sets
must match, and a rule with no fields matches every arrival. A `from` match is a filter and never a
check of trust, because a mail's From header proves nothing about who sent it. Each wake carries its
mail as untrusted content.

A rule takes mail that the host received from the rule's start up to its expiry, whenever the source
delivers it. A rule that a send registers for its reply starts when the send began, so a reply that
arrives before the rule is written still matches. The Gmail source reads a connection's mail again
from the start of each new reply rule, so such a reply is not lost.

An expired rule still takes mail that the host received before its expiry, so a late source never
loses a match. Nothing ends an expired rule, and the list tools leave it out.

Setting a rule with the mailbox, match and target of a live rule replaces that rule in place. The
rule keeps its ID, its short ID, its start and the time of its last wake, and takes the new expiry
and window length.

A rule's expiry and window are each at least one minute, and the window is never longer than the
expiry. The deployment config's defaults and a send's reply expiry also have an upper limit, which
keeps an expiry a valid date. A rule that a wake tool sets has no upper limit on either.

## The window and held matches

A rule is ready when it has never woken its target, or when its last wake was a window ago or
longer. An arrival that matches a ready rule wakes the target at once. An arrival whose matching
rules are all inside their windows becomes a held match for each rule, and wakes nothing yet. A
target wakes once per arrival however many of its rules match, and every matching rule joins the
wake. A wake restarts the window of every rule it lists, a rule that joined without causing it
included.

The wake flush runs on a fixed interval. It wakes each target that holds a match on a ready rule,
once, with every ready held match of that target, oldest first. Mail and texts wake a target apart,
because one wake shows one kind. The flush decides inside the write transaction that writes the
wakes, and an arrival decides inside its own hand-off, so the two never both wake one rule inside
its window. Keep both decisions inside their transactions.

A held match on a mailbox of a feature that is off stays held, and wakes its target once the feature
is on again. The flush learns which connection sources run from a list that the server builds by
hand, which holds the Gmail source while the Google feature is on. When you add a source of
connection mailboxes, add it to that list, or its held matches never wake.

A held match ends when a wake shows its mail, when its rule's target task ends, or when its
connection is forgotten. Cancelling a rule drops nothing: the arrivals it matched before the cancel
still wake the target at the next flush.

## The text of an arrival

An arrival record seals its sender, subject and body under a key of its own, and each wake seals a
copy of what it shows under its own key. The core destroys an arrival's key once no held match
points at it, so an arrival's text lasts only while a wake may still need it. A cleanup row is
deleted only after its key is destroyed, so a crash between the two leaves the arrival for the next
flush to clean.

A text reaches a wake only while the phone feature still holds it. The core writes the sender and
body that the feature holds at the time of the hand-off, never the copy in the event, and the flush
reads them again in its own transaction. A text that the user forgot between the read and the wake
wakes nothing and leaves no copy.

Forgetting a connection ends each of its mailbox's rules, drops their held matches, and destroys the
key of every wake and arrival that showed its mail. A wake keeps its record, which shows that mail
as forgotten.

## When a target ends

Each kind of trigger treats an ended task in its own way:

- A schedule at a done or closed task is skipped, and a schedule at a failed task revives it.
- A task input is dropped when its task is done, failed, closed or stopped.
- A wake rule ends when its target task is done, failed or closed. A stopped task keeps its rules.

A wake rule of an ended task ends lazily. The core ends it at the next arrival that matches it, or
at the next flush that holds a match for its task, in that transaction, before it writes any wake.
The order matters: a wake into a finished task's inbox throws, and the throw rolls back the whole
hand-off. Until then the rule stays stored, and the list tools hide it. When you add a path that
wakes a task from a rule, end the rules of ended tasks first, in the same transaction.

A rule ends once, and its first end stands. A later end of the same rule, such as its task ending
after the rule was cancelled, only drops the matches the rule still holds.
