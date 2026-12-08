# Triggers and wake-ups

A trigger wakes a task or the conversation without the user asking. A schedule comes due, a mail or
a text arrives that a wake rule watches for, or a coding session reports an event. Every trigger
reaches nixie through a source, a loop that reads outside systems and hands the events it finds to
the trigger core. The core writes each hand-off in one write transaction, which holds a delivery key
for each event it delivers and the source's new cursor, so a source can hand over the same event
many times and nixie acts on it once.

A restart loses nothing a source needs: the schedule source reads its armed schedules from the
database at each tick, and every other source resumes from its committed cursor. Each source still
decides what it hands over after a gap: the phone source stores a text older than an hour and wakes
nothing with it, and the Gmail source starts a connection that has no cursor at its newest mail. A
wake rule never causes a wake while its window is open. The matches that arrive inside the window
wait as held matches, until a periodic flush wakes the target with them.

```mermaid
flowchart LR
  schedule[schedule source] --> core[trigger core]
  mail[mail and text sources] --> core
  coding[coding source] --> core
  core -->|fire, wake now, waking task input| task[task inbox]
  core -->|skip, task input that wakes nothing| thread[(task thread)]
  core -->|held match| held[(held matches)]
  flush[wake flush] --> held
  flush -->|wake once the window ends| task
```

A wake rule is a standing order on the assistant's mailbox, a connection's mailbox, or a text
source: when an arrival matches it, wake this task or the conversation. A fire is a schedule slot
that the core delivered to its target, and a skip is a slot that the core recorded and did not
deliver. The watermark of an armed recurring schedule is a cutoff, and only a slot strictly after it
fires. A task input is an event that names its task directly, such as a coding session's event. A
cursor is a source's own record of how far it has read its outside system.

[The event log](./event-log.md) owns records, projections and the write transaction.
[Tasks](./tasks.md) owns what a fire or a wake does once it lands in a task's inbox, and the holds
that make a fire wait or skip. [Definitions](./definitions.md) owns the seed, the operation that
puts definitions in force. [Forgetting](./forgetting.md) owns sealing text under a key and
destroying the key. [The mailbox](../connectors/mailbox.md), [texts](../connectors/texts.md) and
[coding](../connectors/coding.md) own the sources that read mail, texts and coding sessions.

## Sources and delivery

The core stores each source's cursor and its delivery keys under the source's ID, so give a source
an ID that never changes. A source under a new ID starts with no cursor and no keys, so it can skip
events or deliver them again.

A hand-off commits all of its records, keys and cursor, or none of them. Store an outside thing,
such as a received mail, before the hand-off that delivers its event, as the mail and phone sources
do, so a crash between the two loses nothing stored.

Only an event that writes a record takes a delivery key. A fire that waits, a mail that no rule
matches and a task input for a stopped task take none, so the same event can land when it is
delivered again, though the cursor still moves past it. Delivery keys last as long as the log, so
the seed can tell that a one-shot fired at its instant, in a restored backup that holds the fire
too. A reset clears the keys, and a one-shot moved to another instant takes a new key.

Drop an event that writes nothing, and throw only for a broken invariant. A throw from an event
rolls back the whole hand-off, every other event of its batch included. The schedule source puts
every due schedule into one batch, so one throwing event stops every schedule until the cause is
fixed. A schedule at the task of a definition that has no task throws, because the seed binds a task
to each definition before it arms it.

A task input reads no definition and no wake rule. The core writes it on its task's thread, and in
the inbox when it wakes the task, and drops it when its key is taken or its task is missing, stopped
or finished. A task input dropped for its task's state leaves its key free, so a task that takes
over the coding session receives the event when the source reads the trail again from that task's
cursor.

## Arming a schedule

A schedule fires only while it is armed, which means its stored row holds the current version hash
of its owner, a definition or a reminder. Two writers arm schedules, each in its own transaction:

- The seed arms every task definition in force that is enabled and holds a trigger. A one-shot whose
  delivery key for its instant exists is left out, so a fired one-shot stays withdrawn when its
  definition is enabled again.
- A reminder arms its own trigger, which targets the conversation. A reminder's ID never equals a
  definition's ID, so the two never collide.

The seed withdraws every armed row it is not handed, so a seed must hand its arming step the
triggers of the active reminders, as the production seeds do. When you add a seed entry point or
another writer that arms its own triggers, hand its triggers to the seed the same way, or the next
seed withdraws them.

The core checks each schedule event against the armed row it was built from, and drops it when the
hash differs, the row belongs to another source, or a recurring slot is at or before the row's
watermark. So an event built from a version that an edit replaced, or for a slot that a reminder's
skip passed while the event was in flight, never fires.

## The watermark and catch-up

At each tick the schedule source walks the slots after each armed recurring schedule's watermark up
to now, and builds at most one event, for the newest slot, and counts the earlier slots as missed.
So downtime of any length ends in at most one fire or skip per schedule. A slot more than a minute
late fires as a catch-up only when catch-up is on and the slot is at most half the schedule's
nominal interval late, and is skipped otherwise. A schedule with hours skips a late slot when the
current local time falls outside them. An older window schedule can instead fire late inside its
window, or wait there until the conversation has been quiet long enough.

A fire or a skip moves a recurring schedule's watermark forward to the slot it covers, and never
back. Arming a schedule sets its watermark:

- A new schedule, one whose trigger changed, or one armed again after a withdrawal starts at the
  later of its old watermark and the time it was armed, so it never fires a slot from before then.
- An arming that carries its own watermark writes it as given. A definition that nixie turns into a
  reminder carries its old watermark this way, so the reminder fires no slot that the definition
  covered.
- A one-shot ignores its watermark, and fires once its time comes, however late.

A daily, weekly, monthly or yearly slot takes its delivery key from its local date and time, and a
minutely or hourly slot from its instant. A schedule in the user's zone resolves that zone at each
tick, from the newest user message that carries a zone, or the configured default when none does.
When the user moves to another zone, a calendar slot delivered under the old zone keeps its key, so
nixie never delivers the same local slot twice.

Only a recurring reminder takes a snooze or a skip. A snooze holds the next slot until a time before
the slot after it, and the later slots wait behind it. Once the hold ends, the held slot fires
however late it is, unless a later slot is due before it lands, and then the later slot replaces it
under the catch-up rules. A skip moves the watermark to the slot it drops. Arming with a new trigger
drops the hold, and a rename keeps it.

## Where a fire lands

A schedule with a task target fires into its definition's task, and the transaction that delivers
the fire decides its outcome. A stopped, closed or done task skips the fire. Otherwise the fire
waits while nixie's pause holds the task, unless the task is exempt, or while a hold that a feature
adds stands, such as the spending stop. A waiting fire writes nothing and takes no key, and the
source builds it again at each tick under the catch-up rules. A fire that does not wait is skipped
when the task is paused or at a limit, or else when the source chose to skip the slot. Otherwise a
failed task revives in the same transaction and takes the fire in its inbox, and any other task
skips the fire while its last task run is pending or working.
[Decision 0022](../../decisions/0022-a-busy-task-skips-a-fire.md) gives the reason a busy task skips
a fire and never queues it.

A reminder's schedule, which targets the conversation, waits only for nixie's pause and the holds
that features add, so a reminder lands even in a conversation that the user paused.

A one-shot leaves force in the transaction that fires or skips it: the core withdraws its armed row
and, for a definition, takes the definition's version out of force on its task. The task and the
fire in its inbox stay. A one-shot that waits stays armed, and the core decides its outcome again at
the next tick, so it can still skip.

## Wake rules

A wake rule matches on the sender, the subject, the thread, or a text's body. Every field it sets
must match, and a rule with no fields matches every arrival in its mailbox that the host received
while the rule ran. The core takes an arrival only from the source that owns its mailbox. A `from`
match is a filter and never a check of trust, because a mail's From header proves nothing about who
sent it. Each wake carries its mail as untrusted content.

A rule takes mail that the host received from the rule's start, or within the clock precision of the
source before it, up to but not at its expiry time when it has one, whenever the source delivers it,
so expiry does not end a rule and a late source loses no match. Cancelling a rule, its task ending
and forgetting its connection end it. A rule that a send registers for its reply starts when the
send began, so a reply that arrives before the rule is written still matches. The Gmail source reads
a connection's mail again once for each unexpired reply rule, from the rule's start, so it finds
such a reply unless the rule expires before the next poll.

Setting a rule with the mailbox, match and target of a live, unexpired rule replaces that rule in
place, with the new expiry, window and origin. It keeps its identity, its start and its last wake,
so its window runs on, and Gmail reads mail again for it only when no poll has done so for it yet.

## The window and held matches

A rule is ready when it has never woken its target, or its last wake was a window ago or longer. An
arrival wakes each target that has a ready matching rule at once, and becomes a held match for each
matching rule of a target that has none. Every matching rule joins the wake and restarts its window.

Each pass of the wake flush writes at most one wake of each kind per target, because one wake shows
either mail or texts. Each wake shows every held arrival of that target that has at least one ready
rule, in log order, and lists every rule that matched them. The flush decides inside the transaction
that writes the wakes, and an arrival decides inside its own hand-off, so the two never both count
one rule as ready inside its window. Keep both decisions inside their transactions.

A held match on a mailbox whose source is off wakes nothing, and can wake its target once the source
runs again. The server tells the flush which connection sources run, so register a new source of
connection mailboxes there, or its held matches never wake.

A held match ends when a wake shows its mail, when its rule's target task ends, or when its
connection is forgotten. Cancelling a rule drops nothing, so its held matches keep their window and
can still wake the target at a later flush.

## The text of an arrival

An arrival record seals a mail's sender and subject, or a text's sender and body, under a key of its
own, and each wake seals a copy of what it shows under its own key. A cleanup after each hand-off of
mail or texts and at each flush destroys an arrival's key once no held match points at it. It runs
in its own transactions, so after a crash the text stays readable until the next cleanup.

A text reaches a wake only while the phone feature holds it. The core seals the sender and body that
the feature holds at the hand-off, never the copy in the event, and the flush shows that sealed copy
only after checking again, in its own transaction, that the feature still holds the text. A text
that the user forgot, or began to forget, wakes nothing, and its held match can stay, because no
wake shows it.

Forgetting a connection ends each of its mailbox's rules, drops their held matches, and destroys the
key of every wake and arrival that showed its mail, and the wake record then shows that mail as
forgotten. A wake seals the mail of all its mailboxes under one key, so its mail from the other
mailboxes becomes unreadable too.

## When a target ends

A wake rule ends when its target task is done, failed or closed, and a stopped task keeps its rules.
The core checks the task's state only at an arrival that matches one of the task's rules and at a
flush that holds a match for the task, so a task that fails and revives between checks keeps its
rules, and the list tools hide the rules of a finished task. A check that finds the task finished
ends every rule of that task before any wake in that transaction, because a wake into a finished
task's inbox throws and rolls back the whole hand-off. When you add a path that wakes a task from a
rule, end the rules of finished tasks first, and release the held matches of their cancelled rules,
in the same transaction.
