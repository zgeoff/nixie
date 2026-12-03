# Proposals and approvals

- Decisions: [0002](../../../decisions/0002-approvals.md),
  [0008](../../../decisions/0008-memory-write-review.md)

nixie has one approval system for every kind of proposal: one record, one answer path, and one place
for rules. When the [decision point](decision-point.md) asks, or the memory gate sends a write to
review, the tool creates a proposal and returns without running the action or applying the write.
You answer a proposal with a checked action in the client, never with a chat message or a spoken
"yes". An approval holds the hash of one exact action and is used once. Proposals that wait for you
gather on the approval digest. Policy owns the data and the rules here;
[the client](../../../architecture/channels/client.md#approvals) shows cards and the approval
digest, and [notices](../../../architecture/channels/notices.md) owns push.

## The proposal

A proposal is a row in the proposals projection of the [event log](../core/event-log.md), and each
change to it is a record. It holds:

| Field             | Holds                                                                                                       |
| ----------------- | ----------------------------------------------------------------------------------------------------------- |
| ID                | The operation ID, which an action keeps as its queue ID and idempotency key                                 |
| Kind              | Action, memory write or internal change                                                                     |
| Action            | The canonical operation: tool, arguments, targets, destinations, effects                                    |
| Deadline          | An optional real deadline that the host validates                                                           |
| Execution profile | For code: the placement, image, egress and grants that the host resolved                                    |
| Action hash       | SHA-256 over the canonical operation                                                                        |
| Sentence          | The operation rendered from the tool's template                                                             |
| Risk class        | Routine, always-ask or lifting                                                                              |
| Cause             | The prompt cause, or the memory gate's review reason                                                        |
| Deciding rule     | The rule ID and revision, or none                                                                           |
| Proposed rule     | For a gap or "always allow", the rule as data and a sentence                                                |
| Task              | The task that proposed it                                                                                   |
| Proposer          | You, or nixie from a task                                                                                   |
| Created, lapse    | When it was created, and when it lapses                                                                     |
| State             | One of the states that [the approval record](../../../architecture/policy/approvals.md#the-shared-row) sets |

The registered operation fixes the proposal's kind, and neither model output nor a client request
changes it. Every kind shares the operation hash, the identity check, the lapse, rejection and
deferral. An action goes to the [action queue](../../../architecture/core/actions.md), a memory
write applies an item version under the
[memory write contract](../../../architecture/memory/writes.md), and an internal change to policy, a
mandate or a job runs its registered host mutation. A memory write reaches review through the same
rules as an action: its tool declares `memory_write`, your rules decide first, and the memory gate
decides a write that no rule matches, as the
[memory writes on rules](../../../architecture/memory/writes.md#rules-on-memory-writes) covers. A
memory proposal carries its operation (a remember or edit, a retirement or a pin), its quote, and
the exact item and version it targets. Its review reason is not one of the
[prompt causes](decision-point.md#prompt-causes), so memory review counts stay apart from policy
prompts.

The canonical operation serialises like the [snapshot form](rules.md#the-snapshot-hash): sorted
keys, no whitespace, NFC strings. The hash covers the kind, the tool, every argument, the target
item and version, the execution profile, the validated deadline and every destination, so one
changed word in an email body makes a different operation, and the model posts a new proposal.

For a tool from an external server, the hash also covers the tool's pinned hash from the
[MCP proxy](../connectors/mcp-proxy.md#pinning). When the pin moves, nixie computes the hash again
for each pending proposal of that tool in the same transaction, so the card shows the form that will
run, and an answer from a card that showed the old form fails the hash check. **Why:** an approval
made under the old form would otherwise run a tool you never saw.

For code, the execution profile names the placement class, the runtime image, and the egress and
grant profile. A worker profile binds its sandbox generation and credential references, and a fresh
no-grant profile names its isolation. The executor checks that the sandbox it created matches the
approved profile before code starts, and a changed generation, grant profile or image makes the
approval stale, so the model cannot choose a weaker profile through arguments.

The sentence comes from a template the tool declares, filled from the structured fields, and the
client shows the fields beside it. The model writes none of it. **Why:** a prompt that a model wrote
from untrusted content could steer your answer, and you judge the action, not the model's account of
it.

A proposal lapses at the earlier of its deadline and `approvals.lapse_days`, 3 days for an action by
default, and a proposal whose cause has no interval lapses only at its deadline, as
[one lifecycle](../../../architecture/policy/approvals.md#one-lifecycle) covers. A memory proposal
takes the longer lapse that the [memory write contract](../../../architecture/memory/writes.md)
sets. The model can withdraw a proposal and post a new one, such as after you say "make it 8:30",
because the conversation never waits on a proposal.

### Risk class

Policy computes each proposal's risk class from its effects, and the client renders the 3 classes
distinctly:

- **Routine:** no effect in the always-ask set.
- **Always-ask:** an effect in the always-ask set, a mandate, a proposed rule, or a known contact.
- **Lifting:** the operation creates or widens a lifting rule.

An always-ask or lifting approval takes the
[passkey check](../../../architecture/policy/passkeys.md). One exception: an unchanged "always
allow" on a routine proposal stays a tap, as [Always allow](#always-allow) covers.

## The approval

Your answer is a checked action: the client sends the proposal ID and the action hash it showed, and
nixie accepts the answer only when the hash matches the proposal's current hash and the answer came
from your identity on that channel. **Why:** the kind's current hash can differ from the hash a
screen showed, so a stale screen never approves a different operation. A closed proposal never
reopens: an approved action that newly falls in the always-ask set waits on a new proposal, as
[policy before each attempt](../../../architecture/core/actions.md#policy-before-each-attempt) sets.

The approval record holds the proposal ID, the action hash, the rule hash for an "always allow", the
answer, the channel and device, the check used, and the chosen option. The host checks the current
operation, policy, target version and permitted choice, then consumes the approval by kind:

- an action consumes it in the transaction that queues it, under
  [actions](../../../architecture/core/actions.md);
- a memory write consumes it in the transaction that applies the item version, its notice and its
  receipt;
- an internal change consumes it with its registered host mutation.

A stale or ineligible operation applies nothing. Client action IDs make a retry return the existing
receipt, so a retried answer never consumes a second approval.

A rejection is a record that the task reads in its next turn, with your optional reason. A task
never proposes the same action hash again after a rejection in the same task run; the tool returns
the earlier rejection instead.

A task or worker never holds wider permissions than the thread that started it. The decision point
enforces this at its scope stage.

### Always allow

A routine proposal whose cause is outside steering or no rule matched offers "always allow" next to
"approve". The card shows the rule the choice creates as one sentence: the tool, this action's
destinations, and an `eq` check for each argument that is not free text. One tap runs the action
once and creates that rule, which has no expiry.

Creating the rule is a widening, and the card is its ask: you read the rule before the tap. The
proposal carries a rule hash beside the action hash, and your answer echoes both, so you approve
exactly the rule you read. After the tap, the client shows the rule under the reply with Edit and
Undo. Undo deletes the rule, a narrowing that applies at once. **Why:** you see what the rule allows
before it exists, without a second confirmation, and a free-text field such as an email body never
pins a rule to one message.

An unchanged "always allow" stays a tap. A rule wider than the card's rule takes the passkey check:
a rule you edit wider before you approve it, a gap rule that covers several destinations, a mandate,
or a lifting rule. The host decides which applies with its widening check against the card's rule,
never the client. **Why:** the card's rule pins its destinations, so injected content cannot
redirect it, and a passkey on every "always allow" would add prompts on the main route to the
0-prompt target.

The host supplies the choices each proposal permits and checks them again on your answer, so a
client cannot add one:

- A prompt from your ask rule offers "change this rule" instead of "always allow".
- A prompt from the always-ask set offers a lifting rule, for `spend` only, with caps you fill in.
- A memory proposal offers no "always allow", because accepting a fact never creates a rule on
  `memory_write` that loosens the write gate.

A direct request that your own message consents to runs with no proposal, through the consent check
in the [decision point](decision-point.md#consent), and gets an ordinary decision record.

## The approval digest

The approval digest lists everything that waits for your answer, each item bound to its own action
hash. Policy owns what it holds and its order; the client lays it out.
[Listing](../../../architecture/policy/approvals.md#listing-and-reading) in the approval record sets
its groups and their order: unknown outcomes first, then always-ask and lifting items, then routine
items by task.

**Why:** an unknown outcome may be a fault that changes how you answer the rest, and the riskiest
items come before the routine ones you can sweep.

"Approve all" covers routine items only, and each always-ask or lifting item takes its own approval.
Approving many items writes one record per item, each with its own action hash, so the batch equals
approving each item alone. An item you leave waits until it lapses. A gap group with a proposed rule
shows its pending items beside the proposal, so one visit approves both. Memory proposals form a
group of their own; each row shows its operation, the item and version, the review reason and the
proposed text, and each still checks its target and applies on its own. Permanent forgetting is a
separate checked action and never joins the batch.
