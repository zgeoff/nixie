# Actions

An action is an effect outside nixie, such as sending an email, labelling a message or paying for a
purchase, that nixie records on the action queue before it carries it out. A tool call that the user
approved queues one, and so does a task runner's end hook. A call that the decision point allowed
queues one too, unless its tool runs inline in the step, which records no action. An action runner
later attempts the action against the provider, the outside service that carries it out, except an
approved call to a tool with no connector, which the task's own step runs, as
[Actions a step runs](#actions-a-step-runs) says.

nixie cannot take back a second email or a second payment. So the queue never sends an action again
after an attempt whose effect is unknown, unless the provider can ignore the duplicate, a check with
the provider finds that nothing happened, or the user chooses to retry, as
[decision 0019](../../decisions/0019-never-retry-a-possibly-sent-action-blindly.md) records. The
rest of the queue follows from that rule: each attempt is recorded before the provider hears of it,
and an attempt whose effect is unknown becomes an unknown outcome that nixie settles before anything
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
  Open --> Pending: unknown, retry under the same key
  Open --> Reconciling: unknown, wait for a check
  Open --> Asked: unknown, no automatic settlement
  Reconciling --> Pending: the check finds nothing
  Reconciling --> Done: the check finds it
  Reconciling --> Asked: the check settles nothing
  Asked --> Done: it happened
  Asked --> Failed: it did not happen, or dropped
  Asked --> Pending: retry
```

An attempt is one try at sending the action to its provider. An idempotency key is a value the
provider stores with a request, so that a second request under the same key does nothing. To
reconcile an unknown outcome is to settle it in one of the 3 ways decision 0019 allows. A connector,
the code that reaches one provider, declares for each of its tools which way applies, or none.

The [event log](./event-log.md) owns the records an action writes, and applies them to the actions
table, a [projection](../../glossary.md) that holds each action's state, through a fold that the
actions code defines. Change that state by writing a record, never by editing the row.
[Tasks](./tasks.md) own the leases that action runners claim, and the stops and pauses that hold an
action. The [decision point](../policy/decision-point.md) decides each call before it queues, and
most actions again before each attempt. [Tool calls](../connectors/tool-calls.md) own how long a
call waits for its action and what the assistant reads meanwhile, [forgetting](./forgetting.md) owns
how a forget destroys a queued call's arguments, [approvals](../policy/approvals.md) own proposals
and the action hash, and [spending](../policy/spending.md) owns an action's budget charge.
[Feature switches](../platform/feature-switches.md) owns what happens to the actions of a connector
the deployment switched off.

## Queue entries

A call that the decision point allowed queues its action in one write transaction that first checks
the step still holds its task's lease, so a step that lost its lease queues nothing. The action
takes a random ID that it keeps across every attempt and retry. An action that an approval queues
takes the proposal's ID instead, and an approval that releases a held action keeps that action's ID.
The approval writes in the same transaction that closes the proposal, so a second answer finds the
proposal closed and queues nothing.

A repeat call queues nothing new and gets the earlier action back. The queue counts an allowed call,
or an action that a task runner queues, as a repeat when the same task holds an action with the same
action hash that either came from the same step, whatever its status, or is still pending or unknown
and not cancelled. For an allowed call, an action queued before the hash covered destinations
matches on the tool and arguments alone. A step that a crash ended reruns from its start and can
make the same calls again, so this rule stops a rerun that repeats a call from sending an email
twice. Keep both halves: the step half catches a rerun after the action settled, and the open half
catches the same call from a later step while the first is in flight. An approval skips this rule,
because the proposal's ID guards it.

The queued call's arguments sit in the erasable part of the queue record, so a forget can destroy
them. A runner that finds them gone fails the action, because the queue never sends a guess. The
runner reads them once, before the decision point decides the action again, so a forget that lands
after that read does not stop the attempt.

A call that a [lift](../../glossary.md) allowed charges the lift's budget in the same transaction as
the queue record, so when the budget cannot take the charge, nothing queues. nixie asks the user
instead, unless the user already declined the same action in that task run.

## Attempts

Action runners claim a due action under an action lease. Before a new attempt, the
[decision point](../policy/decision-point.md) decides the action again from the decision inputs that
the call's record stored, and a call whose record holds none, or whose inputs a forget destroyed,
goes ahead as it was first decided. A deny fails the action, and an ask holds it behind a proposal.
An approved action holds again only when its approval was routine and the new ask comes from the
[always-ask set](../../glossary.md), or from a tool version or declaration that changed since the
call when the decision point would otherwise allow it.

The runner then writes the attempt record in its own transaction, which reads again every stop,
pause, close, limit and hold, and the deadline, because any of them can land while the decision
point runs. A hold or a stop wins over the deadline, so an action that is both held and past its
deadline waits, and with nothing holding the action, a passed deadline fails it. An action runner
that finds a hold or a stop releases its lease and sends nothing, and a task's step that finds one
keeps the task's lease.

Call the provider only after the attempt record commits, and never clear the record without a
result. The record is the only trace that an attempt began, so a crash after the provider acted and
before the result committed shows as an attempt left open. The runner renews its lease while the
provider call runs, and a runner that lost its lease commits no result, which leaves the attempt
open for the next claim to settle.

Treat any error a connector throws as a possible send, because a dropped connection can follow a
request the provider received. The runner records such an attempt as an unknown outcome, never as a
refusal, so only a way to reconcile can send the action again.

An action that an action runner started runs to its outcome whatever its task does next. A task's
stop, pause, close or limit holds only an action that has never started, and none of them touches
the action lease, so nixie never abandons an action between the provider and its result. Two cases
differ:

- An action that the task's step runs holds the task's lease instead. A stop or a close takes that
  lease from under a started attempt, so the attempt stays open until the task's next step or
  [the restart sweep](#the-restart-sweep) settles it.
- nixie's pause and the spending stop bar the claim and the attempt of a started action too, though
  nixie's pause spares a task that [tasks](./tasks.md) exempts from it. An attempt already under way
  when either lands still writes its result.

The actions that a task's end hook queues after the task has ended count as started for the task's
own holds, so the end of a task never holds the actions that close it.

## Holds and cancellation

An action can wait without failing. A proposal holds it until the user answers, and a decline or a
lapse of that proposal fails it. An action that an action runner sends and that reads a secret only
the user's fresh passkey tap opens holds until the user taps, and each attempt needs its own tap, so
a retry or a restart waits for a new one. A held tool, such as the computer tools while a person
uses the computer, keeps its actions pending. The runner reads the hold again as the attempt starts,
and a call admitted before the hold began runs on: the hold waits for that call to return, though
not for its result to commit.

A stop cancels each pending action of the task that has never started and is already queued when the
stop commits. The cancelled action keeps its status, takes a cancel mark, and gives back its budget
charge in the stop's transaction, so read a cancellation from the mark, never from the status.

## Idempotency keys

The runner hands the connector a key built from the action's ID. A retry after an unknown outcome
keeps the key, so a provider that keeps keys ignores the second send. A refusal spends the key at
some providers, so each refusal that schedules a retry moves the next attempt to a new key derived
from the same ID. Never derive the key from the attempt number, because a retry after an unknown
outcome must send the key of the attempt that may have landed. An MCP tool that declares a key
argument is the exception: its connector sends the action's ID itself in that argument, so its key
never moves. The action's ID never changes, even when a refusal moves the key, so a connector's
check can find a send that the connector marked with the ID.

A provider keeps a key for a limited time, which the connector declares, counted from the first
attempt under that key. A retry that relies on the key goes ahead only within that time, and past it
nixie asks the user. The runner checks the time when it claims the retry, before the decision point
decides the action again, so a slow decision can carry the send past it. Declare the time with a
margin under the provider's real limit, and make the margin cover that decision. A retry that the
user chooses goes ahead past that time, because the user has taken the risk. The MCP proxy assumes a
fixed time, because a server never states one.

## Outcomes

An action ends done or failed, and an outcome record says which. Asking the user about an unknown
outcome writes an outcome record too, but the action still waits for the answer or a retry. A
cancellation writes no outcome record, because the stop's own record carries it. Each outcome record
goes to the task's inbox, so a result that comes after the tool call stopped waiting reaches the
task's next step, when the task runs one.

In a connector, return refused only when you can show that the provider did nothing or refused for
good, because the queue settles a refused action as failed and never looks at it again. Return
ambiguous for a timeout, a network failure after the request left, or an error from a provider that
may have acted, so the action takes the path its connector declared for an unknown outcome. Two
connectors bend this rule:

- The MCP proxy counts a result that the server marks as an error as refused, because the server
  answered and said the call failed, but counts a broken connection or a result it can't read as
  ambiguous.
- Drive refuses a change whose upload answer shows the file became shared, so that refusal can
  follow content that already reached other people.

A connector whose provider decides the recipients when the attempt runs reads them again as the
attempt begins, and compares them with the destinations the policy checked. When they differ, it
sends nothing and returns destinations changed, so a mail or an invitation never reaches someone the
policy never checked. Gmail's replies and drafts and Calendar's guest changes do this. Keep the
comparison true through the write: Gmail sends the exact draft whose recipients it compared, and
Calendar makes its change conditional on the event it read. A Gmail reply to someone else's message
outside Spam and Trash that goes to its sender also passes the sender as the reply target, which the
policy lets that reply reach with no rule.

A refusal that can clear, such as a rate limit, returns the action to pending for a later attempt,
and fails it once the connector's retry schedule runs out.

A failed outcome gives back the budget charge its lift took, in the transaction that writes it,
except a drop: a drop fails the action and keeps its charge, because the purchase may have gone
through. A done action keeps its charge, and an unknown one keeps it until the user answers. A
failed outcome does not prove that nothing happened: a later attempt can fail on its deadline, a
deny or missing arguments after an earlier attempt's effect was unknown, and it still gives the
charge back.

While nixie reconciles an unknown outcome, the action has no current outcome: the waiting tool call
reads it as pending, and the task's list of its actions reads it as unknown. Once nixie asks the
user, an answer that settles the action writes a second outcome record. A retry clears the current
outcome and leaves the next attempt to write one, while the log keeps the earlier records. So read
an action's outcome from the projection's current outcome, never from the latest outcome record in
the log, which can be the unknown one from before a retry.

## Reconciling an unknown outcome

The connector of each queued tool declares one of 3 ways to settle its unknown outcomes. Pick the
one the provider supports, and declare that the user decides only when it supports neither.

- **By key.** The runner makes the action due again at once under the same key, while the provider
  keeps it.
- **By check.** The runner reads the provider, never writes to it, and waits first for a time the
  connector declares, or for a default time when it declares none, because a provider can take a
  while to show a send it accepted. The check returns found, not found or inconclusive. A found
  action settles done. On a not-found answer, the runner makes the action due again, or, when the
  connector declares that, writes an unknown outcome for the user to answer. Declare that a
  not-found answer goes to the user when a duplicate is worse than a question, as Gmail's sends and
  the phone's send do. On an inconclusive check, such as one whose arguments a forget destroyed, the
  runner writes the same.
- **None.** nixie asks the user at once. Declare this when no key covers the write and no read can
  confirm it. A coding session's steer would type its text into the running session again, and a
  Gmail wake rule, which wakes the assistant when matching mail arrives, replaces itself when set
  again, so no read can say whether the first one stands.

To tell this action's effect from another's, give each attempt of the action a mark, except the
delayed edit that the marker limit below leaves unmarked. Gmail and the mail host send a Message-ID
made from the action's ID. A Calendar or Drive write stores a private marker property, made from the
action's ID and the time the queue recorded it, in the same request as the change. A check of an end
state, such as a cancelled event, an RSVP or a thread's labels, settles the action whenever that
state holds, whoever caused it.

An existing Calendar event or Drive file keeps only a fixed count of its newest markers, so a
missing marker proves an edit never landed only while the item holds fewer than that count. A check
of an edit that finds no marker on a full item returns inconclusive, and a delayed attempt whose
marker would be the one dropped writes none. A create check finds its item another way: Drive
searches for the marker, and Calendar reads the event by an ID made from the action's ID.

Return inconclusive from a check that can't decide, because the queue brings an inconclusive action
to the user, while a wrong not found retries the action when the connector retries on not found and
an attempt is left. A check may write to nixie's own records: the Gmail sent check can set the reply
rule that a send it finds would have set.

After a set number of unknown outcomes in a row, or once the retry schedule has run out, nixie asks
the user whatever the connector declares. A check that crashes midway runs again, which is safe
because it never writes to the provider.

The user answers that the action happened, that it did not happen, to drop it, or to retry it. A
retry returns the action to pending under the same ID and key, and starts a new count of unknown
outcomes in a row. Its next attempt still passes the decision point, every hold and its connector,
when it has one, which can refuse to send again. A retry of an action whose approval was not routine
takes the user's passkey, because it may send again, as [approvals](../policy/approvals.md)
describes.

A feature whose tool moves money can add a settler, which reads the feature's own records to judge
an attempt left open better than the connector can. The wallet's settler, while the wallet is on,
looks for the record that a purchase writes before it submits the payment. With no such record, the
attempt never reached the provider, so the action fails and its charge goes back without asking the
user. With one, the payment may have gone through, so the settler refuses a retry, and records the
purchase when the user answers that it happened or drops it.

## The restart sweep

When nixie starts, the [tasks](./tasks.md) restart sweep settles every attempt left open, and a
claim that finds one, as after a lost lease, does the same. Each settles the attempt as an unknown
outcome, by its connector's declaration, unless a settler finds that it never reached its provider,
and neither ever sends the action again on its own. The sweep finds only the connectors built into
nixie, so an action whose connector it cannot find, such as one from an MCP server, goes to the
user.

## Actions a step runs

Some tools run inside the assistant's turn and have no connector. When the user approves a call to
one, the task's own step runs it, under the step's lease, and no action runner claims it. The
approval wakes the task to run it, or fails the action when it is past its deadline. The step
records each attempt before the call, as a runner does, and an attempt that a crash left open goes
to the user, because the tool declares no way to reconcile. A retry that the user chooses wakes the
task again.
