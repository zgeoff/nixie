# The policy decision point

Nixie evaluates tool policy on the host. A tool on the caller's list still needs permission for what
it does and where it reaches. Nixie checks those limits before granting authority by rule or
consent. For queued work with recorded policy inputs, nixie decides again before an attempt so a
change in policy can still stop the action.

```mermaid
flowchart TD
  A["Host prepares the call"] --> B["Decision point checks scope, destinations and authority"]
  B -->|Deny| C["Refuse the call"]
  B -->|Ask| D["May hold for the user"]
  B -->|Allow| E["May run the tool or queue the action"]
  B -->|Gate or ask sent to the memory gate| F["May hand the write to the memory gate"]
```

An effect describes what a tool does, such as read or send. A destination is what the call reaches,
such as a site or address. A place is a directory entry that assigns a trust level to one or more
destinations.

[Tool calls](../connectors/tool-calls.md) covers dispatch and the call record. [Rules](rules.md)
covers matching and conflicts. [Approvals](approvals.md) covers how the user answers a proposal, and
[actions](../core/actions.md) covers how the queue handles attempts.

## Call scope

The dispatcher in `modules/tools/src/` builds the call for the evaluator in
`modules/policy/src/rule/`. The host supplies the tool list, connection limits and where the
caller's content came from. The call's snapshot supplies rules, places and tool declarations. Prefer
its declaration over the one in code so the decision uses the effects in force for the call.
Preparation can replace destinations with what the tool actually reaches and add effects to the
declaration. A call prepared as a send still faces the send checks when its declaration starts with
a read.

The evaluator denies calls without a tool declaration or with no effects. A variant can use its base
tool's place on the caller's list while facing rules specific to the variant. The evaluator denies
tools outside the list, connections outside the tool's pinned connections, and task definitions that
request connections beyond the caller's pins. Check connection scope before destination resolution
and preparation so the dispatcher skips those hooks for out-of-scope calls.

Invalid input and a tool's early refusal can end dispatch without a policy verdict. Preparation can
also return a result directly, so keep work that needs policy authorization out of that path. If
evaluation throws or times out, the dispatcher records a denial at the stage the evaluator reached.
A policy allow still leaves dispatch limits in force, including call caps, paid-tool budgets and the
check for a tool version that changed while the decision was pending.

## Destination permission

A matching deny rule or a blocked place stops the call before any ask or allow. A block wins even
over a more specific trusted place. A tool can require an ask, as can effects that spend money,
widen policy, raise a budget, add a vault origin or install a device package. A matching allow
rule's spending lift can skip the spending ask within its per-action cap for a budget the call
permits. A lift leaves the tool's own required ask, other protected effects and later checks in
force. [Spending](spending.md) covers the budget charge.

Give a destination its own permission before deciding whether the call can act. A directory entry, a
call with only read or fetch effects to a parseable destination outside the directory, a
host-established reply target, or a destination pattern from the task's pinned definition or a
matching allow rule can cover it. A wildcard in a task or rule pattern cannot cover an email address
for this check. A rule that allows a tool without naming destinations supplies no destination
permission. If a destination lacks permission, the call needs consent to reach the later checks.

## Permission to act

An ask rule can hold a call even at a trusted place. An allow condition that errors supplies no
permission. At the ask-rule check, a condition error in an ask or deny rule counts as an ask. Keep
those outcomes distinct so a broken condition neither grants access nor turns an uncertain denial
into a hard refusal.

Place trust can allow a call when the call has destinations and each destination's place trusts the
full set of effects. A place marked known can cover a destination without authorizing the call. Read
trust covers calls made up of reads or fetches. Act trust and self trust, which marks the user's own
places, cover broader effects subject to the earlier checks. Spending, creating a vault account or
adding a vault origin requires authority beyond place trust. The evaluator can grant authority by
rule when place trust falls short, or by consent when neither grants authority. The evaluator
withholds an allow from a rule or consent when the declaration requires a destination and the call
has none.

The consent checker is a separate model that checks whether the user requested the call. It reads
the user message for the turn or recent user messages linked to a task. Before asking the checker,
nixie verifies that the user's typed words cover the destinations. The user can cover a destination
by typing its place or a name unique to that place. Pasted text supplies no destination evidence.
Nixie needs both checks to pass, so an unavailable or uncertain checker leaves the call waiting when
consent is the remaining source of authority. Reuse the consent result at the fallback so one call
cannot get two answers from the checker. Consent can fill a permission gap, while a proposal still
needs the user's answer through the approval path.

At the fallback, a memory write can go to the [memory gate](../core/memory.md), which applies its
own checks. An ask from a matching memory rule can hand review to that gate as well. A condition
error keeps a memory rule's ask on the action proposal so the user can see the error. A memory
re-file waits on an action proposal when it needs review. A rule must explicitly check the subject
to cover a self-note move.

## Recorded decisions and attempts

The call record keeps the deciding stage and the evidence for the verdict, such as the rule
revision, destination permissions or consent result. When the record has replay inputs, the replay
helper uses its snapshot, time and consent result to judge the recorded call without asking the
checker again.

The attempt check in `apps/server/src/action/` uses current policy and time with the recorded scope,
destinations and consent. It evaluates the queued arguments, including edits made during approval,
and can reuse the recorded lift amount. A denial stops even an approved action. A new ask holds an
action queued without approval. An existing approval answers an ordinary ask, but a routine approval
cannot answer an always-ask verdict. A change to a pinned tool's form or declaration can turn an
allow into that verdict.

A task runner can queue an action without a tool call. The attempt check uses the task as caller and
includes the action's own declared effects, so a declaration for the tool that queues the action
cannot hide what it does. Queued tool calls skip the recheck if the original record lacks readable
policy inputs, including after forgetting erases the arguments and destinations.
