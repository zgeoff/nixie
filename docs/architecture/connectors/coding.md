# Coding tasks

A coding task puts a coding agent to work on a repository. The assistant starts one with
`coding.start`, which either spawns a new coding session from a brief or joins a session that
already runs. A rerun of the step that called `coding.start` gets back the task that call started,
under the same name, and spawns or joins nothing again. The task only carries text and events
between the session and the task that started it, so every decision about the work stays with the
session, the assistant and the user. A coding task is an ordinary task, so it shows in the task list
and takes the pause, stop and close controls. Each spawn, steer and note goes through the action
queue and the user's rules, and so does the stop that follows a stop control.

A coding session is a long-lived agent process that an outside system runs, such as an atc session.
A coding adapter reaches one such system, and one coding runner per adapter takes the steps of its
coding tasks. A task binds a session when nixie records the task as the session's holder, and nixie
routes the session's events by that record. The report target is the task that started the coding
task. A steer types text into the session's input, as a person at the keyboard would. A note asks
the session a side question without changing its work, and the session answers later as an event.
The wake set names the session events that wake the coding task.

[Tasks](../core/tasks.md) owns steps, controls and how a task ends. [Actions](../core/actions.md)
owns the queue that runs each spawn, steer and note, and each queued stop, and settles an unknown
outcome. [Triggers](../core/triggers.md) owns the trigger source that lands session events on a
task's thread. [Rules](../policy/rules.md) decide each queued attempt. A deployment with no `coding`
config section has no coding runner or coding tools, as
[feature switches](../platform/feature-switches.md) describes.

## Binding a session

A task binds at most one session for its whole life. A join or a spawn binds only a session that no
other open task binds. The sweep's late bind, in [When the task ends](#when-the-task-ends), is the
one bind that skips that check, so only after it can two open tasks bind one session, and then the
source routes the session's events to only one of them. A task stays open until it lets go of its
session or is done, failed or closed, so a stopped task holds its session until it lets go.

A join checks the binding inside the start's transaction. A spawn learns its session's ID only from
its outcome, after another task may have joined that session, so the step that binds it checks again
in its commit, and ends the task with a report when another task got there first. Keep both checks
inside a transaction when you change either path.

A join sends the session nothing, and the adapter refuses a session outside the configured targets.
The queue resends a spawn's brief under the same idempotency key after an unknown outcome. The atc
adapter stores the trail cursor it read before the first spawn under that key, and reuses it on each
replay, because a replay that read a fresh cursor would skip the session's first events. When the
cursor can't be stored, or its read fails in a way that can clear or loses the connection, the
adapter answers that the outcome is unknown, which keeps the key, because the spawn may have run.

Every text from a session, its name and folder included, reaches the model marked as outside
content. `coding.sessions` gives the model each session's short ID, but a session's own name can
still hold its raw ID.

## Session events

```mermaid
flowchart LR
  trail[event trail] --> adapter[coding adapter] --> source[trigger source]
  source --> thread[task's thread] -->|waking events| step[step] --> target[report target]
```

One trigger source per adapter holds a long read of the adapter's event trail open, and commits its
cursor with each page's records. At its first start the source takes the trail's current cursor, so
it never replays the trail's history. It drops the events of every session that no task binds,
because the adapter reaches sessions nixie doesn't work with.

A session's events can reach the trail before its task binds it. So after each of its starts, the
source reads a bound session's trail again from the cursor the task took at the spawn or the join,
the first time it sees that session bound, whether the task bound it before the start or after. It
dedupes on each event's adapter key, so an event that more than one read delivers lands once.

An event of a bound session lands on the task's thread, unless the task no longer exists, has
stopped or has finished. It wakes the task when it is the session's end, an answer to a note, a note
left unanswered, or a state or note label in the wake set. The step forwards a waking state or note
to the report target, and an end outside the wake set reaches the report target only as the task's
report.

The trail doesn't carry every state change, so the atc adapter also reads a bound session's state
when the trail names the session and on a timer. After a restart, it reads each bound session that
has not ended at once. It emits only a change from the last state it read, and remembers that state
before the source commits the page, so a state that a failed delivery lost comes back only after a
restart or a new change. A session that atc no longer knows or has suspended reads as `gone`, which
ends nothing, because the session may still run out of sight.

An event's record keeps its state, note label or message reference outside its erasable fields,
because none of those is a person's text, so the step still sees a session's end after a forget
erases the event's text. [Forgetting](../core/forgetting.md) owns what a forget destroys.

## Messages and steers

A message to a task that binds its session, from the user or from another task, goes to the session
as a note, never as a steer, so a message can't change the session's course. Before the bind, the
step replies that the session didn't get the message. Only the assistant steers, through
`coding.steer`. The step never sends the task's brief as a note: a spawn sent it as the session's
prompt, and after a join it is a note for the assistant that the session never gets.

`coding.steer` and `coding.message` queue their action on the coding task's thread, so a pause of
the task holds the action until an attempt of it starts. The rules see the tool call only as
queuing, and each attempt as a send to the session. Each tool reads the task and its binding again
in the transaction that queues the action, so nothing queues behind a stop that cancelled the task's
actions.

The queue can resend a note under its idempotency key after an unknown outcome, within the limits
that [Actions](../core/actions.md) sets. A steer has no key, and a resend would type its text twice,
so the queue asks the user to settle an unknown steer. atc refuses a note while a young session's
message bridge attaches, so the adapter marks that refusal as one that can clear when it confirms
the session is young, and the queue tries the note again.

The session's answer goes to the task that sent the note's message, or to the report target for a
message from the user or from `coding.message`. An answer that arrives while a note waits on its
outcome waits in the binding for an outcome that names its note, and the step forwards it then only
if a forget has not erased it. The step drops an answer to a note that nixie never sent. When the
step reads that a steer or note got through, it sets the binding's hop to its turn's hop, and
session events delivered after that carry the hop. The step forwards each answer as a task message,
so a loop between a session and the assistant meets the hop limit of any other loop of task
messages.

## When the task ends

A session's end makes the step end the task as done, unless the task has unread waking input when
the step commits. The task's report is the session's last reply, marked as outside content, with its
start cut when it is long, or a line saying that the reply can't be read.

When the task ends any other way, nixie lets go of the session, and how the task got the session
decides what happens to it:

| The task                              | Its session                                                                                  |
| ------------------------------------- | -------------------------------------------------------------------------------------------- |
| joined the session                    | runs on as the user's, and nixie sends it nothing                                            |
| started the session, and was stopped  | gets a `coding.stop` action, which the user's rules decide, in the commit that lets go of it |
| started the session, closed or failed | gets a stop through the adapter at once, and stays bound until the stop answers              |

A failed direct stop leaves the binding in place. A sweep runs when the server starts and on a timer
after, and tries again to let go of each session that a stopped, closed or failed task still binds.
The sweep queues its stop with the same identity as the task's own end, so a sweep after an end that
already queued a stop queues no second one. The queue settles an unknown stop by reading the
session, and takes `ended`, `gone` and a session atc doesn't know as stopped.

A task can stop before any step reads its spawn's outcome. When that outcome is a readable success,
the sweep binds the spawned session from it, so the session still gets its stop. When a forget
erased the session's ID from the outcome, nixie can't find the session, so the sweep records once on
the task's thread that the session may still run, and sends the report target a task message, which
task messaging can refuse, asking it to find the session in the coding system's own list or join it.
