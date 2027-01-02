# How the user's rules decide an action

The user can tell nixie to allow an action, ask first or refuse it. Several rules can apply to the
same request. If the assistant wants to send mail to two people, the server needs permission for the
message as a whole. Adding an allowed recipient can't hide one the user has blocked.

```mermaid
flowchart TD
    Action[Assistant action] --> Deny{Does a rule forbid it?}
    Deny -->|Yes| Refuse[Refuse]
    Deny -->|No| Ask{Question required or restriction unresolved?}
    Ask -->|Yes| Question[Ask]
    Ask -->|No| Allow{Does one rule allow it all?}
    Allow -->|No| Question
    Allow -->|Yes| Permit[Allow]
    Question --> Policy[Check for extra safeguards]
    Permit --> Policy
```

An [action](actions.md) reaches the rules only if the caller can request that kind of work. The
rules can narrow an agent's access. They can't give the agent a tool outside its grant.

## What one rule covers

A rule that refuses an action wins over one that asks, and a rule that asks wins over one that
allows it. The order on the page makes no difference. Even a very specific permission can't override
a refusal. The exception belongs on the rule that would refuse the action. The server records which
versions of the rules decided the outcome.

Suppose one rule allows mail to a printer and another allows mail to a courier. Neither covers
sending the same message to both, which could reveal each address to the other recipient. One rule
must allow the whole list. A rule that asks before writing to the printer still catches the joint
message. If the user blocks all mail except mail to the printer, that exception can't let the
courier receive a copy.

### Which agent a rule is for

A rule names agents by the agent ID that the user and the agents already read in threads. The server
refuses an ID that belongs to no agent. It saves any other ID as the ID of the actor the agent acts
as, which is what an action carries. A caller that is no agent, such as a command typed on nixie's
own machine, has a name of its own. A rule applies to exactly the callers it names, and a rule that
names none applies to every caller.

A saved actor matches nothing when no agent or other caller has it, and nixie shows that beside the
rule.

### When the price is missing

A rule that allows a purchase up to a price limit needs evidence that the price fits. A rule that
asks or refuses above a limit still applies when the price is unknown. Otherwise losing a price
could make an expensive action easier to take. Rules without a price test ignore it.

If the server can't evaluate a condition, that condition can't grant permission. If it could have
required a question or a refusal, the server asks unless another rule already forbids the action.

## When the server asks for more

When the user takes an action directly, nixie can require a [passkey tap](devices.md) without asking
the user to approve the same action again. When the assistant acts, even an allowed action can
require a [card](cards-and-answers.md) if it widens access. For instance, changing a rule can let
the assistant do more in future. To skip that question, a matching permission must have been last
written or approved by the user and explicitly cover the widening or name each effect that requires
a question.

Some reads supply context to the assistant without interrupting work to ask the user. The server
skips such a read if a rule forbids it or if the server can't rule out a refusal.

An approval applies to the action on the card. A new rule requiring approval doesn't undo that
answer, but a new or changed prohibition can stop a [send](sends.md) before its next attempt. The
server compares positions in the event log so two changes in the same millisecond still have an
order.

## Permission for later actions

If no rule covers the action, the card can offer to save a rule allowing similar actions. If an
existing rule requires a question, the card omits that offer. Adding permission would still leave
the question in force. For a tool of a connected server, and for a change to the assistant's
instructions, the offered rule covers any use of the action, and the card says so.

Repeated approvals can prompt a separate suggestion. A rejection among the similar answers in the
same period suppresses that suggestion. Repetition alone never grants permission.

A [mandate](../../guides/examples/rules.md#give-freedom-for-a-while) groups permissions for a
limited time. The [thread that proposed it](../assistant/threads.md#news-goes-back-to-its-thread)
hears when it starts and ends. Approval writes the rules, so later actions face the same checks as
any other action. Expiry takes effect when the rules are read, even if nobody has cleaned up the
expired items. Ending a mandate early retires the unchanged rules together. A rule the user has
since edited has a different [version](../platform/settings-and-versions.md), so ending the mandate
leaves that edit alone.
