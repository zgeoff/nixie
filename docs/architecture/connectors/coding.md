# Coding tasks

A coding task puts a coding agent to work on a repository. The assistant starts one with
`coding.start`, which either spawns a new coding session from a brief or joins a session that
already runs. The session does the work, and nixie judges none of it: the task only carries text and
events between the session and the task that started it, so every decision about the work stays with
the session, the assistant and the user. A coding task is an ordinary task, so it shows in the task
list, takes the pause, stop and close controls, and sends each effect through the action queue and
the user's rules.

A coding session is a long-lived agent process that an outside system runs, such as an atc session.
A coding adapter reaches one such system, and one coding runner drives each adapter. A task binds a
session when it holds it. A steer types text into the session's input, as a person at the keyboard
would. A note asks the session a side question without changing its work, and the session's answer
comes back later as an event. The wake set names the session events that wake the task's report
target.

[Tasks](../core/tasks.md) owns steps, controls and how a task ends. [Actions](../core/actions.md)
owns the queue that runs each spawn, steer, note and stop, and settles an unknown outcome.
[Triggers](../core/triggers.md) owns the trigger source that lands session events on a task's
thread. [Rules](../policy/rules.md) decide each queued attempt. A deployment with no `coding`
section in its config builds no coding runner and no coding tools, as
[feature switches](../platform/feature-switches.md) describes.

## Binding a session

A task binds at most one session for its whole life, and an open task binds a session that no other
open task binds. Both rules keep every session event on exactly one thread. A task counts as open
while it has not let go of its session and is not done, failed or closed.

A join checks the binding inside the start's transaction, so of two joins of one session the second
refuses. A spawn learns its session's ID only from the spawn's outcome, after another task may have
joined that session. So the step that binds a spawned session checks again in its commit, and ends
the task with a report when another task got there first. Keep both checks inside a transaction when
you change either path.

A join sends the session nothing, and the adapter refuses a session outside the configured targets.
A spawn's arguments are the brief, so every attempt sends the same spawn under the action's
idempotency key. The atc adapter stores the trail cursor it read before the first spawn under that
key, and reuses it on each replay, because a replay that read a fresh cursor would skip the
session's first events. When the cursor can't be read or stored, the adapter answers that the
outcome is unknown, which keeps the key, because the spawn may have run.

The model never sees an adapter's session ID. It sees a short ID, which the log keeps, so a session
keeps its short ID across listings. Every text that comes from a session, its name and folder
included, reaches the model marked as outside content.

## Session events

One trigger source per adapter holds a long read of the adapter's event trail open, and commits its
cursor with each page's records. At its first start the source keeps only the trail's current
cursor, so it never replays the trail's history. It drops the events of every session that no open
task binds, because the adapter reaches sessions nixie doesn't work with.

A session's events can reach the trail before its task binds it. So the first time the source sees a
session bound after the source starts, it reads the trail again from the cursor the task took at the
spawn or the join. The source dedupes on each event's adapter key, so an event that both reads
deliver lands once.

Every event of a bound session lands on the task's thread. It wakes the task when it is the
session's end, an answer to a note, or a state or note label in the wake set, and the step forwards
a waking state or note to the report target. An end outside the wake set reaches the report target
only as the task's report. `coding.watch` replaces the wake set from the next event on.

The atc adapter reads a bound session's state when the trail names the session, and on a timer,
because the trail alone doesn't carry every state change. It reads each bound session at once after
a restart, because the state may have changed while nixie was down. A session that atc no longer
knows reads as `gone`, which is no end: a gone session may still run out of sight, so its task stays
open until someone stops it.

A record of an event keeps its state, note label or message reference outside its erasable fields,
because none of those is a person's text. So after a forget erases an event's text, the step still
sees that the session ended, and ends the task. [Forgetting](../core/forgetting.md) owns what a
forget destroys.

## Messages and steers

A message to the task, from the user or from another task, reaches the session as a note, never as a
steer, so a message can't change the session's course. Only the assistant steers, through
`coding.steer`. The step never sends the task's brief as a note, because a spawn sent it as the
session's prompt.

`coding.steer` and `coding.message` queue their action on the coding task's thread, so a pause of
the task holds the action. The rules see the tool call only as queuing, and see each attempt of the
queued action as a send to the session. Each tool reads the task and its binding again in the
transaction that queues the action, so nothing queues behind a stop that cancelled the task's
actions.

A note resends under its idempotency key after an unknown outcome. A steer has no key, and a resend
would type its text twice, so the queue asks the user to settle an unknown steer. atc refuses a
steer while the session waits on a menu. It also refuses a note early in a session's life, while the
session's message bridge attaches, so the adapter marks that refusal as one that can clear, and the
queue tries the note again.

The session's answer goes to the sender of the note it answers. An answer can arrive before the
note's own outcome, so the step holds it in the binding and replies once the outcome lands. The step
drops an answer to a note that nixie never sent. Each steer and note sets the binding's hop to the
hop of the turn that sent it, and each session event carries that hop, so a loop between a session
and the assistant meets the same hop limit as any other loop of task messages.

## When the task ends

A session's end ends the task as done, and the task's report is the session's last reply, marked as
outside content. When that reply can't be read, the report says so.

When the task ends any other way, nixie lets go of the session, and what happens to the session
depends on how the task got it:

| The task                              | Its session                                                                     |
| ------------------------------------- | ------------------------------------------------------------------------------- |
| joined the session                    | runs on as the user's, and nixie sends it nothing                               |
| started the session, and was stopped  | gets a `coding.stop` action, which the user's rules decide                      |
| started the session, closed or failed | gets a stop through the adapter at once, and stays bound until the stop answers |

A joined session belongs to the user before the join and after it, so no end of the task stops it. A
failed stop leaves the binding in place. A sweep runs when the server starts and on a timer after,
and lets go of every session that an ended task still binds. The sweep commits under the same step
key as the task's own end, so a sweep after an end that already queued its stop queues no second
one.

A task can stop before any step reads its spawn's outcome. The sweep then binds the spawned session
from that outcome, so the session still gets its stop. When a forget erased the session's ID from
the outcome, nixie can't find the session. The sweep then records once on the task's thread that the
session may still run, and tells the report target to find it in the coding system's own list or
join it.
