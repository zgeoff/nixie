# The policy decision point

Nixie evaluates tool policy on the host. Even for a tool on the caller's list, nixie checks the
call's effects and resolved destinations against the user's rules before granting authority. Before
attempting queued work with recorded policy inputs, nixie checks policy again so a policy change can
still stop the action.

```mermaid
flowchart TD
  A["Host prepares the call"] --> B["Decision point checks scope, destinations and rules"]
  B -->|Deny| C["Refuse the call"]
  B -->|Ask| D["May hold for the user"]
  B -->|Allow| E["May run the tool or queue the action"]
```

An effect describes what a tool does, such as read or send. A destination is what the call reaches,
such as a site or address. A place is a directory entry for one or more destinations. It carries a
mark, `known` or `self`, which a rule's keywords read, and it grants nothing by itself.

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

## Destinations

No stage gives a destination permission, and neither does a connector or a tool. The user's rules
decide every destination, so the same call to the same destinations gets the same answer.

- An allow rule covers a call only when every destination the call declares matches one of the
  rule's destinations, or when the rule lists none. A rule that lists destinations also covers a
  call that declares none, except a place rule, which covers only a call to the places it lists. A
  tool whose declaration requires a destination never gets an allow when its call lands on none.
- An ask or deny rule catches a call when any destination matches.
- Nixie checks the recipient of a reply as it would for any send. For mail the assistant received,
  the recipient is the sender. For mail the assistant sent, it is the first recipient of that mail.

You can use patterns and these keywords in a rule's destinations.

| Keyword      | Covers a destination when                                                       |
| ------------ | ------------------------------------------------------------------------------- |
| `@known`     | a directory entry marked `known` covers it                                      |
| `@owner`     | a directory entry marked `self` covers it                                       |
| `@assistant` | it matches the assistant's configured mailbox address                           |
| `@task`      | the definition of the task run that makes the call names it in its destinations |

Nixie treats `@self` in older rules as `@owner`. Both match the assistant's mailbox only if a
directory entry marked `self` covers that address. If the user hasn't configured a mailbox for the
assistant, `@assistant` matches nothing.

`@task` covers nothing for a call made outside a task run, and a task definition's destinations give
no permission unless a rule names `@task`. A pattern that starts with `@` and is no keyword fails
the rules file's check.

The outcome of a rule decides how its patterns match. An allow rule reads a pattern as text, so `*`
covers every destination, email addresses included, and `*@example.org` covers each address at that
domain. A deny or ask rule also catches a destination that its pattern names as a place, such as
`evil.example` for `https://www.Evil.example:8443/x`, so it can only catch more. A place rule reads
its patterns as places alone. A read or fetch needs no destinations: `allow-reads` lists none, so a
read goes anywhere that no deny rule blocks.

## Place rules

Nixie keeps the levels of places in rules, so the rules stay the one place that says what a place
may do. The places the user blocked sit in the deny rule `place-blocked`. The places the user trusts
to read sit in the allow rule `place-read`, which covers reading effects. The places the user trusts
to act sit in `place-act`, which lists `@owner` and covers every effect but a spend, adding an
origin to an account, creating an account and installing a package. The same three rules with the
suffix `-personal` hold addresses, numbers and handles, which stay out of the definitions repo. A
place that sits at a lower level than a place that covers it also sits in the ask rule
`place-limits`, with the effects that the covering place would add, so the narrower place asks where
it asked before.

Ordinary rule precedence applies to place rules: a deny rule beats an ask rule, an ask rule beats an
allow rule, and a deny or an ask rule beats `place-act`. Blocking a place narrows `place-blocked`
and needs no tap. Trusting a place, lifting a block and marking a place known widen a rule, so they
take a passkey check that the window covers. See [approvals](approvals.md).

## Permission to act

Ignore an allow rule when its condition errors so an error cannot grant access. At the ask-rule
check, treat a condition error in an ask or deny rule as an ask so the user can decide. An effect
that widens policy, raises a budget or adds a vault origin always asks. A device package install is
outside that set, so an allow rule can cover it. Without one, the call asks. See
[spending](spending.md) for the budget charge.

If no allow rule covers the call's effects and destinations, the call asks. When the tool's
declaration requires a destination, the evaluator needs one before allowing the call by rule. No
model decides whether the user asked for a call: the user's rules are the consent, as
[decision 0059](../../decisions/0059-the-rules-are-the-consent.md) records.

You can grant two tools different permissions even when both declare `write`. In the
[starter rules](../../../deploy/compose/definitions/rules/starter.yaml), keep `draft-widgets` and
remove `manage-displays` to let the assistant edit a widget but ask before publishing it. Check for
other rules that allow the same call. A destination filter alone still allows a write with no
destination, so name the tools you mean to allow.

When the assistant publishes a widget with a feed, places it in a region or restores a layout with
feeds, one rule must cover `write`, `fetch` and every source host, even with the screen offline. To
save a preview, the assistant needs `read` and `write` together. To view it, the assistant needs
only `read`.

The assistant can pin and unpin memories under `allow-memory-writes`. Both calls declare
`memory_write`. To allow the assistant to write about itself alone, check the call's `subject`
argument in a rule.

## Rules from an earlier release

An allow rule that lists no destinations and covers an effect beyond read and fetch once let a send
or a write reach only the places the user knows, the user's own places and the places of the task
run. The seed keeps that meaning for such a rule while the snapshot lists its ID: the rule covers a
call with such an effect as if it held `@known`, `@self` and `@task`, and covers a call that only
reads or fetches as written. The snapshot lists these rules when the snapshot in force before it
listed them or came from before the marks, and it lists none once every such rule names its
destinations, so a rule written after that means what it says. The seed logs
`definitions.rules_read_with_old_destinations` with the IDs, and the rolling rules export writes the
destinations into each rule's file.

A snapshot from before the marks holds a level for each place and no place rule. A call that runs
under such a snapshot decides under the place rules that those levels stand for, and the seed writes
the same rules once, as changes of nixie's own, when it first replaces such a snapshot. A place rule
that the definitions repo already holds stays as the repo wrote it, and the seed logs
`definitions.place_rule_kept`.

## Recorded decisions and attempts

Record the stage that decided the call and the evidence for the verdict, such as the rule revision
that allowed, asked or denied it. The record names the rule that allowed the call, so the assistant
and the client can say what nixie did and why. A decision recorded while a consent checker, a memory
gate or the destination stage still ran keeps its stage, outcome and cause, and replays as the
outcome it recorded, because no stage can reproduce those answers. A record whose stages now end in
another outcome, stage or cause also replays as what it recorded. Read the history as what nixie
decided at the time.

To recheck a queued call, nixie uses current policy and time with the recorded scope and
destinations. Nixie evaluates the queued arguments, including edits made during approval, and can
reuse the recorded lift amount. Nixie stops a denied action even if the user approved it. If the
check now asks about an action that was queued without approval, nixie holds the action. An existing
approval covers an ordinary ask. If the check returns an always-ask verdict and the user gave
routine approval, nixie asks again. When a pinned tool's declaration changes after the decision,
nixie decides the call again under the current rules. On a first attempt, only a change to the
tool's own pin moves a queued call. On a retry, a changed declaration also stops the call, and nixie
retries nothing.

A task runner can queue an action without a tool call. At the attempt check, evaluate the action in
task context and include its declared effects so the evaluator checks them even when the queueing
tool's declaration omits them. Nixie skips the recheck for a queued tool call if the original record
lacks readable policy inputs, including after forgetting erases the arguments and destinations.
