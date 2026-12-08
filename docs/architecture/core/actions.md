# Actions

An action is an effect outside nixie, such as sending an email, labelling a message or paying for a
purchase, or the removal of nixie's own records for good, that nixie records on the action queue
before it carries it out. Tool calls and task runners queue actions, as
[Queue entries](#queue-entries) says. An action runner later attempts each action against the
provider, the outside service that carries it out, or the task's own step runs it, as
[Actions a step runs](#actions-a-step-runs) says.

nixie cannot take back a second email or a second payment. So after an attempt whose effect is
unknown, the queue records how it will settle that unknown outcome before it sends anything again,
in one of the ways that
[decision 0019](../../decisions/0019-never-retry-a-possibly-sent-action-blindly.md) allows. The rest
of the queue follows from that rule, and each attempt is recorded before the provider hears of it.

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
  Pending --> Asked: key expired before a retry
  Open --> Done: success
  Open --> Failed: refused
  Open --> Pending: refusal that can clear
  Open --> Pending: unknown, retry under the same key
  Open --> Reconciling: unknown, wait for a check
  Open --> Asked: unknown, no automatic settlement
  Reconciling --> Pending: the check finds nothing
  Reconciling --> Done: the check finds it
  Reconciling --> Asked: inconclusive, or not found when the connector asks or no retry is left
  Asked --> Done: it happened
  Asked --> Failed: it did not happen, or dropped
  Asked --> Pending: retry
```

An attempt is one try at sending the action to its provider. An idempotency key is a value the
provider stores with a request for a limited time, so that a second request under the same key
within that time does nothing. To reconcile an unknown outcome is to settle it in one of the ways
decision 0019 allows. A connector, the code that reaches one provider, declares for each of its
tools which way applies, or none.

The [event log](./event-log.md) owns the records an action writes, and applies them to the actions
table, a [projection](../../glossary.md) that holds each action's state, through code in the actions
module. Change that state by writing a record, never by editing the row. [Tasks](./tasks.md) own the
leases, the claims that let one worker at a time run a task's step or an action, and the stops and
pauses that hold an action. The [decision point](../policy/decision-point.md), the policy check that
allows, asks about or denies a call, decides each call before it queues, and most actions again
before each attempt. [Tool calls](../connectors/tool-calls.md) own how long a call waits for its
action and what the assistant reads meanwhile, [forgetting](./forgetting.md) owns how a forget
destroys a queued call's arguments, [approvals](../policy/approvals.md) own proposals and the action
hash, and [spending](../policy/spending.md) owns an action's budget charge.
[Feature switches](../platform/feature-switches.md) owns what happens to the actions of a connector
the deployment switched off.

## Queue entries

A tool call queues an action when the decision point allows it or the user approves it. A task
runner queues its own actions as its task starts, as a step commits, and from an end hook that
returns any. A tool whose effects neither reach outside nixie nor remove nixie's records runs in the
turn and queues nothing when allowed. When the user approves a call to such a tool, it queues an
action that the step runs.

An allowed call that reaches the queue writes its action in a transaction that first checks the step
still holds its task's lease, so a step that lost its lease queues nothing. The action keeps one ID
across every attempt and retry: a random one, or the proposal's when an approval queues it. The
approval writes in the transaction that closes the proposal, so a second answer queues nothing.

A repeat call queues nothing new and gets the earlier action back. The queue counts an allowed call,
or an action that a task runner queues, as a repeat when the same task holds an action with the same
action hash that either came from the same step, whatever its status, or is still pending or unknown
and not cancelled. For an allowed call, an action queued before the hash covered destinations
matches on the tool and arguments alone. A step that a crash ended reruns from its start and can
make the same calls again, so this rule stops a rerun from sending an email twice. Keep both halves:
the step half catches a rerun after the action settled, and the open half catches the same call from
a later step while the first is in flight. A call that the decision point asks about gets back the
task's open action with the same hash and proposes nothing, unless a memory rule made the ask.

The queued call's arguments sit in the erasable part of the queue record, so a forget can destroy
them. A runner that finds them gone fails the action, because the queue never sends a guess. The
runner reads them once, before the decision point decides the action again, so a forget that lands
after that read does not stop the attempt.

A call that a [lift](../../glossary.md) allowed charges the lift's budget in the same transaction as
the queue record, so when the budget cannot take the charge, nothing queues. nixie asks the user
instead, unless the user already declined the same action in that task run.

## Attempts

Action runners claim a due action under an action lease, which lets one runner at a time attempt it.
Before a new attempt, the decision point decides the action again from the decision inputs that the
call's record stored, under the definitions snapshot in force then. An action a task runner queued
is decided from the runner's declaration, with the task as caller. Any other action with no call
record, or whose record holds no inputs or had them destroyed by a forget, goes ahead as it was
first decided. A deny fails the action, and an ask holds it behind a proposal. An approved action
holds again only when its approval was routine and the new ask comes from the
[always-ask set](../../glossary.md), or from a tool version or declaration that changed since the
call, or since the latest question about the action, when the decision point would otherwise allow
it.

The runner checks the deadline before the decision point, then writes the attempt record in its own
transaction, which reads again every stop, pause, close, limit and hold, and the deadline, because
any of them can land while the decision point runs. In that transaction a hold or a stop wins over
the deadline, so a held action past its deadline waits.

The first deadline check reads no hold, so an action already past its deadline fails even when a
hold lands just after the claim. An action runner that finds a hold or a stop releases its lease and
sends nothing, and a task's step that finds one keeps the task's lease.

Call the provider only after the attempt record commits, and close an attempt only with a record of
its outcome or its next step, such as a scheduled retry or check. The record is the only trace that
an attempt began, so a crash after the provider acted and before the result committed shows as an
attempt left open. The runner renews its lease while the provider call runs, and a runner that lost
its lease commits no result, which leaves the attempt open for the next claim to settle.

Treat any error a connector throws as a possible send, because a dropped connection can follow a
request the provider received. The runner records such an attempt as an unknown outcome, never as a
refusal, so only a way to reconcile can send the action again.

An action that an action runner started runs to its outcome whatever its task does next. A task's
stop, pause, close or limit holds only an action that has never started, and none of them touches
the action lease, so a task control never takes an action from its runner mid-attempt. Two cases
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

A proposal holds an action until the user answers, and a decline, a lapse or a withdrawal of that
proposal fails it. An approval that comes after the action's deadline fails it too. An action that
an action runner sends and that reads a secret only the user's fresh passkey tap opens holds until
the user taps, and each attempt needs its own tap, so a retry or a restart waits for a new one. A
held tool, such as the computer tools while a person uses the computer, bars claims and new attempts
of its actions and leaves their state as it is. The runner reads the hold again as the attempt
starts, and a call admitted before the hold began runs on: the hold waits for that call to return,
though not for its result to commit.

A stop cancels each pending action of the task that has never started and is already queued when the
stop commits. The cancelled action keeps its status, takes a cancel mark, and gives back its budget
charge in the stop's transaction, so read a cancellation from the mark, never from the status.

## Idempotency keys

The runner hands the connector a key built from the action's ID. A retry after an unknown outcome
keeps the key, so a provider that keeps keys ignores the second send. A refusal spends the key at
some providers, so each refusal that schedules a retry moves the next attempt to a new key derived
from the same ID. Never derive the key from the attempt number, because a retry after an unknown
outcome must send the key of the attempt that may have landed. An MCP tool that declares a key
argument is the exception: its connector sends the action's ID itself, so its key never moves.

A provider keeps a key for a limited time, which the connector declares, and the queue counts it
from the first attempt since the last refusal that scheduled a retry. A retry that relies on the key
goes ahead only within that time, and past it nixie asks the user. The queue checks the time when it
schedules the retry and when it claims it, before the decision point decides the action again, so
declare the time with a margin under the provider's real limit that covers that decision. A retry
that the user chooses goes ahead past that time, because the user has taken the risk. The MCP proxy
assumes a fixed time, because an MCP override has no field for one.

An MCP tool's key never moves, yet a refusal that schedules a retry restarts its count too. So a
later retry of an MCP tool can rely on a key the server has dropped.

## Outcomes

An action ends done or failed, and an outcome record says which. A cancellation writes no outcome
record, because the stop's own record carries it. Each outcome record goes to the task's inbox, so a
result that comes after the tool call stopped waiting reaches the task's next step, when the task
runs one.

In a connector, return refused only when you can show that the provider did nothing or refused for
good, because the queue settles a refused action as failed and never looks at it again. Return
ambiguous for a timeout, a network failure after the request left, or an error from a provider that
may have acted, so the action takes the path its connector declared for an unknown outcome. A
refusal can still follow part of an effect, so read failed as "the action is over", never as
"nothing happened". For example:

- The MCP proxy counts a result that the server marks as an error as refused, because the server
  answered and said the call failed.
- Drive refuses a change whose upload answer shows the file became shared, when the content may have
  reached other people.
- Gmail's label tool can create a label or relabel earlier threads before a later request fails.

A connector whose provider decides the recipients when the attempt runs, as for Gmail's replies and
drafts and Calendar's guest changes, reads them again first. When they differ from the destinations
the policy checked, it sends nothing, so a mail never reaches someone the policy never checked. Keep
the comparison true through the write: Gmail sends the draft it compared with no header changed but
the Message-ID, and Calendar makes its change conditional on the event it read. A Gmail reply to
someone else's message outside Spam and Trash may reach that sender with no rule, though the rest of
the call still passes the decision point.

A refusal that can clear, such as a rate limit, returns the action to pending for a later attempt,
and fails it once the retry schedule runs out: the connector's own, or the queue's default.

A failed outcome gives back the budget charge its lift took, in the transaction that writes it, even
when an earlier attempt's effect was unknown. A drop is the exception: it fails the action and keeps
the charge, because the purchase may have gone through.

While nixie reconciles an unknown outcome, the action has no current outcome: the waiting tool call
reads it as pending, and the assistant's view of the task's actions reads it as unknown, as it does
a retry that waits after an unknown attempt. Asking the user writes an unknown outcome record, and
an answer that settles the action writes a second one. A retry clears the current outcome, while the
log keeps the earlier records. So read an action's outcome from the projection, never from the
latest outcome record in the log.

## Reconciling an unknown outcome

The connector of each queued tool declares one of 3 ways to settle its unknown outcomes, and nixie
asks the user when it finds no connector or no declaration. Pick the way the provider supports, and
declare that the user decides only when it supports neither.

- **By key.** Declare this when the provider keeps keys. The retry goes ahead only while the
  provider keeps the key.
- **By check.** The connector's check reads the provider and never writes to it, and the MCP proxy
  runs as a check only a tool that declares nothing but a read. The runner waits first for a time
  the connector declares, or for a default time when it declares none, because a provider can take a
  while to show a send it accepted. Declare that a not-found answer goes to the user when a
  duplicate is worse than a question, as Gmail's sends and the phone's send do.
- **None.** Declare this when no key covers the write and no read can tell this attempt's effect
  from another's. A Gmail wake rule replaces itself when set again, so a rule that a read finds may
  not be this attempt's.

To tell this action's effect from another's when its check searches for it, give each attempt of the
action a mark, except the delayed edit that the marker limit below leaves unmarked. Gmail and the
mail host send a Message-ID made from the action's ID. A Calendar or Drive write stores a private
marker property, made from the action's ID and the time the queue recorded it, in the same request
as the change. A check of an end state, such as a cancelled event, an RSVP or a thread's labels,
settles the action whenever that state holds, whoever caused it.

Each edit of an existing Calendar event or Drive file deletes the markers beyond a fixed count of
the newest, judged from the item as the edit read it, and a delayed attempt whose marker would be
the one deleted writes none. So an edit's check returns not found for a missing marker only while
the item holds fewer than that count. Drive uploads and Calendar edits without guests carry no write
precondition, so two edits at once can each delete the same old marker, and that not found assumes
no such race. A create check finds its item another way: Drive searches for the marker, and Calendar
reads the event by an ID made from the action's ID, and searches for the marker only when that read
finds no event.

Return inconclusive from a check that can't decide, because a wrong not found can send the action
again. A check may write to nixie's own records: the Gmail sent check can set the reply rule that a
send it finds would have set.

After a set number of unknown outcomes in a row, or once the retry schedule has run out, nixie asks
the user whatever the connector declares. A check that crashes midway runs again once a claim finds
the action due and unheld, which is safe because a check never writes to the provider.

A retry that the user chooses keeps the action's ID and key, and starts a new count of unknown
outcomes in a row. Its next attempt still passes the decision point, every hold and its connector,
which can refuse to send again. A retry of an action whose approval was not routine passes the
passkey check, as [approvals](../policy/approvals.md) describes, and one that reads a secret only a
fresh tap opens takes that tap instead.

A feature whose tool moves money can add a settler, which reads the feature's own records to judge
an attempt left open. While the wallet is on, the wallet looks for the record that a purchase writes
before it submits the payment. With no such record, the attempt never reached the provider, so the
action fails and its charge goes back without asking the user. With one, the wallet refuses a retry,
because the payment may have gone through.

## The restart sweep

When nixie starts, the [tasks](./tasks.md) restart sweep settles every attempt left open, and a
claim that finds one, as after a lost lease, does the same. Each settles the attempt as an unknown
outcome, by its connector's declaration, unless a settler finds that it never reached its provider.
Neither sends during the settlement, but the declared way can schedule a later send. The sweep finds
only the connectors built into nixie, so an action whose connector it cannot find, such as one from
an MCP server, goes to the user. A claim finds MCP connectors too.

## Actions a step runs

A tool whose effects neither reach outside nixie nor remove nixie's records runs inside the
assistant's turn. When the user approves a call to one, the task's own step runs it, under the
step's lease, and no runner claims it. The approval wakes the task to run it only while the task is
open. The step records each attempt before the call, as a runner does, and an attempt that a crash
left open goes to the user, because the tool declares no way to reconcile. A retry that the user
chooses wakes the task again. Once the task has finished, that wake fails and the retry answer rolls
back.
