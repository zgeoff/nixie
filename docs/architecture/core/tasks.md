# Tasks

A task is a durable piece of work that nixie runs one step at a time, and the conversation is one of
them. In each step, a claim loop takes the task's lease, hands the task's runner the unread part of
the task's inbox, and commits what the runner returns in one write transaction. The task's state
lives in rows that projections fold from records in the event log, and nixie never replays a step's
work to rebuild that state, so a task survives a crash, a restart or a deploy at any point between
two records. The design follows from one rule: a step's result counts only when its commit finds the
lease the step was claimed with still current. A step that lost its lease, through a crash, an
expiry, a stop or a close, commits no result, and the task's next step reads its inbox again from
the saved read cursor.

```mermaid
stateDiagram-v2
  [*] --> ready: started
  [*] --> waiting: created for the conversation or a definition
  ready --> running: claim starts a step
  running --> ready: lease lost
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

The diagram shows the common paths. A stop also comes from ready, waiting and paused, a restart can
go back to waiting as a resume can, and an explicit retry of the conversation or the start sweep in
[wake-ups](#wake-ups) moves a waiting task to ready. Which states a close takes depends on the task
and on who closes it, as [controls](#controls) says.

A claim loop is one loop in the server that claims a task, runs its step, and claims again; the
server runs several in pools. The task's runner is the code that does a step's work for one kind of
task, such as the conversation runner or the sandbox runner, and the runner registry in
`modules/tasks/src/runner/` picks it for each task. The inbox is the set of records on the task's
thread that a step reads as input, such as the user's message, a fired timer, an action's outcome or
a message from another task. The read cursor marks where the task's unread inbox begins: the task
has read every inbox record up to it. A task run is one stretch of a task's work, from the claim
that opens it to the record that ends it, as the [glossary](../../glossary.md) says.

[The event log](./event-log.md) owns the single writer, write transactions and projections that this
doc builds on. [Conversation turns](./conversation-turns.md) owns what a conversation step does
inside its turn, and [actions](./actions.md) owns the action queue and how the restart sweep
recovers an action's attempts. [Definitions](./definitions.md) owns task definitions and the fires
of their triggers.

## Kinds of task

The kinds differ in which pool claims them, which controls they take and how a step error ends:

- The conversation never closes and never fails. A step error moves it back to ready after a
  backoff, or to waiting when the failure waits for the user, and the first waking inbox record
  after the error clears the backoff, so the user's next message is never held behind a retry delay.
- A started task is one that another task started, such as one the assistant started from the
  conversation. It fails once its step errors in a row reach the error limit, and a task run's end
  can send its report to its starter, as [task runs](#task-runs) says.
- A definition's task is the one task a task definition owns, and nixie never closes it. Where a
  started task would be done, a definition's task waits for the next fire, and a fire revives it
  when it failed and nothing else holds it, so one failed task run never stops a schedule.
- A runner's fixed task, such as a system task that a module creates by a known ID, runs on that
  runner and takes the controls that runner lists.

The server runs three pools of claim loops. The conversation and the fixed tasks share one pool,
started and definition tasks claim through a second, and calls claim through a third when the calls
feature is on. A long step of a started task then never holds every claim loop while the
conversation waits. Keep each new kind of task in the pool its latency needs, and size the pools in
the server's config.

A started or definition task can name its runner in its created record, and takes the default runner
when it names none. A task whose runner no claim loop runs, such as a coding session's task while
the coding feature is off, is never claimed, though a control or the start sweep can still change
its state. A task that names a runner this release does not define fails each step, until the error
limit fails the task.

## Leases and generations

A task's first claim creates its lease row, and the row outlives every later claim. A claim takes
the row when it has no holder or its expiry has passed, and adds one to its generation. The
generation therefore names one claim, and two claims of the same task never share it. The commit's
check matches the holder, the generation and an unexpired time together, so a claim loop that slept
through its own expiry fails the check even after it wakes and its renewal runs.

The claim loop renews the lease several times in each lease length while the step runs. One missed
renewal leaves the lease standing, and a claim loop that died frees its task within one lease
length. A renewal that finds the lease lost, or that fails to write, aborts the step's signal, and a
runner must stop its work on that signal.

Check the lease inside the same write transaction as the write it guards, before the write. The
writer's `BEGIN IMMEDIATE` serializes that check against every claim, so no claim can land between
the check and the write. The step's commit, its error record, and the writes a step makes before its
commit, such as a live reply or an action the step creates, check the lease this way, though a tool
call's record is written with no check. A call that starts, messages or closes a task names its step
by its step key and lease generation, and the host refuses it unless that step is still the task's
started step under an unexpired lease of that generation, so a step that lost its task acts on no
other task.

Each server start raises the writer's epoch, and every claim stores the epoch it was made under. The
writer refuses a write transaction from an older epoch, so an old process that still runs writes
nothing. The restart sweep frees every lease stored under an older epoch at once, without waiting
for it to expire. It moves each task it finds running back to ready, or to paused when a pause was
requested. It records each started step as interrupted in a later transaction, so a crash between
the two leaves that step for the next sweep.

## Steps and their keys

A step's key is the task's ID and its count of committed steps plus one, so a step that runs again
after a lost lease, a crash or a held claim gets the same key, under a new generation. The log
stores each step key once, on the step's commit record, and a second commit of the same key fails. A
record a runner returns must carry no step key of its own, and the commit refuses one that does. A
rerun of a step can read more input and ask for different effects, so make each outside effect of a
step recognisable as a repeat by its step key, as the queue does when it finds a runner action with
the same task, step key and action hash.

The commit writes the step's result in one transaction, after its lease check: the step's records,
its queued actions, its messages to other tasks, the waits it opens, its timers, the new read
cursor, the end of the task run, an automatic close, and the freed lease. A crash before the commit
leaves none of it, but the writes the step made before its commit stay, such as a live reply, a task
it started or a message it sent through a tool. The next step then finds those records after the
saved read cursor.

A step's commit moves the read cursor only over the unbroken run of inbox records that the step
acknowledged, counted from the old cursor, and a log reset can move it too. A record the step did
not acknowledge stays unread. A runner may acknowledge input that arrived during the step, but must
acknowledge only what its turn took in. A waking record left unread turns a `wait` or `done` result
into ready, while a `hold` result stays waiting.

## How a step ends

| The step                                  | What commits                                 | The task's next state                                                 |
| ----------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------- |
| returns `continue`                        | the result                                   | ready                                                                 |
| returns `wait`                            | the result                                   | waiting, or ready with unread waking input or a wait that closed      |
| returns `hold`                            | the result                                   | waiting, even with waking input unread                                |
| returns `done`                            | the result                                   | done; ready with unread waking input; waiting for a definition's task |
| throws                                    | a step error record, and any failure records | ready after the retry delay, waiting for the user, or failed          |
| throws because a hold stands              | an empty commit, with no step error          | ready                                                                 |
| is held by the gate before its model turn | no commit; interrupted and lease records     | ready                                                                 |
| loses its lease                           | nothing                                      | what the stop, close or next claim set                                |

A pause requested during the step turns a next state of ready or waiting into paused, and leaves
done and failed as they are. When the open task run already has a report, a `done` result counts as
`wait` unless the runner marks the step final, so the task waits for its starter's next message, or
goes to ready on unread waking input. A step that ends with no work left can also end the task run
and close a disposable task, one marked to close once its work is done, as [task runs](#task-runs)
says.

A step error counts toward the error limit only when the step itself failed. An error from the step
or its commit that carries the model gateway's refusal at a route's limit, or that comes while a
hold that a feature adds stands, such as the spending stop, commits as `continue` with nothing in
it, and resets the step error count to 0. The task keeps its unread input, and the claim filter
passes over it for as long as the gate holds it. An error the runner marks as raised before its
model turn always counts. [Spending](../policy/spending.md) owns the spending stop.

A commit that ends a task run first takes a final meter read of each sandbox the task run read.
While the model gateway can't be reached, the step's transaction stays uncommitted, though each
final read already taken stays. A step that loses its lease during that wait commits nothing, as in
every other case.

## Controls

The user's controls, and the tools that close a task, change a task only through a record that a
control writes in a write transaction with the check of the task's state. The web client and the
server share one check of which control each state takes, in `libs/task-control/`, so the client
never offers a control that the state bars. The server also refuses a control the task's runner
lacks, such as a pause of a call, and a close of the conversation or a definition's task. The close
tool closes only another started task that is not ready or running.

- A pause of a ready or waiting task moves it to paused at once, and stores the state that a resume
  returns it to. A pause of a running task only records the request, because the step still holds
  the lease: the step's commit or error record carries the pause out, and a claim or the restart
  sweep carries it out for a step that lost its lease.
- A resume returns a paused task to ready when waking input is unread, because only a waking record
  moves a waiting task, and otherwise to its stored state, or to ready when none is stored. A resume
  of a running task withdraws its pause request.
- A stop frees the lease in its own transaction, so the running step's commit fails its lease check
  even when the runner ignores its abort. It stores ready for a task it stops while running. It also
  withdraws the task's pending timers and open proposals, credits the charges of its cancelled
  actions, and ends its task run as stopped.
- A restart returns a stopped or failed task to its stored state by the same rule as a resume, with
  its step errors back at 0.
- A close is final, and frees the lease and withdraws the timers as a stop does.
- An interrupt asks the running step's runner to cut its model turn short, and the step still
  commits what it has.

A task that a limit holds refuses a resume and a restart. The user raises the limit instead, and the
raise clears the hold and resumes the task, or leaves it stopped when the user stopped it meanwhile.

## The task gate

The task gate answers whether a task may go on, as open or as held with one reason. The reasons, in
order of precedence, are these: the task ended (done, stopped, failed or closed), a hold that a
feature adds, nixie's pause, a reached limit, and the task's own pause. Each caller has its own rule
for each reason. A task claim skips a task held for every reason but the limit. A trigger aimed at
the conversation heeds only nixie's pause and the features' holds. An action skips nixie's pause and
the features' holds, and skips an action with no started attempt while its task is paused or at a
limit. A caller that names itself sees only the reasons it heeds, so a reason it passes never hides
one it heeds: an ended task never hides nixie's pause from an action. [Actions](./actions.md) owns
what happens to an ended task's actions.

Every claim query filters with the SQL form of the same checks the gate reads, so a held task at the
head of the order never hides another task's work. The claim then reads the gate again inside its
transaction. A candidate that the gate bars there means a claim query that skipped the filter: the
test build throws, and a release refuses the claim. Add a hold through the list of hold sources that
the server fills at start, and never by editing a claim query, so the gate and every filter stay the
same predicate. A feature that is off adds no hold source.

A task at a reached limit passes the claim filter on purpose. When nothing else holds it and it has
no open task run, its claim opens no task run and writes the pause, so the task shows as paused with
its limit. Nixie's pause holds every task that no resume of its own exempts, and
[releases](../platform/releases.md) owns that pause.

## Wake-ups

A waking inbox record, or a waking close of a wait, moves a waiting task to ready, and the tasks
projection makes that move in the transaction that writes the record. Two other paths move a waiting
task with no such record: the conversation's explicit retry, and the start sweep at the end of this
section. The user's message, a fired timer, an action's outcome and a trigger's fire wake a task. A
dictated draft, a queued approval, the restore notice and a message sent with no wake land in the
inbox without waking it, and the task reads them at its next step. A feature that adds a kind of
inbox record decides whether a record of that kind wakes the task.

A step's timers go into its commit, and a timer fires by writing a record on the task's thread, so
the task wakes through its inbox like any other input: a waiting task goes to ready, and a paused or
stopped task stays as it is. A timer loop outside the claim pools fires the timers that fall due,
and the restart sweep fires those that fell due while nixie was down. A stop or a close withdraws
the task's pending timers.

A step that raises a proposal opens a wait on it, and the proposal's settlement closes the wait and
wakes the task, with two exceptions: an approved action wakes it later through its outcome, and a
task's withdrawal of its own proposal never wakes it. A settlement can land while the task runs, on
another thread, and in no inbox of the task, so the commit of a step that returns `wait` checks for
a wait that closed during the step, and moves the task to ready. [Approvals](../policy/approvals.md)
owns proposals and their settlement.

A hop counts the handoffs from task to task in one exchange. Each message between tasks carries a
hop, one more than the hop of the step that sent it, and the claim gives its step the lowest hop
among the waking records unread at that moment, or the task's last hop when none is. The user's
message and a timer start again at hop 0. A message past the hop limit lands without a wake, and the
sender's thread gets one notice per sending step and recipient, so two tasks that message each other
stop waking each other.

At each start, the server moves to ready each started task that waits with unread waking input or
with no session yet. Such a task has work, and without this sweep it would wait for a message that
may never come.

## Task runs

A task has at most one open task run. The claim that starts a step opens one, in the claim's
transaction, when the task has none and the task's policy calls for one, such as on unread waking
input or after a raise or a restart. The task run stores its limits and its report target as it
opens. A rerun of the first step finds the task run open and opens no second one.

A task run ends in the transaction of the record that caused the end, so a task run's end and its
cause always commit together. A task run ends when the step reports, reaches a limit, finishes, or
does no work in its first step, and when the task is stopped, closed or failed. A task that no input
can wake also ends its task run once it has nothing to wait for, while a wakeable task's idle task
run stays open. The end sends the report to the target as a message, unless the report mode is none,
the end found no work, or the target finished, closed the task itself or was never set. The report
waits for the target's next turn when its mode or the hop limit says so.

A task run that ends at a limit pauses the task and holds it at that limit until the user raises it,
and sends the target a separate notice when the report did not wake it. A disposable task closes
when its task run ends for any cause but a limit, a stop, a close or a failure, while it waits with
no unread input, no open wait and no pending pause. A limit end never closes a task, so the user can
raise the limit and let it go on.

A definition's task opens a task run for each fire. A fire that arrives while the open task run is
still working, or while a task run waits to open, is skipped and recorded, as
[decision 0022](../../decisions/0022-a-busy-task-skips-a-fire.md) says. An idle open task run ends
at the claim that opens the new fire's task run.
