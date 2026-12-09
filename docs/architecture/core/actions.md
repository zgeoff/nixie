# Actions

nixie queues actions so a task can ask for a change and learn its outcome later. The queue records
an attempt before nixie lets a tool make the change. If the attempt has no recorded result, the
provider may already have acted. nixie needs a reason to send again, because a second send can make
the same change twice.

```mermaid
flowchart TD
    Q[Action queue] --> C[Attempt check]
    C -->|Hold| Q
    C -->|Deny| R[Recorded outcome]
    C -->|Proceed| A[Recorded attempt]
    A --> P[Provider call]
    P --> R
    P -->|Retry scheduled| Q
    A -->|Result unknown at recovery| U[Settle an unknown outcome]
    P -->|Ambiguous result| U
    U -->|Retry| Q
    U --> R
```

An attempt is one try to carry out an action. The provider is the service that carries out the
change.

[Tool calls](../connectors/tool-calls.md) covers how the assistant's call reaches the queue. The
[decision point](../policy/decision-point.md) owns policy decisions, and
[approvals](../policy/approvals.md) owns the questions that authorize a call. [Tasks](tasks.md) owns
leases and the inbox that receives action outcomes.

## Action queue

Keep the queue rebuildable from the [event log](event-log.md), so a runner can pick up work after
the process that queued it has gone. The actions module in `modules/actions/` owns the queue and its
attempt and outcome records. When a tool call's wait for a reply ends, the queue keeps the work.

The queue accepts a call allowed by policy only from the step that still holds the task's lease.
Apply an approval to its action in the transaction that records the user's answer, so a repeated
answer leaves the same action in place. Queue runner actions in the runner's write transaction. When
a rule allows a call against a budget, commit the charge with the action so concurrent callers share
the same limit. If the charge fails, the call can ask instead.

For allowed calls and runner actions, match repeats by task and action hash. Keep matches from the
same step eligible after settlement or cancellation. Across steps, reuse a match while it is pending
or unknown and uncancelled. A later step can therefore repeat a settled action on purpose. The hash
of a tool call covers its destinations as well as its tool and arguments. Keep recognizing older
hashes that omit destinations so work queued before that change can still resume.

## Attempts

Action runners claim due work under an action lease. An in-turn call runs under the task step's
lease, and approval or a user-requested retry can wake the task to run it. Require the worker's
lease when recording an attempt's start or result. If the worker loses its lease during the call,
the attempt stays open for recovery.

When nixie can replay a call, the attempt check in `apps/server/src/action/` uses the queued
arguments to apply current policy, including edits saved at queue time. It reuses the stored
context, destinations and consent answer, so a retry does not ask the consent checker to judge the
same message again. A runner action uses its own declared effects and the task as caller. The check
lets a non-runner action through when it finds no stored call to recheck. The execution path still
needs readable queued arguments.

A denial stops even an approved action. An ordinary ask can reuse the approval. A routine approval
needs a new question when the check returns an always-ask verdict, which can happen when a versioned
tool changes. Preserve the tool version from the call or latest question and the first attempt's
definitions snapshot on later connector attempts. If a connector action needs a fresh passkey tap,
it can wait for one even after approval.

Recheck the deadline and holds when recording the start, because either can change during policy
evaluation. A task stop cancels its pending actions that have yet to start. A task pause or limit
can leave started actions eligible for another attempt, subject to nixie's pause and feature holds.
Pause and limit checks count an action from the task's end hook as started. When a tool coordinates
holds by admitting calls, take admission in the transaction that records the start. If a hold
arrives before admission, roll back the start. If it arrives after admission, let the call finish.

## Outcomes

A connector success stores its result with the outcome. A call inside a turn can link to its
existing tool result. Keep queued arguments and connector result details erasable so
[forgetting](forgetting.md) can remove them. An attempt to send fails if it cannot read the queued
arguments.

After a retryable refusal, honor the retry schedule and any later retry time from the provider. A
final refusal or a retryable refusal with no retries left fails the action. A timeout or exception
from the connector can mean the provider acted, so treat it as unknown and keep any budget charge.
The caller sees work in progress during automatic recovery. When nixie needs the user to settle the
outcome, it records the unknown and delivers it to the task's inbox.

## Idempotency keys

An idempotency key is the value a provider uses to recognize a repeated request. The queue's first
key is the action ID. A scheduled retry after a refusal advances the queue's key because the
provider can remember the refusal under the old one. After an ambiguous attempt, give the connector
the same queue key on a retry or check. For an automatic retry by key, require the connector to
declare idempotency and measure retention from the first attempt under the queue's key. Check the
window again before rechecking policy, because it can expire while the retry waits.

## Settling an unknown outcome

For a scheduled read-only check, wait until a negative answer is trustworthy. A check that finds the
effect completes the action. A negative answer allows another attempt if the connector permits it
and retries remain. An inconclusive check goes to the user. nixie also asks when the connector
offers neither a usable key nor a check, the retry schedule runs out, or the action reaches its
third consecutive unknown.

Accept an answer while the action is waiting for the user. A retry returns the same action to
pending and goes through attempt checks again. It keeps the key and clears the streak of unknown
outcomes, so the automatic retry's expiry check does not bar the user's choice. The answer endpoint
can still refuse a retry based on a feature's records or require a passkey. The user can confirm the
effect, say it did not happen, or drop the action. Saying it did not happen fails the action and
credits the budget charge. Dropping closes the action as failed and keeps the charge because the
provider may already have acted.

## Restart sweep

Before starting its runners, the server clears stale leases and records interrupted task steps.
Settle open attempts after those steps and before processing late timers, so resumed work sees the
recovered action state. The sweep can fail an action and credit its charge if a feature proves the
attempt stopped before reaching the provider. Otherwise it records the unknown or schedules recovery
using the connectors available at startup. The recovery write closes the open attempt, so rerunning
the sweep skips closed attempts.

A worker that reclaims an open attempt during normal operation also settles it before sending again.
An interrupted call recovered inside a task step goes straight to the user, because that path has no
connector to check or retry it.
