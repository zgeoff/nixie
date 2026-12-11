# Tasks

Nixie saves a task's work and context between steps. A runner claims a step under a lease, works
outside the write transaction, and checks the lease at commit. If the runner disappears, another
runner can retry from the last commit. The user can pause between steps. The runner keeps its lease
when the user interrupts a step. Nixie revokes the lease when the user stops the task.

```mermaid
flowchart TD
    Eligible["Eligible task with an available lease"] -->|Claim starts a step| Step["Running step"]
    Step -->|Commit| Result["Ready, waiting, paused, done or closed"]
    Step -->|Record error| Error["Ready, waiting, paused or failed"]
    Step -->|Runner returns a held step| Held["Ready or paused"]
    Step -->|Lease expires and task stays eligible| Eligible
    Step -->|Stop or close revokes lease| Ended["Stopped or closed"]
    Result -->|Wake makes the task eligible| Eligible
```

When you change task code, trace the affected step in the diagram and code. Check each write against
the rules below.

A lease is a runner's temporary authority to write for a claim. The generation is the claim count
for that task. The step key identifies the next commit. The step run ID combines the key and
generation to identify one attempt. Nixie stores input addressed to the task in its inbox and tracks
acknowledged input with a read cursor. A task run groups steps of a started task or a task from a
definition. Nixie records the outcome when the task run ends.

See [triggers](./triggers.md) for what wakes a task and [definitions](./definitions.md) for where
pinned instructions come from. See [conversation turns](./conversation-turns.md) for assistant work
inside a conversation step and [actions](./actions.md) for side effects that outlive a step
transaction.

## Claims and leases

Rebuild the task projection's progress and control state from the log. Keep live ownership in the
lease row so rebuilding task state leaves leases alone. See the [event log](./event-log.md) for
projection recovery.

Use separate pools for started tasks and enabled calls so their steps leave capacity for the
conversation. A pool considers ready tasks and running tasks whose lease has expired or been
released. The pool waits out retry delays and skips tasks for excluded runners. It checks for
eligible tasks after record commits and polls to catch tasks that become eligible without a commit.
Recheck eligibility in the claim transaction because the task can change after selection. Use the
same eligibility rules for selection and recheck. Nixie refuses ineligible tasks. The test build
throws if the filter admits one.

When a claim starts a step, commit the lease and the start record together. Renew a lease only for
its current holder and generation, before it expires. Increment the generation when claiming after
expiry or release, even when the runner uses the same holder name. Use the step key and generation
to identify an attempt because retries reuse the key until a commit advances it. Check the holder,
generation, and expiry in the transaction that writes step results so a runner cannot publish under
an expired or superseded claim. For direct step writes such as sending a message or requesting a
report, check the active step key, generation, and deadline in each write's transaction. These
writes can survive an interrupted attempt. An abort can arrive late, so keep the checks at the write
boundary.

When reclaiming an expired step, record the old attempt as interrupted before starting the next one.
If a pause takes effect during reclaim, release the lease without starting a step. Before runners
start after a server restart, nixie clears holders from older writer epochs and returns tasks marked
running to ready or honors their pending pause. Nixie records unfinished attempts as interrupted,
then accounts for abandoned action attempts, fires overdue timers, and cleans up stale sandboxes.
Keep the previous cursor and session boundary on retry. For effects attempted outside the
transaction, use the action queue's recovery rules. See [sandboxes](../connectors/sandboxes.md) for
guest cleanup. On startup, nixie moves waiting started tasks to ready when they have unread waking
input or lack a saved session boundary. Without a saved boundary, the runner can take another step
on an unfinished brief without an inbox message.

## Inbox and waits

Decide whether to accept input separately from whether to make a task ready. When nixie accepts
waking input, it moves a waiting task to ready and records the arrival even if the task is running,
paused, or stopped. The inbox writer refuses unknown tasks and tasks that are done, failed, or
closed. Nixie can still collect input for a paused or stopped task to read on resume or restart.
When nixie accepts waking input for the conversation, it clears the conversation's claim delay.

The runner returns the sequence numbers it acknowledged. Reread the inbox in the commit transaction
and stop the cursor before the first unacknowledged entry so later acknowledgments cannot skip
earlier unread input. Unread input can keep a disposable task from closing even if it did not wake
the task. Timers become durable with the commit and the timer loop rechecks that they are pending
before firing, so a concurrent stop or close can withdraw them.

A proposal can settle on another thread or before the step that raised it commits its wait. The task
projection wakes a waiting task when a settlement closes a wait that can wake it. At commit, check
for unacknowledged settlements on waits this step opened or waits that woke the task since an
attempt at this step began. Keep the task ready if it still has an answer to handle. When a proposal
approves a queued action, defer the wake until the action has an outcome. If a task withdraws its
own proposal, leave its readiness alone. See [approvals](../policy/approvals.md) for how proposals
settle.

When claiming a step, use the waking input with the lowest hop count as the reason for the wake.
Keep the previous hop count if there is no waking input. The hop count is the number of task-to-task
messages in an exchange. Start at zero for a wake from a user message or a timer. Nixie can deliver
a task message past the hop limit without waking the recipient. If the recipient's definition
disallows waking on messages, the message can wait for the next task run. Within the hop limit,
allow a message that requests a wake to override that rule if the recipient is running or the sender
is replying to the recipient's open wait.

To send directly, use a live step and choose a listed recipient other than the sender. The writer
checks that the body has text and that references to the user point to messages the user wrote.

## Step endings

Publish the step's records, action requests, waits, messages, timers, cursor, session boundary, and
any task run ending in the transaction that releases the lease, so a retry never sees a partial
result. Reserve the unique step key for the commit record so a second commit for that key fails. The
writer rejects result records with a step key and timers without a finite due time. Record refused
outgoing messages on the sender's thread. Resolve results that depend on current state in the
transaction that checks the lease. The writer can roll back and retry that transaction.

| How the step ends                                                              | What the task keeps                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The runner commits more work                                                   | Start with ready and save the cursor and session boundary.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| The runner commits a wait                                                      | Start with waiting unless waking input or a wait settlement is still unread.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Nixie holds the inbox                                                          | Start with waiting even if input is unread. If a task from a definition has no task run to join or open, nixie can commit the hold without calling the runner. Nixie can acknowledge fires it cannot decode and leave messages unread.                                                                                                                                                                                                                                                                       |
| The runner commits completion                                                  | Start with ready if there is unread waking input. Otherwise start with done, or waiting for a task from a definition. If the runner leaves the task open and has reported on the open task run, wait.                                                                                                                                                                                                                                                                                                        |
| The runner returns a held step                                                 | If the claim still owns the running step, record an interruption and release the lease. Leave the cursor and error count unchanged. Return the task to ready or apply its pending pause.                                                                                                                                                                                                                                                                                                                     |
| The step fails under the current feature hold or the gateway refuses its route | Commit an empty continuation with the prior session boundary. Leave input unread and advance the step key. If the failure is marked as occurring before the turn, handle it as an error.                                                                                                                                                                                                                                                                                                                     |
| The runner throws or nixie rejects the result at commit                        | Keep the cursor and session boundary. Retry ordinary tasks after a delay until they reach the limit for consecutive errors, then mark them failed. Mark a task failed at once when its error is final, such as an input the model API refused. Back off the conversation without that cutoff. If a conversation error needs the user, put the task in waiting unless waking input arrived during the step. Clear the error count on commit. Allow an explicit retry if the conversation is ready or waiting. |
| The runner loses its lease                                                     | Refuse the stale result or error. Record the step ending as part of stop or close. Recover an expired claim on reclaim or restart.                                                                                                                                                                                                                                                                                                                                                                           |

Let stale writer errors from the step or its commit reach the pool and leave the task's error count
unchanged. The pool stops claiming when an error escapes its loop. During shutdown, the pool stops
starting work and gives active steps time to finish.

When ending a task run, wait for final sandbox meter reads if they are still pending. Roll back the
step or control write while the reads are pending. Check whether they finished outside the write
transaction before retrying. Let the runner abort that wait if its step loses its lease. When
claiming a step to replace an idle task run, leave the work for the next claim if needed while the
reads are pending. See the [model gateway](../policy/model-gateway.md) for those reads.

## Controls and holds

Apply the control plan in the same write transaction that reads the task so a competing commit
cannot change the task between validation and control. Write no control record for an unknown task,
an unsupported control, or a control that is invalid for the current state.

Pause a ready or waiting task immediately. For a running task, record a pause request and keep the
lease so the runner can finish the step. Save the resulting ready or waiting state for resume, and
let a terminal result take effect. Apply the pause during reclaim or restart recovery if the running
attempt was lost. On resume, withdraw a pending pause if the step is still running. For a paused
task, restore the saved state or move it to ready if it has unread waking input. When the user
interrupts, signal the current step and keep its lease so the runner can still commit. The sandbox
task runner can mark a turn the user interrupted and continue it on a later step.

Revoke the lease when writing stop or close so a runner that misses the abort cannot commit.
Withdraw pending timers in the same transaction so they cannot fire afterward. When stopping or
closing a task, end the open task run and release waits that the task opened. On close, release
message waits on the task too. On stop, leave those waits open because the task can take more input
and restart. When stopping a task, cancel pending actions that have yet to start an attempt. Nixie
can withdraw proposals on stop.

When restarting a stopped or failed task, clear errors and retry delay and account for unread waking
work. If the user asks to close the conversation or a task from a definition, refuse the request.
Keep the task's records after close. To use the assistant's close tool, the assistant needs a live
step and another started task that is neither ready nor running. The tool succeeds for an already
closed task without writing a second close record.

When the user pauses nixie, block new claims and keep task rows and leases in place. Ready work can
accumulate while claims are blocked. During that pause, the user can resume a task to exempt it
without changing its task state. Clear the task's own pause separately.

Record a limit that a task run reaches before or after a turn, whether the task run ends at the
limit or with a report, and pause the task if it is ready or waiting. Refuse an ordinary resume or
restart while the limit hold is in place. Let an eligible task reach the check at step start, where
nixie can record the pause and release the claim without starting a step. When the user raises the
limit, clear the hold and try to resume the task. If the user stopped the task meanwhile, they still
need to restart it. Block claims under active feature holds such as the
[spending stop](../policy/spending.md). Keep feature holds and task run limits in force for tasks
exempt from the pause.

## Task runs and reports

When retrying the first step of a started task, join its open task run. For a task from a
definition, the runner can replace an idle task run with one with an unused fire key in the claim
transaction. Keep the current task run while there are open waits or waking answers to handle. Use
the definition version pinned by the fire. If that version is missing, leave any idle task run
intact. When the user raises a limit or restarts a task, nixie can open a task run that carries work
and usage from the prior one.

The assistant's report tool records a request while the step holds its lease. It refuses a second
request for the same task run and checks the fields against the pinned report shape. If a sandbox
step crashes after that request, the runner can finish the task run on retry without asking the
assistant to report again. On the loop harness, the task run stays open past the report until the
assistant's turn ends: a retry goes on with the turn, and the step that ends the turn ends the task
run. Record the report and any delivery in the transaction that ends the task run.

At commit, give a report precedence over a limit as the cause that the task run ends with. Without a
report or limit, nixie can end the task run on completion, after a first step that did no work, or
after a step that leaves neither work nor a way to wake. Nixie also ends the task run on stop,
close, terminal failure, or replacement of an idle task run. Record one report with the outcome and
generate a summary if there is no readable report request. Nixie can wake the report recipient,
leave a message for the next step, or keep the report on the ended task run. The assistant can
report to end the task run while leaving the task open for further input.

A report in a step that reaches a limit is the exception. That step ends the task run with the cause
`reported` even while a wait is open, delivers the report, and holds the task at the limit. Nixie
also sends the report's target a limit notice, because the report does not mention the limit. The
task stays paused until the user raises the limit, and a wait that settles or a message that arrives
meanwhile waits for that raise. For a started task, the first claim after the raise opens a task run
that carries the usage, as after a task run that ends at a limit. For a definition's task, the next
fire opens a fresh task run.

If a disposable task would otherwise wait, close it when a step ends its task run by reporting, by
finishing without a report, or by doing no work. Close it only if it has read its input and has
neither an open wait nor a pending pause. Keep a task open at a limit so the user can raise it.
