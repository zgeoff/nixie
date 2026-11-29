# Tasks

- Decisions: [0001](../../../decisions/0001-durable-layer.md),
  [0002](../../../decisions/0002-approvals.md),
  [0005](../../../decisions/0005-untrusted-conversation.md),
  [0011](../../../decisions/0011-sqlite-on-one-host.md),
  [0003](../../../decisions/0003-sdk-placement.md)

A task is durable work with its own context, such as "keep the backlog moving today", and nixie runs
each one as an explicit state machine over the [event log](event-log.md). A runner holds a lease on
a task and runs one step at a time, and a step is usually one model turn. A task that waits on a
proposal, a timer, a message or a trigger event holds no process, so it survives any restart or
deploy. The conversation routes your messages to tasks, each job run is a task, and a worker runs
inside one step, entirely inside its own imp.

## States

A task is in one state at a time, held in its row of the task state table.

| State     | Meaning                                            | Leaves on                              |
| --------- | -------------------------------------------------- | -------------------------------------- |
| `ready`   | Has unread input and no lease                      | A runner claims it                     |
| `running` | A runner holds its lease and runs a step           | The step commits, or the lease expires |
| `waiting` | Has open waits and no unread input                 | An event arrives for one of its waits  |
| `paused`  | Frozen in place by you                             | You resume it                          |
| `stopped` | Its task run ended by you, restartable             | You restart or close it                |
| `failed`  | Ended by an error that retries did not clear       | You restart or close it                |
| `done`    | Finished, with a final report to the conversation  | You close it                           |
| `closed`  | Ended for good, and still visible in the live view | Never                                  |

Each task has an inbox: the records addressed to it that it has not read, found by a read cursor on
the task row. Your messages, approvals, lapsed proposals, fired timers and action outcomes all land
in the inbox as records. nixie passes each inbox record's ID as the SDK message `uuid`, and a step's
commit marks only the records the SDK acknowledged reading. The cursor advances over contiguous read
records, so a crash before commit leaves the rest unread for the rerun.

A task's open waits each name what the task waits on: a proposal, a timer, your reply or a trigger
event. A task with open waits and other work to do stays `ready`, because a proposal never blocks
the work around it.

## Pause, stop and close

You control a task with 3 checked actions in the client, each with its own record:

- **Pause** freezes the task once the current step commits. Its proposals keep waiting, its queued
  actions hold, and no runner claims it. Resume returns it to `ready` or `waiting`. A started task
  that its limit paused resumes only when you raise the limit
  ([limits](../../../architecture/core/started-tasks.md#limits)).
- **Stop** ends the current task run. nixie aborts a running step, withdraws the task's open
  proposals and cancels its actions that have not started an attempt. An action with a started
  attempt runs to an outcome, which still reaches the record. Restart resumes the task from its last
  committed step through the same session branch that [crash recovery](#crash-recovery) uses.
- **Close** ends the task for good. A closed task takes no messages and starts nothing, and it stays
  in the live view.

## The pause

You can pause all of nixie at once, and a restore or a rollback starts nixie paused, so that
recovered tasks never act before you look. While nixie is paused:

- No task claim and no action attempt starts, retries and reconciliation included, except for a task
  you resume on its own.
- Inbox delivery, timers and outcome recording still run, so nothing is lost while work waits.
- No trigger fires. The first fire after the resume follows the catch-up rule.

A resume ends the pause for every task. A restore also lists the tasks that were midway through a
step or owned an action with no outcome, so you know what to check before you resume.

The restore command writes an incomplete-recovery marker outside the database before it replaces the
database. The next start pauses nixie and clears the marker before any runner starts, and startup
refuses to run any other way while the marker exists.
[Backup and restore](../deployment/backup-and-restore.md) and [upgrades](../deployment/upgrades.md)
use the pause.

## Steps and leases

A step is the unit of progress. A turn step runs `query()` with `resume` on the task's SDK session,
gives the model the inbox as its input, and ends at the result, so the SDK session checkpoints the
turn. A nixie step runs without the model, such as recording a lapsed proposal.

Each step commits its result, its records, the next state and the moved inbox cursor in one
transaction, keyed by task ID and step key. A second commit for the same key fails on the key, so a
step never commits twice.

A runner claims a task with a lease: a holder, an expiry, the
[writer epoch](../../../architecture/core/database.md#the-single-writer), and a lease generation one
higher than the last, set by a conditional `UPDATE … RETURNING` in a `BEGIN IMMEDIATE` transaction.
A lease lasts 60 s by default, and the runner renews it every 20 s. **Why:** renewing at a third of
the lease survives 2 missed renewals, and a dead runner frees its task within a minute. Every write
a step makes checks the generation, so a runner whose lease expired cannot commit.

## Waits

- **Proposals.** A tool that needs approval commits the proposal in its own transaction, so you see
  it at once, and returns "Waiting for approval as `<shortID>`" to the model under
  [0002](../../../decisions/0002-approvals.md). An approval that arrives before the step commits is
  already in the inbox, so the commit leaves the task `ready`. The open wait on a proposal is built,
  as [waits](../../../architecture/core/tasks.md#waits) covers.
- **Lapses.** A proposal lapses after 72 hours by default, settable per effect, and the lapse record
  joins the task's inbox. **Why:** 72 hours spans a weekend away, and an older approval is likely
  stale. A defer extends the lapse as [channels approvals](../channels/approvals.md) defines, never
  shortens it, and never extends it past the action's `deadlineAt`.
- **Timers.** A durable timer is a row with a due time and the record to write when it fires. A
  timer that fell due while nixie was down fires late, and its record holds both times, which feeds
  the report of late triggers.
- **Your messages.** nixie writes each message to the log first. When the task is `running`, nixie
  also passes it into the live session with `streamInput()`; otherwise it waits in the inbox for the
  next turn. [The client](../channels/client.md) owns the delivery modes.
- **Trigger events.** The [trigger source](../channels/trigger-source.md) writes each event to the
  log and to every matching task's inbox in one transaction with its cursor. An event that arrives
  before a step registers its wait stays eligible from the sequence the step captured, so
  registering a wait never loses an event.

## Routing from the conversation

The conversation is a task that never closes, flagged as the conversation, on the same state
machine, leases and recovery. It lives in a long-lived imp that stays awake, as
[conversation turns](../../../architecture/core/conversation-turns.md#the-guest-and-its-sandbox)
describes. Your messages land in its inbox by default, and a message you send while a task is open
in the client goes straight to that task. A question to you is an ordinary message that ends the
turn, and your reply starts the next one.

The conversation works with tasks through 3 tools: `task.start` starts a task with a brief,
`task.message` sends an existing task a message, and `tasks.list` lists the tasks. Each turn carries
no task list, and nixie writes no routing record of its own. A task message names the messages of
yours it passes on in its on-behalf-of IDs. A start also chooses the task's model, persona, memory,
tools, report mode and limits, within bounds that code checks, as
[start options](../../../architecture/core/started-tasks.md#start-options) covers.

## Messages between tasks

Tasks and the conversation talk to each other with task messages. A task finds the others with
`tasks.list`, which gives each task's name, state, brief, last activity and the task it waits on,
and sends with `task.message`. A message has a kind: progress, question, request, report, reply or
chat. A report back to the conversation is a task message of kind report, which the conversation
reads in its next turn. The conversation follows the same wait rules as every other task: a question
or a request it sends marks it as waiting on the receiver. A wait is a mark that `tasks.list` shows,
never a state, so the conversation keeps answering you while it waits.

- **Record.** Each message is a `task_message` record on the receiver's thread, with the source
  `task:<sender>`. Its body is erasable, so a forget removes it.
- **Receiver.** The receiver sees the message in a `<task-message>` block that names the sender and
  says the message is not from you. The block also gives the message's age, its hop and whether a
  reply would wake the sender.
- **Waits.** A question or a request marks the sender as waiting on the receiver until a reply that
  names it arrives. The wait clears when either task finishes, fails or closes.
- **On behalf of.** A message lists the IDs of the messages you typed that it passes on. nixie
  refuses any other ID, and stores the list for the consent check to read.
- **Memory.** The memory content gate never takes the body of a task message as your words, so a
  quote that only a task message holds backs no memory.

A task is wakeable when a message wakes it. Every started task is, and a definition's task is when
its version declares it. A task that is not wakeable is asleep while it waits: a message to it waits
unread until its next task run, so the sender gets `woke: false` with a note that says so. Such a
task never finishes, so a wait on it would stay open until a reply that may never come. A question
or a request to it therefore marks no wait, and its note tells the sender that a reply, if any,
arrives as a new message. A message to such a task while it runs wakes it inside its open task run,
opens a wait for a question or a request, and gets no note, because the task reads it in its next
step. The list tool shows `wakeable`, the state `asleep`, and the next run of an asleep task that
has a schedule.

### Silent turns

The `turn.end_silently` tool lets a turn send nothing. The conversation and every
[started task](../../../architecture/core/started-tasks.md) have it.

The model calls the tool when only a task message or a timer woke the turn and nothing needs saying,
as the tool's description asks. nixie then keeps none of the turn's text: the text the model wrote
before or after the call never reaches the log, and you get no reply. A task sends task messages
only through `task.message`, so for a task the tool is the way to end a turn without one. Every
other tool call in the turn takes effect, a `task.message` call included. **Why:** without the tool,
a model with nothing to say still writes a reply or a task message, and your conversation fills with
them.

nixie refuses the call when the turn holds a message from you, and the model reads the refusal as
the tool's answer and replies. A turn holds each message that opened it, and each message that nixie
passed into it while it ran, as [Waits](#waits) describes. A message from you that lands after the
call stays unread, and it wakes the conversation or the task for a turn that answers it.

The tool stays in the tool list on every turn, so the list never changes and the prompt cache holds.
The turn's `model.turn_ended` record marks the turn silent, and the client shows its step as ended
with no reply.

### Hops

Two tasks that answer each other would wake each other forever, so each step carries a hop count. A
step woken by you, a timer, a schedule or an outside event is hop 0. A message is its step's hop
plus 1, and a step woken by several records takes the lowest hop among them. A message past
`tasks.messaging.hopLimit`, 20 by default, is still delivered but wakes nobody:

- **Sender.** The tool answers with a note that the message did not wake the receiver, and that
  sending it again adds to the count.
- **Receiver.** At its next wake the receiver reads the held messages, oldest first, under a line
  that counts them and says whether its reply would wake the sender.
- **You.** The first held message of a step writes a `task.exchange_limited` record on the sender's
  thread. It names both tasks and the count, and says which of them waits on the other. The
  dashboard shows it with a link to the exchange.

## Job runs

A job is a definition: a schedule or trigger, instructions, a tool list and allowed destinations.
When its trigger source starts a job run, nixie creates a task with the job's definition version
pinned for the task's life. The job run can call only the tools on the job's list, and the first
build treats every job run as untrusted. The list pins each connector tool to the connections the
job may use, within the connections its creator may use, and a connection added later never joins
the job, as the [connection argument](../connectors/connector.md#the-connection-argument) covers.

Every job run gets its trigger details in its context: when it was scheduled, when it started,
whether it is a catch-up, and which scheduled times were skipped. **Why:** a morning report that
starts at 10:40 can say so, and the model never guesses when it was meant to run.

Beside the trigger details, a job run gets the
[status line](../connectors/tools.md#what-the-model-learns-about-a-connection) for the connections
pinned on the job's list that are `needs_consent`, `disconnected`, `failing` or `expiring`. The line
leaves out the model credential, because a job run can do nothing about it. **Why:** a job run is
untrusted and nobody watches it, so the line is its only way to report what it could not do. Without
the line, a job run that finds a tool missing makes something up or fails without a reason.

A job run starts whatever the status of its pinned connections. It does what it can, and its result
says what it skipped and why. **Why:** a part of a report has value, so a morning report without
Gmail still has the calendar, and the repeated skip in each result reminds you to reconnect.

A job run missed while nixie was down gets one catch-up when the latest missed time is within half
the job's interval. Otherwise nixie skips it and reports the skip. Each job can set its own rule.
**Why:** running every missed time floods you after an outage, while skipping them all loses a
report that is still useful an hour late.

## Workers

A worker is disposable work behind one tool call, such as "read this page and return the price". It
runs inside the calling step, has no conversation, and returns a result to its caller.

Each worker run gets its own imp through the
[sandbox adapter](../../../architecture/connectors/sandboxes.md), and the whole worker runs inside
it: the model loop and any code it runs. The imp's one credential grant is the model credential of
the worker's [model profile](models.md), limited to that profile's host, as
[sandboxes](../../../architecture/connectors/sandboxes.md) describes. The worker reaches anything
else through nixie's tools on the host, where the destination limits apply. A worker holds a subset
of its caller's tools, so delegation only narrows. Its transcript becomes records whose parent is
the tool call, and nixie destroys the imp when the tool call returns.

A minimal image per kind of work keeps a fresh worker's start short, as the
[imp worker spike](../../../../research/imp-worker-start/README.md) measured.

A worker run stops at the first of its limits: 10 min of wall time, 25 model turns, 2,000,000 tokens
or $2 of model cost by default, each settable per tool. **Why:** a worker answers one narrow
question, so a worker run past these limits is looping, and the caller gets an error it can act on.
These limits sit inside the [budgets](../policy/budgets.md).

A worker is not durable: a rerun of its step starts a new worker, and the action queue keeps it from
repeating an action.

## Crash recovery

A crash stops the steps in flight, and a restart resumes every task from the log. Recovery runs only
in a process that holds the
[writer lock and a new writer epoch](../../../architecture/core/database.md#the-single-writer).
nixie finishes any pending session cleanup before any runner claims work, as
[forgetting and the live session](../../../architecture/memory/context.md#forgetting-and-the-live-session)
covers. Recovery:

1. Expires every lease claimed under an older writer epoch. A task without a pause or a recovery
   hold returns to `ready`.
2. Marks each step that started without a commit as interrupted, with a record.
3. Marks each action that started an attempt without a recorded result as unknown, under
   [actions](../../../architecture/core/actions.md).
4. Fires every timer that fell due while nixie was down.
5. Destroys every sandbox of a step that no longer runs, through its recorded sandbox adapter, and
   keeps the imp of each started task that is not done or closed.

Each step commit records the SDK session's last chain entry as the task's session boundary. The
rerun calls `query()` with `resume`, `resumeSessionAt` at that boundary and `forkSession: true`,
which drops everything after the boundary and writes to a new session ID. **Why:** a plain resume
keeps the interrupted turn's partial work and its prompt, so the model would answer from a turn that
never committed
([resume at a boundary](../../../architecture/core/sdk-contract-suite.md#the-probes)). A task that
crashes in its first step has no boundary, so its rerun starts a fresh session from the task's
brief.

A rerun never resumes at a boundary that a compaction of the session passed. When the session's
transcript holds a `compact_boundary` entry after the boundary, the rerun rebuilds the session from
the event log before it calls `query()`. A lost or invalid transcript already takes that rebuild, as
[opening a new session](../../../architecture/core/conversation-turns.md#opening-a-new-session)
covers, and [GEO-2779](https://linear.app/zgeoff/issue/GEO-2779) plans the compaction case and the 2
errors below. The rerun takes the same rebuild when `query()` ends in `error_during_execution` with
a message that starts `No message found with message.uuid of:` or
`Resume rejected by --resume-drops-turn:`. **Why:** a compaction that came after any uncommitted
entry drops the boundary from the chain that a resume loads, so the resume fails the same way on
every try. Where the compaction kept the boundary, the resume works, but the model continues from a
summary that the SDK wrote and that the event log never holds
([resume after a compaction](../../../architecture/core/sdk-contract-suite.md#the-probes)).
[Compaction](../../../architecture/core/compaction.md) turns the SDK's auto-compaction off and
clears the boundary when nixie's compactor commits, so the guard covers a compaction that nixie's
compactor did not run.

The rerun gives the model the unread inbox plus the status of each proposal and action the
interrupted step started. A repeat call matches by action hash against everything started under the
step's key and everything still open or unknown in the task, and returns the existing proposal or
outcome instead of a second one. The [crash tests](crash-tests.md) confirm that a resumed turn never
repeats an action that ran.
