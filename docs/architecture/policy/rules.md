# Rules

The user sets standing limits on what the assistant can do. An allow rule can let a call proceed, an
ask rule can require the user's approval, and a deny rule can stop the call. Where matching rules
disagree, the stricter outcome wins. A proposal needs the user's approval before nixie can put its
rules into effect.

An effect is something a call can do, such as sending a message. A mandate groups allow rules under
one expiry so the user can end them together.

The [decision point](./decision-point.md) checks rules alongside the other limits on a call.
[Approvals](./approvals.md) covers how nixie binds the user's answer to a proposal.
[Definitions](../core/definitions.md) covers how nixie loads the user's repo.

## Matching calls

Nixie requires the call to meet all the fixed restrictions a rule specifies. In
`modules/policy/src/rule`, an allow that restricts effects, sources, destinations or the values of a
list argument must cover the whole nonempty set. For each of those fixed restrictions, an ask or
deny needs one covered value. A matching deny beats an ask, and a matching ask beats an allow,
regardless of specificity. When nixie chooses among matching rules of the same outcome, it picks the
first by ID.

A rule can match a call without giving its destinations permission. To give permission through an
allow rule, cover the destination in the rule's destination field. For email, use the exact address
because a wildcard can match an address but cannot grant it permission.

## Conditions

A rule can add a boolean expression in Common Expression Language (CEL), with a note that explains
it in plain words. Keep the language, input and work limits in `modules/policy/src/condition`
because a timer cannot interrupt synchronous evaluation. In the input to a condition, omit the whole
argument when the tool declares content anywhere inside it. Use the call's time and require an
explicit zone for local time checks, so replay gives the same time even on a different host.

Nixie evaluates the condition after the fixed fields match. A false condition makes the rule miss.
An error makes an allow rule miss and counts as a match for an ask rule. If the decision reaches the
ask-rule check, a deny with an error takes priority over matching ask rules and records the
condition error as the reason for asking. A deny whose condition succeeds still refuses the call.

## Rules in force

The definitions module keeps rule versions with the policy snapshots they belong to. A rule ID names
the rule across edits, and its revision moves when the version in force changes. The device API
checks the revision the user saw before removing a rule or editing its destination list, so a stale
request cannot change a newer version. The device API refuses an empty destination list and changes
it classifies as widening, such as removing an ask rule.

Compare the authority of both versions before calling a change a narrowing. When comparing matches
for the same outcome, nixie treats a narrower match as narrowing for an allow and widening for an
ask or deny. Treat a change to the CEL expression of an existing rule as a widening because nixie
cannot prove that one expression implies another. Account for extra authority a rule can grant when
it names a tool exactly or adds a [spend lift](./spending.md), which lets a purchase skip the ask
for spend within a cap and budget.

## Repo conflicts

Nixie treats rule edits in the user's repo as authorized, so loading them can apply a widening
without a second approval. In otherwise valid rule files, nixie skips an allow with an unknown
top-level field and drops the field from an ask or deny. Keep that distinction so a release cannot
grant wider authority by ignoring a restriction it does not understand.

In `modules/definitions/src/rule`, a change made inside nixie takes precedence over the repo entry
with the same ID, including when that change removes the rule. Nixie drops its separate change when
the loaded repo rules match the change. Until then, nixie reports a conflict if the loaded repo
version differs from the version the change was made against. The change stays in force so a repo
edit cannot silently reverse it.

Keeping nixie's version updates the base of its change. Keeping the repo's version retires the
change and puts the repo version or removal in force without a widening check. The device checks the
versions the user saw, and nixie commits the choice with the resulting policy snapshot, so a stale
choice or a failed seed cannot settle the conflict.

## Proposed rules

An action proposal can offer **Always allow**, which creates a rule along with approving that
action. Nixie can separately suggest a standing allow rule after enough recent one-time approvals of
calls recorded with the ask reason `no_rule`. It groups those calls by tool name including its
variant, call context and destination set, so approvals for one set of recipients do not count for
another. A decline in the window, an open suggestion or a quiet period after the suggestion is
declined or lapses blocks a new suggestion. A later decline of a call in the group withdraws its
open suggestion. Nixie skips forgotten examples and uses shared scalar arguments as checks, leaving
out lists and declared free text.

Keep references to the approved examples with a suggestion. In
`modules/definitions/src/proposed-rule`, an edit checks the hash of the pending or deferred proposal
and replaces it in the same transaction. The replacement keeps those references and needs its own
approval. Nixie keeps the proposed rule in erasable fields and refuses approval if it can no longer
read the rule.

## Mandates

The assistant can propose a mandate through `rule.propose_mandate`, and the user can propose one
from a device. Nixie refuses invalid allow rules, unknown vault groups and an expiry outside the
permitted window. Approval must arrive before expiry. In `modules/definitions/src/mandate`, keep
that expiry on the rules so they stop matching even if the timer has yet to retire them. End a
mandate to retire its in-force rule changes together. Nixie keeps those rules out of the repo export
so a temporary grant stays local to nixie.
