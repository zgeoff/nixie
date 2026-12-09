# Actions

nixie queues actions so a task can request a change and receive the outcome later. nixie records
each attempt before calling the tool that makes the change. If the attempt has no recorded result,
the provider may already have acted. Retry only when you have a reason to send the request again,
because a second request can make the same change twice.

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

Follow the assistant's call to the queue in [Tool calls](../connectors/tool-calls.md). See how nixie
applies [policy](../policy/decision-point.md) and asks for [approval](../policy/approvals.md). Find
task leases and the inbox for action outcomes in [Tasks](tasks.md).

Before you change how nixie queues, attempts, or recovers actions, trace the affected action in the
code from the queue to its outcome. Check what happens if an attempt has no recorded result.

## Action queue

Keep the queue rebuildable from the [event log](event-log.md), so a runner can pick up work after
the process that queued it exits. The actions module owns the queue and its attempt and outcome
records. The action stays queued when the tool call stops waiting for a reply.

Queue a call allowed by policy only from the step that still holds the task's lease. Apply an
approval to its action in the transaction that records the user's answer, so a repeated answer
leaves the same action in place. Queue runner actions in the runner's write transaction. When a rule
allows a call against a budget, commit the charge with the action so concurrent callers share the
same limit. If the charge fails, the call can ask instead.

For allowed calls and runner actions, match repeats by task and action hash. Keep matches from the
same step eligible after settlement or cancellation. Across steps, reuse an uncancelled match while
the action is pending or its outcome is unknown. A later step can repeat a settled action on
purpose. The hash of a tool call covers its destinations as well as its tool and arguments. Keep
recognizing older hashes that omit destinations so work queued before that change can still resume.

## Attempts

Action runners claim due work under an action lease. An in-turn call runs under the task step's
lease, and approval or a user-requested retry can wake the task to run it. Require the worker's
lease when recording an attempt's start or result. If the worker loses its lease during the call,
the attempt stays open for recovery.

When nixie can replay a call, apply current policy to the queued arguments, including any edits
saved when the call was queued. Reuse the stored context, destinations and consent answer so a retry
does not ask the consent checker to judge the same message again. For a runner action, use its
declared effects and treat the task as the caller. If an action came from outside the runner and has
no stored call to recheck, let it pass the attempt check. Require readable queued arguments before
sending.

Stop the action on a denial even if the user approved it. You can reuse the approval if the check
returns an ordinary ask. If the check returns an always-ask verdict and the user gave a routine
approval, ask again. A change to a versioned tool can trigger that verdict. Preserve the tool
version from the call or latest question and the first attempt's definitions snapshot on later
connector attempts. If a connector action needs a fresh passkey tap, it can wait for one even after
approval.

Recheck the deadline and holds when recording the start, because either can change during policy
evaluation. When a task stops, cancel its pending actions that have yet to start. When a task pauses
or reaches a limit, let started actions remain eligible for another attempt, subject to nixie's
pause and feature holds. When checking a pause or limit, count an action from the task's end hook as
started. When a tool coordinates holds by admitting calls, admit the call in the transaction that
records the start. If a hold arrives before admission, roll back the start. If a hold arrives after
admission, let the call finish.

## Outcomes

When a connector succeeds, store its result with the outcome. For a call inside a turn, you can link
to the existing tool result. Keep queued arguments and connector result details erasable so
[forgetting](forgetting.md) can remove them. Fail the send attempt if you cannot read the queued
arguments.

After a retryable refusal, honor the retry schedule and any later retry time from the provider. Fail
the action if the refusal is final or no retries remain. If the connector times out or throws an
exception, treat the outcome as unknown and keep any budget charge because the provider may have
acted. The caller sees work in progress during automatic recovery. When nixie needs the user to
settle the outcome, nixie records it as unknown and delivers it to the task's inbox.

## Idempotency keys

An idempotency key is the value a provider uses to recognize a repeated request. Use the action ID
as the first key. Advance the queue's key for a scheduled retry after a refusal because the provider
can remember the refusal under the old key. After an ambiguous attempt, give the connector the same
queue key on a retry or check. For an automatic retry by key, require the connector to declare
idempotency and measure retention from the first attempt under the queue's key. Check the window
again before rechecking policy, because it can expire while the retry waits.

## Settling an unknown outcome

Schedule a read-only check late enough to trust a result that finds no effect. If the check finds
the effect, complete the action. If it finds no effect, retry only if the connector permits another
attempt and retries remain. Ask the user if the check cannot tell whether the change happened. Ask
also when the connector offers neither a usable key nor a check, the retry schedule runs out, or the
action reaches its third consecutive unknown outcome.

Accept an answer while the action is waiting for the user. If the user chooses to retry, return the
same action to pending and run the attempt checks again. Keep the key and reset the count of
consecutive unknown outcomes. The user can choose to retry after the automatic retry window expires.
The answer endpoint can still refuse a retry based on a feature's records or require a passkey. The
user can confirm the effect, say it did not happen, or drop the action. If the user says the effect
did not happen, fail the action and credit the budget charge. If the user drops the action, close it
as failed and keep the charge because the provider may already have acted.

## Restart sweep

Before starting its runners, the server clears stale leases and records interrupted task steps.
Settle open attempts after that cleanup and before processing late timers, so resumed work sees the
recovered action state. If a feature proves that the attempt stopped before reaching the provider,
the server can fail the action and credit its charge. Otherwise, record the outcome as unknown or
schedule recovery using the connectors available at startup. Close the attempt in the recovery write
so the server skips it when it reruns the sweep.

A worker that reclaims an open attempt during normal operation also settles it before sending again.
When recovering an interrupted call inside a task step, ask the user to settle the outcome because
the task step has no connector to check or retry the call.
