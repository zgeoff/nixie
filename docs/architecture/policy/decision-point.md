# The policy decision point

Nixie evaluates tool policy on the host. Even for a tool on the caller's list, nixie checks the
call's effects and resolved destinations before granting authority by rule or place. Before
attempting queued work with recorded policy inputs, nixie checks policy again so a policy change can
still stop the action.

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

Before changing tool authorization, trace the affected call from dispatch to its policy verdict. If
your change affects queued work, trace how nixie checks policy before attempting the action.

See [tool calls](../connectors/tool-calls.md) for dispatch and the call record, and
[rules](rules.md) for matching and conflicts. See [approvals](approvals.md) for how the user answers
a proposal and [actions](../core/actions.md) for how the queue handles attempts.

## Call scope

The dispatcher builds the call for the evaluator. The host supplies the tool list, connection limits
and where the caller's content came from. Use the rules and places from the call's snapshot. Prefer
the snapshot's tool declaration over the one in code so the evaluator uses the effects in force for
the call. During preparation, the dispatcher can replace the destinations with those the tool will
reach and add effects to the declaration. If preparation adds a send to a read, the evaluator checks
the send too.

The evaluator denies calls without a tool declaration or with no effects. The caller can use a
variant when the list includes its base tool. The evaluator still applies the rules for the variant.
The evaluator denies tools outside the list, connections outside the tool's pinned connections, and
task definitions that request connections beyond the caller's pins. Check connection scope before
resolving destinations or preparing the call so the dispatcher skips those hooks for out-of-scope
calls.

The dispatcher can stop without a policy verdict if the input is invalid or the tool refuses the
call early. Keep work that needs policy authorization out of any preparation path that returns a
result directly because that path skips evaluation. If evaluation throws or times out, the
dispatcher records a denial at the stage the evaluator reached. Even after the evaluator allows a
call, the dispatcher enforces call caps and paid-tool budgets and checks whether the tool version
changed while the decision was pending.

## Destination permission

If a deny rule matches or a place is blocked, the evaluator denies the call before any ask or allow,
even when a more specific place is trusted. A tool can require an ask. The evaluator also requires
an ask for the always-ask set, the effects that widen policy, raise a budget or add a vault origin.
A device package install is outside that set, so an allow rule can cover it. Without one, the call
asks. See [spending](spending.md) for the budget charge.

Check permission for each destination before deciding whether the call can act. The evaluator can
cover a destination through a directory entry, a reply target set by the host, or a pattern from the
task's pinned definition or a matching allow rule. The evaluator can also cover a parseable
destination outside the directory if the call only reads or fetches. A wildcard pattern from a task
cannot grant permission for an email address written without whitespace. A wildcard pattern in an
allow rule can: `*` covers every address, and `*@example.org` covers each address at that domain. An
allow rule must name destinations to grant destination permission. If a destination lacks
permission, the call asks.

## Permission to act

The evaluator can hold a call even at a trusted place if an ask rule matches. Ignore an allow rule
when its condition errors so an error cannot grant access. At the ask-rule check, treat a condition
error in an ask or deny rule as an ask so the user can decide.

Use place trust to authorize a call only when it has destinations and every destination's place
trusts all of the call's effects. The evaluator can use a known place to grant destination
permission without authorizing the call. Read trust covers calls made up of reads or fetches. Act
trust and self trust, which marks the user's own places, cover broader effects subject to the
earlier checks. Spending, creating a vault account or adding a vault origin requires authority
beyond place trust. If place trust falls short, the evaluator can authorize the call by rule. If
neither place trust nor a rule authorizes it, the call asks. When the tool's declaration requires a
destination, the evaluator needs one before allowing the call by rule. No model decides whether the
user asked for a call: the user's rules are the consent, as
[decision 0059](../../decisions/0059-the-rules-are-the-consent.md) records.

If neither place trust nor a rule authorizes a memory write, nixie can send it to the
[memory gate](../core/memory.md) for its own checks. Nixie can also send an ask from a matching
memory rule to the gate. If the rule's condition errors, keep the ask on the action proposal so the
user can see the error. Use an action proposal when holding a call to the memory move tool. To
authorize a self-note move by rule, check the subject explicitly.

## Recorded decisions and attempts

Record the stage that decided the call and the evidence for the verdict, such as the rule revision
or the destination permissions. A decision recorded while a consent checker still ran keeps its
consent result, and replays as the outcome it recorded, because no stage can reproduce a model's
answer. A record whose stages now end in another outcome, stage or cause, such as a send that a `*`
rule covers since the upgrade, also replays as what it recorded, with the destination permissions
and places it recorded. Read the history as what nixie decided at the time.

To recheck a queued call, nixie uses current policy and time with the recorded scope and
destinations. Nixie evaluates the queued arguments, including edits made during approval, and can
reuse the recorded lift amount. Nixie stops a denied action even if the user approved it. If the
check now asks about an action that was queued without approval, nixie holds the action. An existing
approval covers an ordinary ask. If the check returns an always-ask verdict and the user gave
routine approval, nixie asks again. Changing a pinned tool's form or declaration can turn an allow
into an always-ask verdict.

A task runner can queue an action without a tool call. At the attempt check, evaluate the action in
task context and include its declared effects so the evaluator checks them even when the queueing
tool's declaration omits them. Nixie skips the recheck for a queued tool call if the original record
lacks readable policy inputs, including after forgetting erases the arguments and destinations.
