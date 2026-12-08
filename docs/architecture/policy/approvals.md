# Approvals

When nixie needs the user's yes before it acts, it opens a proposal, and the client shows the
proposal to the user as a card. The user approves, defers or declines the card, and a proposal that
nobody answers lapses. An answer approves only what the card showed: it carries the hash of what the
user saw, and nixie checks that hash, the proposal's state and any passkey tap again inside the
write transaction that applies the answer. So a card that changed, closed or lapsed while the user
read it refuses the answer, and two answers to one card never both apply.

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
  pending --> withdrawn: last proposer leaves
  deferred --> withdrawn: last proposer leaves
```

A family is the kind of thing a proposal asks about, such as a held action, a memory write, a skill
write, a rule change or a prompt override. The module that owns each family registers a handler,
which reads the card's body and current hashes, and applies or undoes what the proposal holds. A
proposer is the conversation turn or task that asked, and its stake is its claim on the proposal,
which decides who hears the outcome. The settlement is the record that closes a proposal, written to
each proposer's thread. A proposal's risk class is routine, always ask, or lifting, which marks an
allow rule that carries a lift or covers an always-ask effect. A host command answers from the
server's own host, with no device session.

The neighbouring docs own the rest:

- Which tool calls ask the user is in [the decision point](./decision-point.md).
- Memory's own proposals, with their salted hash, merged stakes and close matches, are in
  [memory](../core/memory.md).
- How an approved action runs, and the answers to an action whose outcome is unknown, are in
  [actions](../core/actions.md).
- Always allow, proposed rules and mandates are in [the user's rules](./rules.md).
- How a passkey assertion is verified is in [devices, sign-in and passkeys](../channels/auth.md).
- The records and projections that hold the rows are in [the event log](../core/event-log.md).

## The proposal row

Every family shares one proposals table, and the table is a projection of the log: each change to a
row, such as opening, deferring or settling it, is a record, and the fold applies it. Change a row
only by writing its record, because a rebuild of the projection drops any row update that no record
holds. The fold never reopens a closed row. Each defer counts up the row's defer generation, and the
fold moves a deferred row back to pending only when the return names the current generation, so a
record replayed late can't undo a later answer. A log that holds no proposals projection folds one
row on demand from the records that name it when an answer arrives.

A withdrawal closes the row through the settlement, with the outcome withdrawn. The fold also reads
a separate withdrawn record that no code writes. Keep that branch, because a rebuild folds every
record the log holds.

A family whose own records open or close a proposal folds them into the shared row through a mapper.
A feature that adds a family adds its mapper at server start.

A short ID that the core draws differs from that of every proposal ever made, open or settled. A
family may pass a short ID of its own, so two rows can share one. A short ID names the newest row
that holds it, so answer an older row that shares its short ID by its proposal ID.

## What the user is shown

The card's body comes from the family's handler, at the time the client reads it, and never from the
proposal row. The approve button's text comes from the family's template, never from the model, so
the assistant can't label a send as something else. The API lists a row only when its family has a
handler and its body reads. A row whose body a forget destroyed, or whose tool fields can't be read,
shows no card. The approval of a held action whose arguments a forget destroyed is refused, because
a card without its arguments would show the user another action.

The server decides which choices a card offers, and the answer path checks the choice again, so a
client that sends a choice the card never offered is refused. Always allow is offered only on a
routine held action that carries a proposed rule, and only when the call asked because no rule
allowed it or because one of its destinations had no permission. An action that an ask rule held, an
always-ask action and a memory write never offer it.

A card records the first time it stays on the user's screen. The read and the write share one write
transaction, so two devices that report together leave one record, and a closed row records nothing.

## The action hash

Each proposal stores an action hash over what its approval would apply, and an answer echoes the
hash of the card the user saw. The handler reads the current hash for every answer. A handler that
finds the thing behind the card changed returns a different hash, so the answer is refused as a
conflict that carries the current hashes. A held action whose vault entry changed and a memory
proposal whose item moved on both work this way. An answer that carries no hash, as a host command
sends, is bound to the hash the proposal was made under, so a card that changed since is stale for
it too.

An always allow answer also echoes the hash of the proposed rule. A "trust this place" answer echoes
the hash of the place at the level it trusts, and an answer that echoes only the action hash is
refused, because the place hash is what shows the user saw the offer.

For a held action, the hash covers the tool, its input, its resolved destinations, and the deadline
and page or window the call expects when it has them. An approval rebuilds the hash from the
arguments the proposal stored, and refuses when the two differ. Add a field to the hash only for
calls that carry it, as the deadline does, because a change to the hash input changes the rebuilt
hash of every open proposal and refuses every approval of one. When the user edits a mail on the
card, the proposal keeps the hash of the mail the card showed, the answer's record holds the hash of
the edit, and the queue takes the edited input. A card that reopens a queued action releases that
action as it was queued, so it takes no edit.

## Answering

An answer runs its checks and applies its choice in one write transaction. The core's checks run
before the family applies anything: the caller's session, on a route that has one; the row's family
and state; [the hashes](#the-action-hash); whether the card offers the choice and takes the edit,
note or defer time sent with it; and last [the passkey gate](#passkey-taps), so a stale or closed
card is refused before it asks for a tap. A row past its lapse refuses an answer before the lapse
sweep closes it. After the checks, a defer writes its record, and any other choice runs the family's
approve or discard, then writes the settlement in the same transaction. The family can still refuse,
such as when a held action's arguments are gone, and that refusal commits with the passkey's use
already recorded.

The answer's own record, the queued action and the settlement commit together or not at all, and a
second answer to the same card finds it closed. Work that must follow the commit, such as the work
that a new always allow rule starts, runs after it, and its failure never undoes the answer.

Memory writes its items in transactions of its own. For a family like it, the core hands the family
a guard that runs the same checks again inside the family's transaction, and the family writes the
settlement in that transaction too. A new family that opens its own transactions must call the guard
and the settlement inside each one, or an answer can apply after the card closed.

The API stores each answer's result, a refusal included, under the client action ID the client sent,
so a retry gets the same result. A retry that reuses the ID with different input is refused. A
passkey refusal is never stored, so a retry with a fresh assertion runs every check again. A batch
of answers carries no assertion, so each gated card in a batch either rides an open passkey window
or comes back asking for a tap. The routes that answer one family by name, with no client action ID,
pass through the same checks.

When a proposal settles, each proposer that still holds a stake hears it on its own thread. A task
that has closed hears it at the report target of the task run that asked. The lapse of a proposal
with no proposer goes to the conversation's thread, and its other outcomes go to no thread.

## Passkey taps

A choice takes a passkey tap in three cases:

- An approve of an always-ask or lifting proposal. A defer and a decline never take one.
- A "trust this place" answer at the act level, on any proposal.
- An approval of a call that a feature marks as needing a fresh tap, such as a call that opens a
  locked vault entry, whatever its risk class.

Who answers decides how a gated choice passes. A host command passes every gated choice except a
fresh tap, which comes only from a passkey on a device. A device route checks an assertion bound to
this answer: the proposal, the action hash, the choice, and the rule hash, trust level, place hash
and the places the user ticked, when the answer has them. The binding leaves out an edit's text. A
route that names neither a host nor a device check is refused every gated choice.

A passed assertion opens a window for the paired device that sent it, for `passkey_window_minutes`,
in which that device's gated answers pass with no assertion. The window opens only when the answer's
transaction commits, so an answer that throws leaves it shut. A family that refuses the answer after
the tap passed still commits the refusal, so the window opens. The window lives in the server's
memory, so a restart closes it, and a window whose passkey was revoked covers nothing.

A fresh tap never rides a window. Its assertion binds to the proposal and its hash alone, so it
covers a plain approve, and an answer that also trusts a place is refused. The feature opens what
the tap carries after the assertion passes and before nixie records the passkey's use, so a wrong
key leaves the passkey's counter as it was. What the tap opened stays in memory for the action's
next attempt only when the answer approved, and a refusal, a decline or a throw drops it.

## Defer, return and lapse

A proposal lapses at its family's lapse after it opens, or at its deadline when that comes first.
The server config sets each core family's lapse in days, under `approvals.lapse_days`, and a change
applies after a restart to the next proposal and the next defer. A mandate, a set of rules that end
together, lapses only at its deadline.

When a defer's time falls in the user's quiet hours, the proposal returns when they end, read on the
wall clock of the user's time zone. The defer sets a new lapse counted from the return, so a
deferred card never lapses before it comes back unless its deadline is sooner. A return applies only
to the defer generation it names, so a card deferred twice returns once.

Two sweeps close and return rows, each on its own timer. Both read the rows from the database, so a
restart loses nothing. Each re-reads the row inside the transaction that changes it, so an answer or
a defer that committed after the sweep's first read wins. A lapse runs the family's discard, which
undoes what the proposal held, such as failing a held action. A family with no handler lapses with
nothing to undo.

## Proposers and withdrawal

A proposal from a proposer can carry a key that names the thing it asks about. A new proposal of the
same family, from the same proposer, with the same key, withdraws the open one first, in the same
transaction, and its settlement names the proposal it replaced. Proposals from other proposers, and
proposals with no key or no proposer, never replace each other.

A proposer takes its stake back with the `proposal.withdraw` tool. A task that stops withdraws each
open proposal it made, and takes back its stakes in memory proposals through memory's own path,
because other proposers can share those. The card stays open while another proposer holds a stake,
and the proposal settles as withdrawn when the last one leaves. A proposer that left never hears the
settlement. A withdrawal runs the family's discard, as a lapse does.
