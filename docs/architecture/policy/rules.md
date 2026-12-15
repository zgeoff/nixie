# Rules

The user sets standing limits on what the assistant can do. Nixie matches calls against rules,
including restrictions on effects such as sending a message. A matching deny takes priority over an
ask for approval, and an ask takes priority over an allow. Nixie applies proposed rules with the
user's approval and accepts rule edits directly from the user's repo. The user can end a mandate to
retire all of its rule changes that are still in force before the mandate's rules expire.

Before changing policy rule code, trace the affected call or rule update and check that the path
preserves these constraints.

The [decision point](./decision-point.md) checks rules alongside the other limits on a call. See
[approvals](./approvals.md) for how nixie binds the user's answer to a proposal and
[definitions](../core/definitions.md) for how nixie loads the user's repo.

## Matching calls

Nixie requires the call to meet all the fixed restrictions a rule specifies. When an allow rule
restricts effects, sources or the values of a list argument, nixie requires a nonempty set of values
and checks that the rule covers all of them. When an allow rule lists destinations, nixie checks
that it covers every destination of the call. If the call has none, nixie skips place rules and
cannot allow the call if the tool requires a destination. For an ask or deny, nixie requires at
least one covered value for each fixed restriction of those kinds. A matching deny beats an ask, and
a matching ask beats an allow, regardless of specificity. When nixie chooses among matching rules of
the same outcome, it picks the first by ID.

Name the task definitions a rule covers in `tasks`. Its [condition](#conditions) reads a task run's
definition ID as `task`. List exceptions in `except`. Each block holds only fixed restrictions, and
a call that a block matches skips the rule before nixie evaluates its condition. A block on an allow
rule matches with the ask and deny semantics, so one covered value of each field is enough. A block
on an ask or deny rule matches with the allow semantics, so the block must cover every value. Either
way, a call that a block covers only in part gets the stricter outcome. Nixie refuses a block with
no field, because that block would skip every call.

Name the destinations a rule covers in `destinations`, with patterns and the keywords `@known`,
`@owner`, `@assistant` and `@task`. See how
[nixie checks destinations](decision-point.md#destinations). With `*` in an allow rule, nixie can
write to anyone, so narrow the rule to the domains the user wants.

## Conditions

To add a condition to a rule, write a boolean expression in Common Expression Language (CEL) and
explain it in a note in plain words. Keep the language, input and work limits in the condition
evaluator because a timer cannot interrupt synchronous evaluation. When a tool declares content
anywhere in an argument, omit the whole argument from the condition's input. Evaluate local time
from the call's timestamp and an explicit time zone so replay ignores the host's time zone.

Nixie evaluates the condition after the fixed fields match. If the condition is false, nixie skips
the rule. On a condition error, nixie skips an allow rule and treats an ask rule as a match. If
nixie reaches the check for ask rules, it gives a deny with a condition error priority over matching
ask rules and records the error as the reason for asking. Nixie still refuses the call if a matching
deny has a true condition.

## Rules in force

Store rule versions with their policy snapshots in the definitions module. Keep the rule ID across
edits and advance its revision when the version in force changes. For device requests to remove a
rule or edit its destinations, check the revision the user saw so stale requests cannot change a
newer version. Refuse empty destination lists and changes that widen authority, such as removing an
ask rule.

Compare the authority of both versions before calling a change a narrowing. When the outcome stays
the same, count a proven restriction on which calls match as reducing authority under an allow rule
and increasing it under an ask or deny rule. Treat a change to the CEL expression of an existing
rule as a widening because nixie cannot prove that one expression implies another. Check whether an
exact tool name grants extra authority.

A destination change narrows an allow rule only when the new destinations lie inside the old ones,
and narrows a deny or an ask rule only when the old lie inside the new, each judged by what the
matchers of that rule cover. Adding a keyword to an allow rule widens it, and so does any change
that the check cannot prove.

An exception carves calls out of its rule, so removing a block narrows an ask or deny rule, adding
one narrows an allow rule, and any other change to the blocks widens.

## Repo conflicts

When nixie loads rule edits from the user's repo, it can apply wider permissions without a second
approval because it treats those edits as authorized. This holds for the repo only: the user must
still approve an increase in permissions that a change inside nixie proposes. In otherwise valid
rule files, nixie skips an allow with an unknown top-level field and drops the field from an ask or
deny. Keep that distinction so a release cannot grant wider authority by ignoring a restriction it
does not understand. Nixie refuses a rules file that uses a retired name: the field `definitions` or
`jobs`, the context `job`, or the condition variable `definition`. Each fault gives the rename, such
as `rename definitions to tasks`. Nixie also refuses a rules file with a destination that starts
with `@` and is no keyword, and the fault names it.

Nixie gives a change made inside nixie priority over the repo entry with the same ID, even if the
change removes the rule. The one exception is a job's rule change, which a seed retires when the
repo moves its rule, as [A job's rule changes](#a-jobs-rule-changes) describes. Nixie drops its
separate change when the loaded repo rules match the change. Until then, nixie reports a conflict if
the loaded repo version differs from the version the change was based on. Nixie keeps the change in
force so a repo edit cannot silently reverse it.

If the user keeps nixie's version, nixie uses the current repo version as the new base for its
change. If the user keeps the repo's version, nixie retires its change and applies the repo version
or removal without a widening check. Check the versions the device saw so a stale choice cannot
settle the conflict. Commit the choice with the resulting policy snapshot so a failed seed cannot
settle the conflict.

## Proposed rules

Create a rule and approve the action when nixie accepts the user's **Always allow** choice on an
action proposal. For an action with no destination, list `@task` in the rule so the tool reaches no
destination of its own.

Nixie can separately suggest a standing allow rule after enough recent one-time approvals of calls
recorded with the ask reason `no_rule`. Nixie groups those calls by tool name and variant, call
context, and destination set, so approvals for one set of recipients do not count for another.
Within each group, nixie skips a new suggestion if the user declined a call in the window, a
suggestion is still open, or nixie is still waiting after a declined or lapsed suggestion. If the
user later declines a call in the group, nixie withdraws the group's open suggestion. Nixie skips
forgotten examples and uses shared scalar arguments as checks, leaving out lists and declared free
text.

Never offer **Always allow** or suggest a standing rule for a browser click or form fill. The
browser can assign the same element number to a different control the next time it reads the page.
The user can still trust the site through [Places](./approvals.md#the-action-hash).

Keep references to the approved examples with a suggestion. When a user edits a pending or deferred
proposal, nixie checks its hash and replaces the proposal in the same transaction. Nixie keeps the
references and requires approval of the replacement. Nixie keeps the proposed rule in erasable
fields and refuses approval if it can no longer read the rule.

## A job's rule changes

When `task.define` creates a job, or changes what the job may do, nixie checks whether the job's
tools would ask at every job run, and proposes the rule changes that stop it, as one `rule_change`
card with the cause `task_rules`.
[Decision 0061](../../decisions/0061-a-jobs-yes-is-a-rule-change.md) gives the reason.

- On each ask rule that a job run's call always meets, matched on tools, effects, contexts, tasks or
  expiry only, the card adds an `except` block that names the job.
- For each tool that no allow rule covers, the card adds an allow rule `task-<short ID>` for the
  job, the tool, its effects and `@task`, so the job's calls reach the destinations that its
  definition lists.
- The card lists each tool whose calls an ask rule that reads the call may still catch.
- The card never changes a deny rule, or a rule whose match depends on arguments, destinations,
  sources or a condition.

The yes writes each change as a runtime rule change by the user, and seeds in the same transaction.
The approval refuses with `CONFLICT` when a changed rule, an added rule ID, the job's authority, or
the authority that an open job run or an unread fire pinned moved since the card opened. The
authority is a hash of the job's version without its name, trigger and on or off switch.

nixie takes a job's rule changes back, always as narrowings, when the job's authority leaves force:
on an undefine, on a define or an undo that changes the authority, on a create under a reused ID,
and when the repo's version of the job with another authority goes in force. The same change
withdraws the job's open card. **Undo** on the approved card reverses only what that yes wrote, rule
by rule, while each rule is still at the revision the yes left, and names each rule changed since.

A seed retires a job's rule change once the repo moves its rule, and the repo's version applies.
nixie refuses to restart, or raise the limit of, a job run pinned to an authority that the job's
newest yes doesn't cover.

## Mandates

The assistant can propose a mandate through `rule.propose_mandate`, and the user can propose one
from a device. Nixie refuses invalid allow rules, unknown vault groups and an expiry outside the
permitted window. The user must approve the mandate before it expires. Keep that expiry on the rules
so they stop matching even if the timer has yet to retire them. End a mandate to retire its in-force
rule changes together. Nixie keeps those rules out of the repo export so a temporary grant stays
local to nixie.
