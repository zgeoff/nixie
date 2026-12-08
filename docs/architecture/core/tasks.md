# Tasks

A task is a durable piece of work that nixie runs one step at a time, and the conversation is one of
them. In each step, a claim loop takes the task's lease, hands the task's runner the unread part of
the task's inbox when the step has work for it, and commits the step's result in one write
transaction. The task's state lives in rows that projections fold from records in the event log, and
nixie never replays a step's work to rebuild that state, so a task survives a crash, a restart or a
deploy at any point between two records. The design follows from one rule: a step's result counts
only when its commit finds the lease the step was claimed with still current. A step that lost its
lease, through a crash, an expiry, a stop or a close, commits no result, and the task's next step
reads its inbox again from the saved read cursor.

```mermaid
stateDiagram-v2
  [*] --> ready: started
  [*] --> waiting: created for the conversation or a definition
  ready --> running: claim starts a step
  running --> ready: restart sweep
  running --> ready: commit with more to do
  running --> waiting: commit that waits
  running --> done: commit that finishes
  running --> ready: step error under the limit
  running --> failed: step error at the limit
  waiting --> ready: waking inbox record
  ready --> paused: pause
  waiting --> paused: pause
  running --> paused: commit after a pause request
  paused --> ready: resume
  paused --> waiting: resume
  running --> stopped: stop
  stopped --> ready: restart
  failed --> ready: restart
  done --> closed: close
  stopped --> closed: close
```

The diagram shows the common paths. A task whose lease expired stays running until another claim
takes it. A stop also comes from ready, waiting and paused, a restart can return to waiting as a
resume can, and the states a close takes are under [controls](#controls).

A claim loop is one loop in the server that claims a task, runs its step, and claims again. The
task's runner is the code that does a step's work for one kind of task, such as the conversation
runner or the sandbox runner. The inbox is the set of records on the task's thread that a step reads
as input, such as the user's message, a fired timer, an action's outcome or a message from another
task. The read cursor marks where the task's unread inbox begins. A task run is one stretch of a
task's work, from the claim that opens it to the record that ends it.

[The event log](./event-log.md) owns the single writer, write transactions and projections that this
doc builds on. [Conversation turns](./conversation-turns.md) owns what a conversation step does
inside its turn, and [actions](./actions.md) owns the action queue. [Definitions](./definitions.md)
owns task definitions and the fires of their triggers.

## Kinds of task

The kinds differ in which pool claims them, which controls they take and how a step error ends:

- The conversation never closes and never fails. A step error moves it back to ready, with its claim
  delayed by a backoff, or to waiting when the failure waits for the user, and the first waking
  inbox record after the error clears the backoff, so the user's next message is never held behind a
  retry delay.
- A started task is one that another task started, such as one the assistant started from the
  conversation. It fails once its step errors in a row reach the error limit, and a task run's end
  can send its report to its starter.
- A definition's task is the one task a task definition owns, and nixie never closes it. Where a
  started task would be done, it waits for the next fire, and a fire revives it when it failed and
  nothing else holds it, so one failed task run never stops a schedule.
- A runner's fixed task, such as a system task that a module creates by a known ID, takes the
  controls that its runner lists.

The conversation and the fixed tasks claim through one pool of claim loops, and started and
definition tasks through another, so a long step of a started task never holds every claim loop
while the conversation waits. Calls claim through a third pool when the calls feature is on. Keep
each new kind of task in the pool its latency needs.

A task whose runner the server leaves out of every claim loop, such as a coding session's task while
the coding feature is off, is never claimed, though a control or the start sweep can still change
its state.

## Leases and generations

A task keeps one lease row across all its claims. A claim takes the row when it has no holder or its
expiry has passed, and adds one to its generation, so two claims of the same task never share a
generation. The commit's check matches the holder, the generation and an unexpired time together, so
a claim loop that slept through its own expiry fails the check when it wakes, as its renewal does.

The claim loop renews the lease several times in each lease length, so one missed renewal leaves the
lease standing, and a claim loop that died frees its task within one lease length. A renewal that
finds the lease lost, or fails to write, aborts the step's signal, and a runner must stop its work
on that signal.

Check the lease inside the same write transaction as the write it guards, before the write. The
writer's `BEGIN IMMEDIATE` serializes that check against every claim, so no claim can land between
the check and the write. A step's commit, its error record, and its writes before the commit, such
as a live reply, check the lease this way, though a tool call's record is written with no check. A
call that starts, messages or closes a task names its step by step key and lease generation, and the
host refuses it unless that step still holds an unexpired lease of that generation, so a step that
lost its task acts on no other task.

Each server start raises the writer's epoch, and the writer refuses a write transaction from an
older epoch, so an old process that still runs writes nothing. Every claim stores its epoch, and the
restart sweep frees each lease from an older epoch at once, and moves each running task back to
ready, or to paused when a pause was requested. The sweep records each started step as interrupted
in a later transaction, so a crash between the two leaves that step for the next sweep.

## Steps and their keys

A step's key is the task's ID and its count of committed steps plus one, so a step that runs again
after a lost lease, a crash or a held claim gets the same key, under a new generation. The log
stores each step key once, on the step's commit record, and a second commit of the same key fails. A
rerun of a step can read more input and ask for different effects, so make each outside effect of a
step recognisable as a repeat by its step key and what it asks for, as the action queue does.

The commit writes the step's whole result in one transaction, after its lease check, with the new
read cursor, any end of the task run, and the freed lease, so a crash before the commit leaves none
of it. The writes the step made before its commit stay, such as a live reply, a task it started or a
message it sent through a tool.

A step's commit moves the read cursor only over the unbroken run of inbox records that the step
acknowledged, counted from the old cursor, so a record the step did not acknowledge stays unread. A
runner may acknowledge input that arrived during the step, but must acknowledge only what its turn
took in.

## How a step ends

| The step                                  | What commits                                 | The task's next state                                                        |
| ----------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------- |
| returns `continue`                        | the result                                   | ready                                                                        |
| returns `wait`                            | the result                                   | waiting, or ready with unread waking input or a wait that closed with a wake |
| returns `hold`                            | the result                                   | waiting, even with waking input unread                                       |
| returns `done`                            | the result                                   | done; ready with unread waking input; waiting for a definition's task        |
| throws                                    | a step error record, and any failure records | ready after the retry delay, waiting for the user, or failed                 |
| throws because a hold stands              | an empty commit, with no step error          | ready                                                                        |
| is held by the gate before its model turn | no commit; interrupted and lease records     | ready                                                                        |
| loses its lease                           | nothing                                      | what the stop, close or next claim set                                       |

A pause requested during the step turns a next state of ready or waiting into paused, and leaves
done and failed as they are. When the open task run has a report, or the step returns one, a `done`
result counts as `wait` unless the runner marks the step final, and follows the `wait` row.

A step error counts toward the error limit only when the step itself failed. An error from the step
or its commit that carries the model gateway's refusal at a route's limit, or that comes while a
hold that a feature adds stands, such as the [spending](../policy/spending.md) stop, commits as
`continue` with nothing in it and resets the step error count to 0. The task keeps its unread input,
and the claim filter passes over it while the hold stands. An error the runner marks as raised
before its model turn always counts.

A commit that ends a task run first records a final meter count for each sandbox the task run read,
and stays uncommitted while a sandbox it must ask can't be reached, so a task run never ends
unmetered.

## Controls

A control, whether the user's or a tool that closes a task, changes a task only through a record
that it writes in one write transaction with the check of the task's state. The web client and the
server share one check of which control each state takes, in `libs/task-control/`, so the client
never offers a control that the state bars. The server also refuses a control the task's runner
lacks, such as a pause of a call, and a close of the conversation or a definition's task. The close
tool closes only another started task that is not ready or running.

- A pause of a running task only records the request, because the step still holds the lease. The
  step's commit or error record carries the pause out, or a claim or the restart sweep does for a
  step that lost its lease. A pause of a ready or waiting task moves it to paused at once, and
  stores the state that a resume returns it to.
- A resume returns a paused task to ready when waking input is unread, because only a waking record
  moves a waiting task, and otherwise to its stored state, or to ready when none is stored. A resume
  of a running task withdraws its pause request.
- A stop frees the lease in its own transaction, so the running step's commit fails its lease check
  even when the runner ignores its abort. It stores ready for a task it stops while running, and
  withdraws what the task left pending, such as its timers and open proposals, and ends its task run
  as stopped.
- A restart returns a stopped or failed task to its stored state by the same rule as a resume, with
  its step errors back at 0.
- A close is final, and frees the lease and withdraws the timers as a stop does.
- An interrupt cuts the running step's model turn short when the turn's harness supports it, and the
  step still commits what it has.

A task that a limit holds refuses a resume and a restart. The user raises the limit instead, and the
raise clears the hold and resumes the task, or leaves it stopped when the user stopped it meanwhile.

## The task gate

The task gate answers whether a task may go on, as open or as held with one reason. The reasons, in
order of precedence, are these: the task ended (done, stopped, failed or closed), a hold that a
feature adds, nixie's pause, a reached limit, and the task's own pause. Each caller heeds its own
subset: a task claim heeds every reason but the limit, and a trigger or an action heeds another set.
A caller that names itself sees only the reasons it heeds, so a reason it passes never hides one it
heeds: an ended task never hides nixie's pause from an action. [Actions](./actions.md) owns what
happens to an ended task's actions, and [releases](../platform/releases.md) owns nixie's pause.

Every claim query filters with the SQL form of the same checks the gate reads, so a held task at the
head of the order never hides another task's work. The claim then reads the gate again inside its
transaction, and a candidate that the gate bars there means a claim query that skipped the filter:
the test build throws, and a release refuses the claim. Add a hold through the list of hold sources
that the server fills at start, and never by editing a claim query, so the gate and every filter
stay the same predicate.

A task at a reached limit passes the claim filter on purpose. When a claim takes it while nothing
else holds it and it has no open task run, the claim opens no task run and writes the pause, so the
task shows as paused with its limit.

## Wake-ups

A waking inbox record, or a waking close of a wait, moves a waiting task to ready, and the tasks
projection makes that move in the transaction that writes the record. Only the conversation's
explicit retry and the start sweep at the end of this section move a waiting task to ready with no
such record. A feature that adds a kind of inbox record decides whether it wakes the task. A record
that does not wake, such as a dictated draft or a message sent with no wake, waits for the task's
next step.

A timer fires by writing a record on the task's thread, so the task wakes through its inbox like any
other input, and a paused or stopped task stays as it is. The restart sweep fires the timers that
fell due while nixie was down.

A step that raises a proposal opens a wait on it, and the proposal's settlement closes the wait and
wakes the task, except that an approved action wakes it later through its outcome, and a task's
withdrawal of its own proposal never wakes it. A settlement can land while the task runs, in no
inbox of the task, so the commit of a step that returns `wait` checks for a wait that closed with a
wake during the step, and moves the task to ready. [Approvals](../policy/approvals.md) owns
proposals and their settlement.

A hop counts the handoffs from task to task in one exchange. Each message between tasks carries one
more hop than its sender, and the user's message and a timer start again at hop 0. A waking message
past the hop limit lands without a wake, and the sender's thread gets one notice per step and
recipient, so two tasks that message each other stop waking each other.

At each start, the server moves to ready each started task that waits with unread waking input or
with no session yet, because such a task has work and would otherwise wait for a message that may
never come.

## Task runs

A task has at most one open task run. The claim that starts a step opens one, in the claim's
transaction, when the task has none and the task's policy calls for one, such as on unread waking
input or after a raise or a restart, so a rerun of the first step finds the task run open and opens
no second one. The task run stores its limits and its report target as it opens.

A task run ends in the transaction of the record that caused the end, so a task run's end and its
cause always commit together. A task run ends when the step reports, reaches a limit, finishes, or
does no work in its first step, and when the task is stopped, closed or failed. A task that no input
can wake also ends its task run once it has nothing to wait for, while a wakeable task's idle task
run stays open. The end sends the report to the target as a message, unless the report mode is none,
the end found no work, or the target finished, closed the task itself or was never set.

A task run that ends at a limit pauses the task and holds it at that limit until the user raises it,
and sends a target that is still open a separate notice when the report did not wake it. A
disposable task, one marked to close once its work is done, closes when its task run ends for any
cause but a limit, a stop, a close or a failure, while it waits with no unread input, no open wait
and no pending pause. A limit end never closes a task, so the user can raise the limit and let it go
on.

Each fire opens a task run of the definition's task. A fire that arrives while the open task run is
still working, or while a task run waits to open, is skipped and recorded, as
[decision 0022](../../decisions/0022-a-busy-task-skips-a-fire.md) says. An idle open task run ends
at the claim that opens the new fire's task run.
