# Actions

An action is a tool call whose effects reach outside nixie, such as sending an email, labelling a
message or paying for a purchase. The tool call that the assistant makes does not do the work: it
puts the action on the action queue, and an action runner later attempts it against the provider,
the outside service that carries it out.

nixie cannot take back a second email or a second payment. So the queue never sends an action again
after an attempt that may have reached the provider, unless the provider can ignore the duplicate, a
check with the provider finds that nothing happened, or the user chooses to retry, as
[decision 0019](../../decisions/0019-never-retry-a-possibly-sent-action-blindly.md) records. The
rest of the queue follows from that rule: each attempt is recorded before the provider hears of it,
and an attempt with no recorded result becomes an unknown outcome that nixie settles before anything
is sent again.

```mermaid
stateDiagram-v2
  state "pending" as Pending
  state "attempt open" as Open
  state "done" as Done
  state "failed" as Failed
  state "reconciling" as Reconciling
  state "asked the user" as Asked
  state "cancelled" as Cancelled
  [*] --> Pending: queued
  Pending --> Open: attempt recorded
  Pending --> Cancelled: stop before the first attempt
  Pending --> Failed: denied, declined or past its deadline
  Open --> Done: success
  Open --> Failed: refused
  Open --> Pending: refusal that can clear
  Open --> Reconciling: no clear result
  Reconciling --> Pending: retry under the same key, or the check finds nothing
  Reconciling --> Done: the check finds it
  Reconciling --> Asked: nothing can settle it
  Asked --> Done: it happened
  Asked --> Failed: it did not happen, or dropped
  Asked --> Pending: retry
```

An attempt is one try at sending the action to its provider. It opens with a record in the event
log, written in its own transaction before the provider is called, and closes with its result. An
idempotency key is a value the provider stores with a request, so that a second request under the
same key does nothing. To reconcile an unknown outcome is to settle it in one of the 3 ways decision
0019 allows. A connector, the code that reaches one provider, declares for each of its tools which
way applies, or none.

The [event log](./event-log.md) owns the records an action writes and the projection that holds each
action's state, so change that state by writing a record, never by editing the row.
[Tasks](./tasks.md) own the leases that action runners claim, and the stops and pauses that hold an
action. The [decision point](../policy/decision-point.md) decides each call before it queues, and
decides it again before each attempt. [Approvals](../policy/approvals.md) own the proposals that
hold an action and the action hash, [spending](../policy/spending.md) owns the budget charge an
action carries, and [connectors](../connectors/connectors.md) own what each connector declares.

## Queue entries

A call that the decision point allowed queues its action in one write transaction that first checks
the step still holds its task's lease, so a step that lost its lease queues nothing. The action
takes a random ID that never changes for the action's life, across every attempt and retry. An
action that an approval queues takes the proposal's ID instead, so a second answer to the same
proposal finds the action already there.

A repeat call queues nothing new and gets the earlier action back. The queue counts a call as a
repeat when the same task holds an action with the same action hash that either came from the same
step, whatever its status, or is still pending or unknown and not cancelled. A step that a crash
ended reruns from its start and makes its calls again, so this rule is what stops a rerun from
sending an email twice. Keep both halves when you change it: the step half catches a rerun after the
action settled, and the open half catches the same call from a later step while the first is still
in flight.

The queued call's arguments sit in the erasable part of the queue record, so a forget can destroy
them. An action whose arguments are gone fails before any attempt, because the queue never sends a
guess. A call that a lift allowed charges the lift's budget in the same transaction as the queue
record. When the budget cannot take the charge, nothing queues and the user is asked instead, as
[spending](../policy/spending.md) describes.

The tool call waits a short time for the action to settle, and hands the assistant the result when
it does. Otherwise the assistant reads that the action is queued, under its ID. Every outcome lands
in the task's inbox, so the task hears of a late result at its next step.

## Attempts

Action runners claim a due action under an action lease, and each claim starts one attempt, one
reconcile check, or the settling of an attempt left open. Before an attempt, the runner fails an
action past its deadline, and the decision point decides the action again on its stored call and the
rules in force now. A deny fails the action. An ask holds an action that a rule allowed behind a new
proposal, and lets an approved action go ahead unless the action newly falls in the always-ask set.
A call recorded before the decision point stored its inputs goes ahead as it was decided. A claim
that finds an attempt left open, and a reconcile check, skip this decision, because neither sends
anything new.

The runner then writes the attempt record in its own transaction, and calls the provider only after
that commits. The transaction reads again the task's stop, pause and limit, nixie's pause, the
spending stop, every hold, and the deadline, because any of them can land while the decision point
runs. A runner that finds a passed deadline fails the action. A runner that finds anything else
releases its lease and leaves the action pending, so a later claim picks it up.

Write the attempt record before anything that can reach the provider, and never clear it without a
result. The record is the only trace that an attempt began, so a crash after the provider acted and
before the result committed shows as an attempt left open. The runner renews its lease while the
provider call runs, and a runner that lost its lease commits no result. Its attempt stays open for
the next claim to settle.

Treat any error a connector throws as a possible send, because a dropped connection can follow a
request the provider received. The runner records such an attempt as an unknown outcome, never as a
failure or a retry.

An action whose attempt has started runs to its outcome whatever its task does next. A stop, a
pause, a close or the task's limit affects only an action that has never started, so nixie never
abandons an action halfway between the provider and its result. nixie's pause and the spending stop
are the exceptions: each holds every action, started or not. The actions that a task's end hook
queues after the task has ended count as started for the task's own holds, so the end of a task
never holds the actions that close it.

## Holds and cancellation

An action can wait without failing. A proposal holds it until the user answers, and a decline or a
lapse of that proposal fails it. An action that reads a secret only the user's fresh passkey tap
opens holds until the user taps, and each attempt needs its own tap, so a retry or a restart waits
for a new one. A held tool, such as the computer tools while a person uses the computer, keeps its
actions pending. The hold is read again at the moment the attempt starts, and a call admitted before
the hold began runs to its end before the hold takes effect.

A stop cancels each action of the task that has never started. The cancelled action keeps its
status, takes a cancel mark, and gives back its budget charge in the stop's transaction. The
assistant reads that the task was stopped before the action ran. An action with a started attempt is
never cancelled.

## Idempotency keys

The queue hands the provider a key built from the action's ID. A retry after an unknown outcome
keeps the key, so a provider that keeps keys ignores the second send. A refusal spends the key at
some providers, so each refused attempt moves the next attempt to a new key derived from the same
ID. Never derive the key from the attempt number: a retry after an unknown outcome must send the key
of the attempt that may have landed.

A connector that finds its own sends, such as the Gmail send's check, matches on the action's ID,
which a refusal never changes. Make a new connector's check match on the ID as well.

A provider keeps a key for a limited time, which the connector declares. A retry that relies on the
key waits only while the provider still keeps it, counted from the first attempt under that key.
Past that time, the user is asked. A retry that the user chooses goes ahead past that time, because
the user has taken the risk.

## Outcomes

Every action ends in one of these states, and each ending writes an outcome record to the task's
inbox, except a cancellation, which the stop's own record carries:

- **Done.** The provider reported success, a check found the action, or the user said it happened.
- **Failed.** The action did not happen, or the user gave it up. Among the causes: the provider
  refused it, the decision point denied it, the user declined its proposal or let it lapse, it
  passed its deadline, or its retries ran out.
- **Unknown.** An attempt ended with no clear result, and nothing could settle it, so the user is
  asked.
- **Cancelled.** A stop ended the task before the action's first attempt.

A refusal that can clear, such as a rate limit, returns the action to pending with its next attempt
later, by the connector's retry schedule or the provider's own wait, whichever is longer. It fails
once the schedule runs out.

A failed action gives back the budget charge its lift took, in the transaction that writes the
failure, because the money was never spent. A done action keeps its charge, and an unknown one keeps
it until the user answers. A dropped action keeps its charge too, because the purchase may have gone
through.

An unknown outcome has 2 phases. While nixie reconciles it, no outcome record exists, and the task
and the assistant see the action as pending. Asking the user writes the first outcome record, and
the user's answer writes a second one. Code that reads an action's outcome must take the latest
outcome record, never the first.

## Reconciling an unknown outcome

The connector of each tool declares how to settle its unknown outcomes:

- **By key.** The runner retries at once under the same key, while the provider keeps it.
- **By check.** The runner reads the provider, never writes to it, and waits first for a time the
  connector declares, because a provider can take a while to show a send it accepted. A found action
  settles done. A not-found answer retries, or asks the user when the connector declares that. An
  inconclusive check asks the user.
- **None.** The user is asked at once.

The 3rd unknown outcome in a row goes to the user whatever the connector declares, and so does an
unknown outcome once the retry schedule has run out. A check that crashes midway runs again, which
is safe because it never writes to the provider.

The user answers that the action happened, that it did not happen, to drop it, or to retry it. A
retry returns the action to pending under the same ID and key. A retry of an action that the
always-ask set covered takes the user's passkey, because it may send again, as
[approvals](../policy/approvals.md) describes.

A feature whose tool moves money can add a settler: code that reads the feature's own records to
judge an attempt left open better than the connector can. The wallet's settler looks for a record
that a purchase writes just before it submits the payment. With no such record, the attempt never
reached the provider, so the action fails and its charge goes back with no question to the user.
With one, the payment may have gone through, so the user cannot choose retry, and the other 3
answers stay open.

## The restart sweep

When nixie starts, the [tasks](./tasks.md) restart sweep settles every attempt left open, after it
frees stale leases and marks interrupted steps, and before it fires late timers. The sweep settles
each one as an unknown outcome, by its connector's declaration, unless a settler finds that the
attempt never reached its provider. A claim that finds an attempt left open, as after a lost lease,
settles it the same way. Neither ever sends the action again on its own.

## Actions a step runs

Some tools run inside the assistant's turn and have no connector. When the user approves a call to
one, the task's own step runs it, under the step's lease. No action runner claims such an action.
The approval writes a wake to the task, which starts the step that runs it. The step records each
attempt before the call, as a runner does, and an attempt that a crash left open goes to the user,
because the tool declares no way to reconcile. A retry that the user chooses wakes the task again.
