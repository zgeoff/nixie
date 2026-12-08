# Approvals

When nixie needs the user's yes before it acts, it opens a proposal, and the client shows it to the
user as a card. The user approves, defers or declines the card, and a proposal that nobody answers
lapses. An answer carries the hash of the card the user saw, and nixie checks that hash, the
proposal's state and any passkey tap again inside the write transaction that applies the answer. So
nixie refuses an answer to a card that changed, closed or lapsed while the user read it, and refuses
every new answer after the one that closes the proposal. A defer, and a memory approval that finds a
close match, leave the proposal open. An edit that the answer carries, such as a mail's new text,
lies outside the hash, and the family checks it.

```mermaid
stateDiagram-v2
  [*] --> pending: proposed
  pending --> deferred: defer
  deferred --> pending: returned
  deferred --> deferred: defer again
  pending --> approved: approve
  deferred --> approved: approve
  pending --> declined: decline
  deferred --> declined: decline
  pending --> lapsed: lapse sweep
  deferred --> lapsed: lapse sweep
  pending --> withdrawn: withdraw
  deferred --> withdrawn: withdraw
```

A family is the kind of thing a proposal asks about, such as a held action, a memory write, a skill
write, a rule change or a prompt override. Each feature that is on registers a handler for its
families, which reads the card's body and current hashes, and applies or undoes what the proposal
holds. A family whose feature is off has no handler, so nixie refuses every answer to it. A proposer
is the conversation turn or task that asked, and its stake is its claim on the proposal, which
decides who hears the outcome. The settlement records a proposal's outcome for each proposer that
hears it. A proposal's risk class is routine, always ask, or lifting. Lifting marks a rule change or
a mandate whose allow rule lets an always-ask call through, by naming an always-ask effect or by
carrying a lift, a bounded exception to the always-ask set that [the user's rules](./rules.md)
defines. A host command answers from the server's own host, with no device session.

- [The decision point](./decision-point.md) owns which tool calls ask the user.
- [Memory](../core/memory.md) owns memory's own proposals, with their salted hash, merged stakes and
  close matches.
- [Actions](../core/actions.md) owns how an approved action runs, and the answers to an action whose
  outcome is unknown.
- [The user's rules](./rules.md) owns always allow, proposed rules and mandates.
- [Devices, sign-in and passkeys](../channels/auth.md) owns how nixie verifies a passkey assertion.
- [The event log](../core/event-log.md) owns the records and projections that hold the rows.

## The proposal row

Every family shares one proposals table, a projection of the log. Each change to a row, such as
opening, deferring or settling it, is a record, and the fold, the projection's step that applies one
record to the rows, applies it. Change a row only by writing its record, because a rebuild of the
projection drops any row update that no record holds. A family whose own records open or close a
proposal adds, at server start, a mapper that folds them into the shared row. The fold never reopens
a closed row. Each defer counts up the row's defer generation, and the fold moves a deferred row
back to pending only when the return names the current generation, so a record replayed late can't
undo a later answer. When an answer finds no row, nixie folds the row on demand from the records
that name it.

A withdrawal closes the row through the settlement, with the outcome withdrawn. Keep the fold's
branch for a separate withdrawn record, which no code writes now, because a log can still hold such
records and a rebuild folds them all.

The core draws a short ID that no row in the table holds when it draws, open or settled. A family
may pass a short ID of its own, so two rows can share one. A lookup in the table takes the newest
row that holds a short ID, and the fold on demand takes any one, so answer such a row by its
proposal ID.

## What the user is shown

The card's body comes from the family's handler when the client reads it, never from the proposal
row. The approve button's text comes from the family's template, never from the model, so the
assistant can't label a send as something else. The list of approvals leaves out a row whose family
has no handler or whose body doesn't read, such as after a forget. Nixie refuses the approval of a
held action whose arguments a forget destroyed, because running it without them would run another
action. When the client reports that a card stayed on the user's screen, nixie records the first
such sighting of a row that is still open, even one past its lapse that the lapse sweep hasn't
closed yet.

The server decides which choices a card shows, and checks the row's choices again when an answer
arrives, so nixie refuses a choice the row never offers. Always allow is offered only on a routine
held action that carries a proposed rule, and only when the call asked because no rule allowed it or
because one of its destinations had no permission. A card that needs [a fresh tap](#passkey-taps)
hides Always allow, and the passkey gate refuses it there.

## The action hash

Each proposal stores an action hash over what its approval would apply, and an answer echoes the
hash of the card the user saw. The handler reads the current hash for every answer to an open row,
and returns a different one when the thing behind the card changed, such as a held action's vault
entry or a memory proposal's item, so nixie refuses the answer as a conflict that carries the
current hashes. An answer that carries no hash, as a host command sends, is bound to the hash the
proposal was made under, so a card that changed since is stale for it too.

An always allow answer also echoes the hash of the proposed rule. A "trust this place" answer trusts
a place the call names at the read level, for reading calls, or at the act level, for any call but a
spend, an account's creation or a new origin for an account. It echoes the place's hash at that
level, and nixie refuses an answer that echoes only the action hash, because the place hash shows
the user saw the offer.

For a held action, the hash covers the tool, its input, its resolved destinations, and the deadline
and page or window the call expects when it has them. The approval of a call not yet queued rebuilds
the hash from the arguments the proposal stored, and refuses when the two differ. The approval of an
action already queued compares the queued hash and arguments with the proposal's instead. Add a
field to the hash only for calls that carry it, as the deadline does, because a change to the hash
input changes the rebuilt hash of every open proposal of a call not yet queued, and refuses its
approval. When the user edits a mail on the card, the proposal keeps the hash of the mail the card
showed, the answer's record holds the hash of the edit, and the queue takes the edited input. A card
that reopens a queued action releases that action as it was queued, so it takes no edit.

## Answering

Every check the core shares across families runs before the server's [passkey gate](#passkey-taps),
so nixie refuses a stale or closed card before the server checks a tap. Those checks cover the
caller's session, the row's state, [the hashes](#the-action-hash), and whether the row offers the
choice and takes the kind of input sent with it. A row past its lapse refuses an answer before the
lapse sweep closes it. The web client asks for a fresh tap before it sends the answer, so that tap
comes before every server check of the answer. After the gate, the family can still refuse, such as
when a held action's arguments are gone or the rule a change was based on has changed, and that
refusal commits with the passkey's use already recorded.

The answer's own record, the queued action and the settlement commit together or not at all. Work
that must follow the commit, such as the work that a new always allow rule starts, runs after it,
and its failure never undoes the answer.

Memory writes its items in transactions of its own, so the core hands it a guard that runs the same
checks again inside each such transaction, where memory writes the settlement too. A new family that
opens its own transactions must call the guard and write the settlement inside each one, or an
answer can apply after the card closed.

The API stores the result of each answer that settles, defers or that the checks refuse under the
client action ID the client sent, so a retry gets the same result. It stores nothing for a passkey
refusal, a caller whose session ended, or a memory close match, so a retry of those runs every check
again. A retry that reuses the ID with different input is refused, but a note or a memory edit
counts only as present or absent, so a retry that changes only that text gets the earlier result. A
batch of answers commits each answer on its own, so earlier answers stand when a later one fails. A
batch carries no assertion, so each gated card in it either rides an open passkey window or comes
back asking for a tap. The routes that answer one family by name, with no client action ID, pass
through the same checks.

When a proposal settles, each proposer that still holds a stake hears it on its own thread, except a
closed task, which hears it at the report target of the task run that asked, else at the task's
starter, else on its own thread.

## Passkey taps

A choice takes a passkey tap in three cases:

- An approval of an always-ask or lifting proposal. A defer and a decline never take one.
- A "trust this place" answer at the act level, on any card that offers the place, whatever its risk
  class.
- An approval of a call that a feature marks as needing a fresh tap, such as a call that opens a
  locked vault entry, whatever its risk class.

A host command can only approve or decline, and its approval passes the gate except when it needs a
fresh tap, which comes only from a passkey on a device. A device route checks an assertion bound to
this answer: the proposal, the action hash, the choice, and the rule hash, trust level, place hash
and the places the user ticked, when the answer has them, but never an edit's text. A route that
names neither a host nor a device check is refused every gated choice.

A passed assertion opens a window of `passkey_window_minutes` for the caller's session that sent it,
in which that session's gated answers pass with no assertion, though an assertion sent during the
window is still verified. The window opens only when the answer's transaction commits, so an answer
that throws leaves it shut, and a family refusal after the tap passed commits and opens it. The
window lives in the server's memory, so a restart closes it, and a window whose passkey was revoked
covers nothing.

A fresh tap never rides a window. Its assertion binds to the proposal and its hash alone, so it
covers a plain approve, and an answer that also trusts a place is refused. The feature opens what
the tap carries after the assertion passes and before nixie records the passkey's use, so a wrong
key leaves the passkey's counter as it was. The check still uses up the tap's challenge, so a retry
needs a new tap. What the tap opened stays in memory only when the answer approved, and only for the
action's next attempt within the tap's lifetime.

## Defer, return and lapse

A proposal lapses at its family's lapse after it opens, or at its deadline when that comes first.
The server config sets each core family's lapse in days, under `approvals.lapse_days`, and a change
applies, after a restart, to the next proposal and the next defer. A mandate, a set of rules that
end together, lapses only at its deadline.

When a defer's time falls in the user's quiet hours, the defer sets the return for when they end,
read on the wall clock of the user's time zone. The defer sets a new lapse counted from the return,
unless the deadline comes first. The return sweep skips a row whose lapse has come, as when the
deadline falls at the return or the sweep runs late after the server was down, and the lapse sweep
closes it. A return applies only to the defer generation it names, so a card deferred again before
it returns comes back once.

Two sweeps, each on its own timer, close and return rows. Both read the rows from the database, so a
restart loses nothing, and each re-reads the row inside the transaction that changes it, so the
sweep acts only on a row that is still due then. A lapse runs the family's discard, which undoes
what the proposal held, such as failing a held action, and a family with no handler lapses with
nothing to undo.

## Proposers and withdrawal

A proposal from a proposer can carry a key that names the thing it asks about. A new proposal of the
same family, from the same proposer, with the same key, tries to withdraw each open one first, in
the same transaction. A withdrawal that its family refuses leaves that old proposal open. Proposals
from other proposers, or with no key or no proposer, never replace each other on their own, though a
family such as MCP's can withdraw an older proposal by name when it opens a new one.

A proposer takes its stake back with the `proposal.withdraw` tool. A task that stops withdraws each
open proposal it made, and takes back its stakes in memory proposals through memory's own path,
because other proposers can share those. The card stays open while another proposer holds a stake,
and a proposer that leaves then never hears the settlement. When the last proposer leaves, nixie
tries to withdraw the whole proposal, and that proposer hears the settlement when the withdrawal
succeeds. A withdrawal runs the family's discard, as a lapse does, so nixie refuses it, and leaves
the card open with the last stake in place, when the family has no handler or its discard refuses.
