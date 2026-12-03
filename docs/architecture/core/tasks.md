# Tasks

A task is a durable piece of work that runs one step at a time, and its whole history is records on
its own thread of the [event log](./event-log.md). A step reads the task's unread inbox, does its
work, such as one model turn, and commits its records and the task's next state in one transaction.
A crash before the commit leaves the task as it was, and the next step runs that work again. The
conversation is itself a task, with a fixed ID, that waits for the user's messages. Work that the
user might want to talk to, or that waits for something, is a task, and any other work is a
[worker](../../glossary.md) behind one tool call. The tasks module owns tasks, their inbox and their
timers.

[Leases and the restart sweep](./leases-and-restart-sweep.md) covers how a claim takes a step and
what a restart does. The [glossary](../../glossary.md) defines a task run and a lease.

## States

```mermaid
stateDiagram-v2
  [*] --> ready: a task is created with its brief message
  [*] --> waiting: the conversation is created
  ready --> running: a claim takes a step
  running --> ready: the step commits with work left, or throws
  running --> waiting: the step commits with nothing unread, or the conversation's step throws an error that waits for the user
  running --> done: the step commits as done
  running --> failed: 3 steps in a row throw
  failed --> ready: a restart, or a server start for a conversation that an older release left failed
  waiting --> ready: a record lands in the inbox, a settlement closes a wait, a server start revives a started task with work left, or the user retries the conversation's failed turn
  running --> paused: the step ends after a pause
  ready --> paused: a pause
  waiting --> paused: a pause
  paused --> ready: a resume
  paused --> waiting: a resume
  running --> stopped: a stop
  ready --> stopped: a stop
  waiting --> stopped: a stop
  paused --> stopped: a stop
  stopped --> ready: a restart
  stopped --> waiting: a restart
  closed --> [*]
```

A task's row in the tasks [projection](../../glossary.md) holds its state, and every change of state
is a record in the log, so a rebuild of the projection gives the live rows. Most such records sit on
the task's thread, and a settlement that closes a [wait](#waits) can sit on another. Every state but
closed can move to closed, which the diagram leaves out, as
[pause, stop and close](#pause-stop-and-close) describes. A running task whose runner died stays
running until a claim or the restart sweep takes it back
([leases and the restart sweep](./leases-and-restart-sweep.md)).

## The inbox

A task's inbox is the records on its thread whose kind is input for it: a message from the user, a
fired timer, an action's outcome, or a message from another task. A step's own records share the
thread and stay out of the inbox.

Every inbox record wakes the task, except a task message in one of these cases, which
[task messages](./task-messages.md) explains:

- its receiver runs only on its schedule;
- its sender sent it with no wake;
- the hop limit held it back.

A reply that answers a message wait wakes its asker in each of these cases, as [waits](#waits)
explains.

The restore notice is the other exception: it is an inbox record that wakes no step. The
conversation reads it with the user's next message.

The tasks projection keeps the sequence of the newest waking record on the task's row, and a waiting
task becomes ready in the same transaction that writes the record. The same write ends the
conversation's retry wait, so the user's next message gets a try at once.

nixie refuses inbox input for a task that does not exist or has finished, which means done, failed
or closed, because no step would read the input. A done or closed task never runs again. A failed
task refuses input until a restart returns it to ready.

A step reports the inbox sequences it read. Its commit moves the read cursor forward over them,
oldest first, and stops at the first sequence the step did not read. A record past that gap stays
unread, so a step that skipped a record sees it and the records after it again. A `log_reset` record
on a task's thread moves the read cursor up to itself, so a message still unread at a
[reset of the conversation](./event-log.md#resetting-the-conversation) never starts a turn.

## Steps

The server supplies the step function, and the tasks module runs it. A claim takes a task's lease
and records the step's start, with a step key made of the task's ID and the number of the step. The
number counts committed steps, so the step after a crash keeps the key of the step the crash lost,
and the claim first records that lost step as interrupted. A step that runs a model turn can return
the session boundary it reached, the last entry of the Agent SDK session, and the commit stores it
on the step's record. The next step receives the boundary of the last commit, and
[conversation turns](./conversation-turns.md#resume-and-fork) covers how a turn forks the session
there.

A rerun of an interrupted step starts a turn that reads the status of the proposals and actions the
interrupted attempt started. The turn carries it as a `task-state` system message, with the actions
that the step key queued and the proposals created since the interrupted attempt began. A repeat
call still matches by action hash, so the model never queues a second action. When the session
cannot be resumed at the boundary, the rerun rebuilds it from the log instead, and the first turn of
the new session carries the answer of every proposal and the status of every action, each named by
its short ID, as [opening a new session](./conversation-turns.md#opening-a-new-session) says. The
rerun rebuilds when the session is missing from the guest's disk, when the transcript holds a
compaction after the boundary, and when `query()` fails on the resume with a message that drops a
turn.

A step commit writes the step's records, the moved read cursor, any timers the step asked for, and
the task's next state, all in one transaction that checks the step's lease first and frees it last.
The commit record carries the step key, which the log holds unique, so a second commit for the same
step fails and changes nothing. The next state is ready when the step asked to continue or input
arrived while it ran, done when the step returned done, and waiting otherwise. Input that arrived
during a step makes the task ready whatever the step chose, because that input still needs a step to
read it.

A step of a runner that calls no model, such as the [coding runner](./coding-tasks.md), returns the
work it wants done in its result, and the step's commit does that work in the same transaction. The
commit queues each [action](./actions.md#actions-a-runner-queues) the step returned, and writes each
[task message](./task-messages.md) the step returned with the waits, the hop-limit hold and the wake
that every task message gets. When the message write refuses a message, such as one to a finished
task, the commit writes a `task.message_refused` record on the step's thread with the receiver and
the reason, and with no message body. A step marks its result final when the task is over, so a
report from it leaves a started task done in place of waiting for its starter's next message. A step
can also have its commit check again a fact the step read earlier. The step puts that check in its
result. The commit runs the check inside its transaction, after the lease check, and writes any
result the check returns in place of the step's own.

A runner can also act when its task ends, through an end hook that runs after a stop, a close or a
failure commits. The hook writes its records and queues its actions in one transaction of its own,
so a crash between the task's end and the hook's commit leaves the task ended with the hook's work
undone. The coding runner releases its session there, and its sweep finishes a release that a crash
cut short. The runner can add fields of its own to each of its tasks in the `task.list` result, such
as a coding task's session state.

A step that throws records its error and frees the lease, and the task waits a retry delay before
its next claim. The error's message is free text, so the record keeps it in its
[erasable fields](./erasable-fields.md), where the web UI shows it on the failed step and a forget
can erase it. After 3 errors in a row, the task fails. A commit that refuses the step's result, such
as a timer with an invalid due time, counts as a step error too.

A lost lease counts as no error, and neither does a process that lost the writer lock. The runner
stops and commits nothing, because another runner or another process owns the work now.

Step errors never fail the conversation, because every deployment needs it to answer. Its wait
before each retry doubles with each error in a row, up to a cap. Each error record holds the count
of errors in a row, the count at which any other task would fail, and the retry time. Once the
conversation's count reaches that limit, the server reports the conversation's turns as failing in
its readiness report, and the web UI says that nixie is failing to answer. That part of the report
is advisory, so a deployment never stops sending requests to nixie for it. The next turn that
commits clears both. A database that an older release wrote can still hold a failed conversation. A
server start makes that conversation ready again with its errors cleared, because a failed task
never wakes.

A step can throw an error that names its reason, holds records and says whether its retry waits for
the user. The error record keeps the reason, and the error's records commit in the same transaction,
before it. The conversation's turn uses it for
[a call the model API refuses](./conversation-turns.md#a-call-the-model-api-refuses). When the error
waits for the user, the conversation waits instead of retrying, and its next step runs once a waking
record arrives or the user retries it. A waking record that arrived while the step ran makes the
conversation ready at once, because the record could not wake a running task. Any other task retries
such an error after its delay, as it retries every error.

### Retrying the conversation's failed turn

The user can retry the conversation's failed turn. The retry writes a revival record, which makes
the conversation ready with its errors cleared, so its next step runs at once, whether the failed
step waited for the user or for its backoff. The commit wakes the runners, as an inbox record does.
nixie refuses a retry unless the conversation's last step failed and no step of it runs, so a retry
never runs a turn twice.

## Waits

A task waits on a timer, a reply or a proposal. It has an open wait only while it waits on a reply
or a proposal. A wait on a trigger event is planned under
[GEO-1827](https://linear.app/zgeoff/issue/GEO-1827).

- **Replies.** A question or a request can open a message wait, whose record is the `task_message`
  record that sent it. A reply that names the question answers it, as
  [task messages](./task-messages.md#message-waits) describes. That reply wakes its asker even when
  no message wakes that task otherwise, because the asker waits for it inside its open task run.
- **Proposals.** A step that raised a proposal opens a wait on it in its commit. The commit writes
  one `task.wait_opened` record per proposal on the task's thread, before the commit record, and a
  proposal that the step lists twice gets one. The runner takes the proposals from the log: each
  `proposals.proposed` record on the task's thread after the step started, including an action's. A
  step result can also list proposals in `waits`, from any thread. The conversation opens no
  proposal wait, because it reads a settlement in the note of its next turn. A proposal commits in
  its own transaction, so it can settle, or lose the task as a proposer, before the step commits.
  The wait then opens already answered or released, because the fold of `task.wait_opened` looks for
  an earlier `proposals.settled` or `proposals.proposer_left` record. A step leaves its task
  `ready`, so the task runs again, when a wait it lists opens already closed by a record that wakes
  it. A reply or a settlement that readied a task whose task run waited keeps that task run, so a
  fire of another key does not replace it.
- **Answers.** The `proposals.settled` record of an approval, a decline or a lapse answers the wait.
  A withdrawal releases the wait, and so does a proposer that left a shared proposal.
- **Wakes.** Closing a wait wakes its task, except in these cases:
  - an action's approval, because the action's outcome wakes the task once the action has run;
  - a withdrawal by the task's own call, or the task leaving a shared proposal, because the task
    made that change itself, and a wake would start a model turn with nothing unread;
  - a release at the task's end, which the ends bullet below covers.

  An action's lapse lands in the task's inbox, because no action may be left to tell the task. The
  tasks projection moves the task of a wait that a settlement closes from `waiting` to `ready`,
  whichever thread the settlement lands on, because some settlements reach no inbox of the task,
  such as one on the conversation's thread. Such a task wakes with nothing new in its inbox. A task
  whose closing record is also in its inbox is already `ready`, so that record wakes it once. The
  wait's row in `task_waits` keeps the sequence of the record whose close woke the task. A wait can
  close while its task runs a step, or before the step lists it, and then the step's commit of
  `wait` leaves the task `ready`, unless the step read that record. A step that reads the answer and
  commits `wait` with no open wait leaves its task `waiting` with nothing unread, the idle state,
  until an inbox record wakes it.

- **Ends.** A stop, a close, a step that commits as done and a failure release every open wait of
  the task. Only an open wait moves, so an answered wait stays answered.

The `task_waits` projection holds one row per proposal wait, with the state `open`, `answered` or
`released`, and a rebuild of the log gives the same rows. A task has an open wait while it has a row
in `task_waits` in the state `open` or a message wait in the state `open`. nixie checks that one
fact to decide whether a step leaves the task run open, whether a task run of a definition is
`waiting_reply`, and whether a disposable task closes after its report. A step that commits with
nothing unread and no open wait ends the task run of a task that no message wakes, as
[started tasks](./started-tasks.md) describes.

## Pause, stop and close

The user controls a task with the pause, resume, stop, restart, close and interrupt
[checked actions](../channels/api.md) of the API. Each one writes its own record on the task's
thread. The tasks module checks each control against a transition table of the task's states. A
refused control writes nothing and returns the state it met.

While a step runs, its runner watches the task's thread for controls, so a stop or an interrupt
reaches the step at once.

- **Pause** of a ready or waiting task pauses it at once. A pause of a running task records a pause
  request, and the step runs on: its commit, its error or the restart sweep's reset of its lease
  then pauses the task in the same transaction. A paused task keeps the state it left, ready or
  waiting, and no runner claims it. A step that commits as done finishes the task, because a pause
  keeps only work that remains. A step error that uses up the task's tries fails the task, and the
  pause request ends with the step, so only a restart runs the task again.
- **Resume** of a paused task returns it to the state it left, or to ready when waking input arrived
  while it was paused. A resume of a running task withdraws its pause request. A resume refuses a
  started task that its [limit](./started-tasks.md#limits) holds. While nixie is paused, a resume
  exempts the task from nixie's pause, so that task runs alone. A task the user paused is resumed in
  the same transaction, as [pausing nixie](pause.md) describes. Resuming nixie ends every exemption,
  and a task the user paused stays paused after it. The [API](../channels/api.md#pausing-nixie), the
  host and the web client pause and resume nixie. A raise of a limit never exempts a task.
- **Stop** ends the current task run. It frees the lease, so the running step's commit fails as a
  lost lease, and the runner aborts the step at once. A stop withdraws the task's pending timers, so
  they never fire, releases each message wait that the task has open on another task, and withdraws
  each open proposal the task made, of every kind, in the transaction of the stop, so no card for a
  stopped task waits for an answer that can no longer act. A proposal that another task merged into
  stays open, as [memory writes](../memory/writes.md) describe, and its card then names no task. A
  call that asks after the stop fails, because its step no longer holds its lease. A stopped task
  takes inbox input and leaves it unread.
- **Restart** of a stopped task returns it to the ready or waiting state that the task saved when it
  last left one of them, the state that a pause keeps. A task paused before the stop therefore comes
  back ready or waiting, never paused. A restart of a failed task returns it to ready. Either goes
  to ready when waking input waits unread. The next step resumes the session from the last committed
  step, as a step after a crash does. A restart refuses a started task that its limit holds, as a
  resume does.
- **Close** ends a task for good, from any state but closed. It frees the lease, withdraws the
  pending timers and releases every message wait that names the task, on either side, and the inbox
  refuses later input. nixie refuses to close the conversation, because every deployment needs it to
  answer, but the conversation takes a stop and a restart. nixie also refuses to close a
  definition's task, as [task definitions](definitions.md#task-definitions) describes. The
  `closedBy` field of the `task.closed` record holds who closed the task: `owner` for the user's
  close control, `nixie` for the `task.close` tool, and `disposable` for the commit that closes a
  disposable task after its report. A record with no `closedBy` reads as `owner`. The
  [started tasks](./started-tasks.md#the-mark-and-closing) doc describes the tool and the
  auto-close. A close sends the closer no report message when the closer is the task run's report
  target: the report stays on the `task.run_ended` record, as a kept report does. A close by any
  other actor, and the auto-close, keep their message.
- **Interrupt** of a running task records the step it interrupts, and the runner fires the step's
  interrupt signal. A conversation turn then ends at the last entry of its Agent SDK session and
  commits as usual, as [conversation turns](./conversation-turns.md#interrupts) describes. A started
  task keeps the work that the interrupt cut, as
  [interrupted work](./started-tasks.md#interrupted-work) describes. A step that runs no model has
  no turn to end, and commits when it would have.

`task.list` gives the first line of each task's brief, and pages through the tasks in a byte budget
with a cursor. Its `taskID` input gives one task's whole brief. The
[started tasks](./started-tasks.md#the-listed-state) doc describes the tool.

`task.list_runs` lists the task runs that have ended, newest first, from the `task_runs` rows that
the `/tasks/ended` page reads, and needs no approval. It covers the task runs of started tasks and
of definitions, including a definition whose target is the conversation. Each entry gives the task,
its name, a source (`started`, `schedule` or `one-off`), the start and end times, an outcome and the
first line of the report, clipped to 200 characters. An entry whose report request marked the report
as outside content, such as a coding session's final reply, carries `reportSource: 'outside'`,
because the tool's reply holds no other mark of the source.

The outcome of a `task.list_runs` entry groups the stored end cause: `done` for `reported`,
`no_report` and `no_work`, `closed` for `closed` and `stopped`, and `failed` for `failed`, `limit`
and any cause no release knows. The ID of a task run is its report ID, the short ID that the
delivered report message carries, because the model never sees the UUID. A task that left the
definitions list keeps its name from the version its newest ended task run pinned. The filters are
`definition`, `outcome` and `since`. `cursor` pages in the order the task runs ended, and each page
fills to the byte budget of a recall page. Its `run` input gives one task run with the whole report,
its fields, the stored cause, the reason a failed task run failed, and its steps and turns. Only the
conversation holds the tool: a started task and a worker never hold it.

While a task is paused or closed, nixie claims none of its [actions](./actions.md) that have not
started an attempt, so a pause keeps the queued actions with the task. A stop
[cancels](./actions.md#cancelled-actions) each queued action that has not started an attempt, so a
restart never sends it, and an action with a started attempt runs on to its outcome.

## Task messages

One task reaches another with a task message on the receiver's thread. A message wakes its receiver
except in the cases that the [inbox](#the-inbox) lists. A question or a request can open a message
wait on the receiver, and a reply that answers that wait wakes its asker in every case.
[Task messages](./task-messages.md) covers the tools, the hop limit and the waits.

## Started tasks

The conversation starts a task through the start tool for work that needs its own context, can wait
or lasts beyond the turn, whether the user asked for it or the model saw it needed, and that no
listed task covers. [Started tasks](./started-tasks.md) covers the start and its options, the
sandbox runner that runs a started task's steps, and its limits.

## Workers

A model turn of the conversation, or of a started task whose start lists the tool and whose starter
holds it, calls `worker.run` with a question, an optional list of tools and an optional `model`. The
call starts one worker: a model loop in a sandbox of its own, with a fresh session and the question
as its only input. The call waits for the worker's last reply and returns it as the answer, with the
minutes, turns and tokens the worker used. A reasoning block that the model sends after its text is
not a reply, so the text before it stays the answer. The tool's description tells the model to use a
worker when it needs the answer in the same turn, and a task when the work can run on while the
conversation goes on.

The `model` option takes one of the [selectable models](./model-profiles.md#selectable-models) that
the start tool offers, with the same names and descriptions, and leaves out each entry with
`ask: true`. A worker that names a model runs on that model's profile. A worker that names none runs
on the worker role's profile. A call that names any other model gets an error sentence that lists
the choices and starts nothing. The option is absent when the deployment lists no selectable model.
`worker.run_started` holds the model ID and profile the worker ran on, and the task page's worker
line shows that model ID.

A worker holds only tools that its caller holds. It never holds a tool that starts a task, sends a
message, closes a task, lists tasks or task definitions, reports, ends a turn silently or starts a
worker, and it never holds a memory tool or a conversation-only tool. A call that names such a tool,
or one that its caller does not hold, gets an error sentence and starts nothing.

These limits stop a worker, each with a sentence that tells the caller which limit the worker
reached:

- `limits.workerRun` in the models config sets the minutes, turns, tokens and dollars. The config
  refuses a worker role whose profile sets no prices or no tool call wait, and a minutes limit that
  exceeds what the caller's tool call wait leaves.
- The limits, the price table and the gateway's count apply on the profile the worker runs on, and
  one pool of slots covers every model.
- A worker's dollar limit is the smaller of its own limit and what its caller's task run has left.
  Where a gateway counts the task's sandbox, the run asks the sandbox for its dollars when the run
  starts, and gets at most what the sandbox has left then. Workers that start together never get the
  same dollars, and the run starts no record, sandbox or slot when the sandbox gives none.
- `tasks.workerRuns` sets how many workers run at once, and whether a call past that cap waits for a
  slot or gets an error. With no setting, no cap applies.
- A call that the calling step's signal aborts rejects, so the step ends as it would for any call
  that loses its lease.

A worker run writes these records on its caller's thread, each with the calling `tool_called` record
as its parent: `worker.run_started`, one `worker.turn_ended` after each model call, and one
`worker.run_ended`. A run that starts at all writes its end record. The call's result and the
model's limit sentences state no dollar figure. A run that the gateway counted past its priced calls
also writes one `worker.gateway_charged` with the excess dollars, before `worker.run_ended`. However
a worker run ends, nixie writes the end record once, stops the worker's tool run, destroys its
sandbox and frees its slot. The destroy runs after the call has its result, and a destroy that fails
is tried again before the next worker creates its sandbox. A rebuilt session leaves the worker
records out.

A worker's model calls are the spend of no turn, and the task run's dollars add the dollars of each
of its worker runs, whichever step started it. Still, a worker run's planned dollars come off the
calling turn's budget while it runs, and what it charged stays off, so a worker can end the turn at
its dollar limit. [Sandboxes](../connectors/sandboxes.md#records-and-the-restart-sweep) covers how
the restart sweep removes the sandbox of a worker that a crash cut off.

## Timers

A step asks for timers in its result, and its commit sets them. A timer runner beside the task
runners fires each due timer in its own transaction, with a record on the task's thread that holds
both the due time and the fire time. A timer that fell due while nixie was down therefore fires
late, and its record shows by how much. The transaction checks the timer again before it fires it,
so a timer never fires twice. The fired record lands in the task's inbox and wakes the task.

Every wait, lease and timer reads one clock that the caller passes in, so a crash test sets and
advances time instead of sleeping. The log's writer carries the same clock, so every record's time
comes from it too.
