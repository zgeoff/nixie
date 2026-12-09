# Tasks

A task keeps its work and context between steps. A runner claims a step under a lease, works outside
the write transaction, then uses the lease to prove it can still commit. If the runner disappears,
another runner can retry from the last committed position. The user can pause a task at a step
boundary, interrupt work in progress, or stop the task by revoking its lease.

```mermaid
flowchart TD
    Eligible["Eligible task with an available lease"] -->|Claim starts a step| Step["Running step"]
    Step -->|Commit| Result["Ready, waiting, paused, done or closed"]
    Step -->|Record error| Error["Ready, waiting, paused or failed"]
    Step -->|Runner returns a held step| Held["Ready or paused"]
    Step -->|Lease expires and task stays eligible| Eligible
    Step -->|User revokes lease| Ended["Stopped or closed"]
    Result -->|Wake makes the task eligible| Eligible
```

A lease gives a runner temporary authority to write for a claim. The generation counts claims of the
same task. The step key names the next commit, and the step run ID combines the key and generation
to name one attempt at it. The inbox holds input addressed to the task, and its read cursor marks
how far the task has acknowledged it. A task run groups steps of a started task or a task from a
definition and records an outcome when it ends.

[Triggers](./triggers.md) covers what sends a wake. [Definitions](./definitions.md) covers where the
pinned instructions come from. [Conversation turns](./conversation-turns.md) covers assistant work
inside a conversation step. [Actions](./actions.md) covers side effects that outlive a step
transaction.

## Claims and leases

Start in `modules/tasks/src/task/projection/` for claims and task state, `modules/tasks/src/lease/`
for lease ownership and recovery, and `apps/server/src/part/` for the claim pools. The task
projection rebuilds progress and control state from the log. Live ownership stays in the lease row,
so rebuilding task state grants no lease. See [event log](./event-log.md) for projection recovery.

The server gives started tasks and enabled calls their own pools, so their steps leave capacity for
the conversation. A pool considers ready tasks and running tasks whose lease has expired or been
released. It waits out the retry delay and leaves work for excluded runners alone. Record commits
prompt another claim, while polling covers time passing without a record. Recheck eligibility inside
the claim transaction, since another runner can win between selection and claim. Share the task gate
rules between the filter and the recheck. A candidate barred by the gate is refused, and the test
build throws so a query that skipped the filter fails visibly.

When a claim starts a step, the lease and start commit together. Renewal extends the deadline for
the current unexpired holder and generation. A claim after expiry or release increments the
generation, even when the holder name is reused. The step key advances on commit, so a retry can
reuse the key. Use the generation with the key to identify the attempt. Check holder, generation,
and expiry inside the transaction that writes step results, so reclaim and commit cannot race.
Direct step writes such as sending a message or requesting a report check the active step key,
generation, and deadline in their own transaction. These writes can survive an interrupted attempt.
An abort can arrive late, so keep the checks at the write boundary.

If a runner reclaims an expired step, it records the old attempt as interrupted before starting the
next one. A pending pause can take effect there and release the lease without starting a step.
Before runners start after a server restart, nixie clears holders from older writer epochs and
returns projected running tasks to ready or honors their pending pause. The sweep records unfinished
starts as interrupted, then accounts for abandoned action attempts, fires overdue timers, and cleans
up stale sandboxes. Retries keep the previous cursor and session boundary. For effects already
attempted outside the transaction, use the action queue's recovery rules. See
[sandboxes](../connectors/sandboxes.md) for guest cleanup. Startup also readies waiting started
tasks that have unread waking input or lack a saved session boundary, so an unfinished brief can get
another step without an inbox message.

## Inbox and waits

Accepting input and making a task ready are separate decisions. Waking input moves a waiting task to
ready and records that input arrived even when the task is running, paused, or stopped. The inbox
writer refuses unknown tasks and tasks that are done, failed, or closed. Paused and stopped tasks
can still collect input for a resume or restart. A waking input to the conversation also clears its
claim delay.

A runner can read unread input and return the sequences it acknowledged. The commit rereads the
inbox in the write transaction and advances the cursor across the contiguous acknowledged prefix, so
an earlier gap cannot hide later input. Unread input can keep a disposable task from closing even if
it did not wake the task. Timers become durable with the commit and the timer loop rechecks that
they are pending before firing, so a concurrent stop or close can withdraw them.

A proposal can settle on another thread or before the raising step commits its wait. The task
projection wakes a waiting task when a settlement closes a waking wait. During commit, the runner
checks for unacknowledged settlements on waits the step opened or waits that woke since a start of
that step, so a missed answer can keep the task ready. Approval of a queued action leaves the wake
to the action's outcome. A task's own withdrawal of its proposal does not wake that task. See
[approvals](../policy/approvals.md) for how proposals settle.

The claim takes its wake cause from the lowest-hop waking input, or carries the previous hop when it
finds none. The hop counts task-to-task messages in an exchange. A waking message from the user or a
timer starts the hop at zero. A task message past the hop limit can arrive without waking its
recipient. A message to a task whose definition does not let it wake can wait for the next task run.
A message that requests a wake can pass the definition's wake rule if the recipient is running or
the message replies to the recipient's open wait, subject to the hop limit. A direct send requires a
live step and a listed recipient other than the sender. The writer checks that the body has text and
that any references to the user name messages the user wrote.

## Step endings

Find the step endings in `modules/tasks/src/step/` and `modules/tasks/src/task/`. A commit publishes
the step's records, action requests, waits, messages, timers, cursor, session boundary, and any task
run ending in one transaction with lease release. A refused outgoing message becomes a record on the
sender's thread. A result with a step key on one of its records or a timer without a finite due time
is invalid. The commit owns the unique step key, so a second commit for that key cannot publish a
second result. A runner that resolves a result inside the commit can read current state under the
lease check. Keep that work inside the transaction, which can roll back and retry.

| How the step ends                                                                | What the task keeps                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The runner commits more work                                                     | The commit initially selects ready and saves the cursor and boundary.                                                                                                                                                                                                                                                                                                                                                                           |
| The runner commits a wait                                                        | The commit initially selects waiting unless unread waking input or an unread wait settlement calls for another step.                                                                                                                                                                                                                                                                                                                            |
| The step commits an inbox hold                                                   | The commit initially selects waiting even with unread input. When a task from a definition has no task run to join or open, nixie can commit a hold without calling the runner. The hold can acknowledge fires this version cannot decode while leaving messages unread.                                                                                                                                                                        |
| The runner commits completion                                                    | The commit initially selects ready if there is unread waking input. Otherwise it selects done, or waiting for a definition's task. A report on the open task run changes completion to a wait when the runner leaves the task open.                                                                                                                                                                                                             |
| The runner returns a held step                                                   | If the claim still owns the running step, it records an interruption and releases the lease without advancing the cursor or counting an error. The task returns to ready or honors a pending pause.                                                                                                                                                                                                                                             |
| The step fails under the current feature hold or carries a gateway route refusal | The runner commits an empty continuation with the prior boundary, leaving input unread. The step key advances. A failure marked as occurring before the turn goes through the error path.                                                                                                                                                                                                                                                       |
| The runner throws or the commit rejects its result                               | The error path leaves the cursor and boundary in place. Ordinary tasks fail at the limit for consecutive errors and retry after a delay before then. The conversation backs off without that cutoff. For a conversation error that needs the user, the error path selects waiting unless waking input arrived during the step. A commit clears the error count. The conversation can also retry a step error explicitly while ready or waiting. |
| The runner loses its lease                                                       | The stale attempt cannot commit its result or an error. A stop or close records the end itself. An expired claim is recovered on reclaim or restart.                                                                                                                                                                                                                                                                                            |

A stale writer error during the step's work or commit escapes to the pool instead of counting as a
task error. The pool stops claiming when an error escapes its loop. During shutdown the pool stops
starting new work and gives work already running time to finish.

A task run ending can wait on final sandbox meter reads. The step or control write rolls back while
those reads are unsettled and retries after checking settlement outside the write transaction. Keep
that wait abortable for a step that loses its lease. A claim replacing an idle task run can leave
the work for the next claim while settlement is pending. The
[model gateway](../policy/model-gateway.md) owns those reads.

## Controls and holds

Apply the plan from `libs/task-control/src/` inside the write transaction that reads the task. This
keeps a competing commit from moving the task between validation and control. An unknown task,
unsupported control, or control that is invalid for the current state writes no control record.

A ready or waiting task pauses immediately. A running task records a pause request and keeps its
lease so it can finish the step. Keep the resulting ready or waiting state for resume, and let a
terminal result take effect on its own. The pause also takes effect during reclaim or restart
recovery when the running attempt was lost. Resume can withdraw a pending request while the step is
still running, or restore a paused task to its saved state. Unread waking input makes it ready. An
interrupt signals the current step and leaves its lease in place, so the runner can still commit.
The sandbox task runner can mark a turn cut by the user and continue it on a later step.

Stop and close free the lease and withdraw pending timers with the control record, so even a runner
that misses the abort cannot commit afterward. Both end the open task run and release waits the task
opened. Close also releases message waits on the task. Stop leaves those waits open because the task
can take more input and restart. Stop can withdraw proposals and cancels pending actions that have
yet to start an attempt. Restart from stopped or failed clears errors and retry delay and takes
account of unread waking work. The user's close control refuses the conversation and tasks from
definitions. A closed task keeps its records. The assistant's close tool requires a live step and
another started task that is neither ready nor running. Closing an already closed task through that
tool succeeds without writing a second close.

A pause of nixie is a gate on new claims. It leaves task rows and leases in place, so ready work can
accumulate while claims are held. Resuming a task under that pause can exempt it without changing
its task state. A task's own pause still needs to be cleared. A task run that reaches its limit can
commit the limit ending before a turn or after one. The ending pauses a ready or waiting task. An
ordinary resume or restart refuses an outstanding limit hold. The claim gate lets an eligible task
reach the opening check, which can record the pause and release the claim without starting a step. A
raise clears the hold and tries to resume the task. If the user stopped it meanwhile, it still needs
a restart. Feature holds such as the [spending stop](../policy/spending.md) also gate claims when
enabled. A pause exemption leaves feature holds and run limits in force.

## Task runs and reports

A started task's first-step retry joins its open task run. A task from a definition can exchange an
idle task run for one with an unused fire key in the claim transaction. Open waits and answers that
wake the current task run keep it from being replaced while it still needs to handle them. The fire
pins its definition version. If that version is missing, the claim leaves any idle task run intact.
A limit raise or restart can open a task run that carries work and usage from the prior one.

The assistant's report tool records a request while the step holds its lease. It refuses a second
request for the same task run and checks the fields against the pinned report shape. If a sandbox
step crashes after that request, its retry can finish the task run without asking the assistant to
report again. The ending records the report and any delivery in the transaction that ends the task
run.

During a commit, a report takes precedence over a limit. Without a report or limit, completion, a
first step that did no work, or a step that leaves neither work nor a way to wake can end the task
run. Stop, close, terminal failure, and replacement of an idle task run also end it. The end records
one report with the outcome, using a generated summary when there is no readable report request.
Delivery can wake the report recipient, leave a message for the next step, or keep the report on the
ended task run. A report can end the task run while the task stays open for further input. A
disposable task closes when a step ends its task run by reporting, by finishing without a report, or
by doing no work if it would otherwise wait and has read its input, has no open wait, and has no
pending pause. Keep a task open at a limit so the user can raise it.
