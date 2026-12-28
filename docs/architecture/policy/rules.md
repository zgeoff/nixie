# How the user's rules decide an action

A rule answers a question about one action, such as whether the assistant can send a message to two
people. The rules see the recipients together. Permission to write to one person can't carry a
second person along, and adding an allowed recipient can't hide a refusal.

```mermaid
flowchart TD
    Action[Assistant action] --> Deny{Matching deny?}
    Deny -->|Yes| Refuse[Refuse]
    Deny -->|No| Ask{Matching ask or unresolved restriction?}
    Ask -->|Yes| Question[Ask]
    Ask -->|No| Allow{Matching allow?}
    Allow -->|No| Question
    Allow -->|Yes| Permit[Allow]
    Question --> Policy[Distribution policy]
    Permit --> Policy
```

The [kernel](actions.md) asks for a ruling after checking the caller's capability. Rules can't give
a caller an operation it lacks. The standard distribution supplies the policy around the rules,
including when a [passkey tap](devices.md) is needed and when the user gets a
[card](cards-and-answers.md).

## What one rule covers

The order of the rules makes no difference. The ruling credits the versions of the rules that
decided it. A more specific allow can't override a deny. The exception belongs on the deny itself.

Two separate rules allowing mail to one address each don't cover a message to both. One allow must
cover the whole recipient list. An ask or a deny catches even one listed recipient. Exceptions
reverse the test. An exception for one recipient on a deny can't release the other recipients from
it.

The same distinction matters for facts the server can't establish. An unknown price fits no price
limit on an allow and every price limit on an ask or a deny. Rules without a price test ignore it. A
condition that fails to evaluate can't grant permission. If the broken condition could have required
a question or a refusal, the rules ask unless a deny already settles the matter.

## When the distribution intervenes

In the standard distribution, the user's own action goes through the tap check without asking the
user to approve it again. For the assistant, an action that widens access can still require a
question even when an ordinary allow covers it. To lift that question, a matching allow must have
been last written by the user and explicitly cover the widening or name each effect that requires a
question.

The distribution also sets aside reads that supply context without interrupting work. A deny still
stops those reads, as does a denial the server can't rule out.

An approval applies to the action on the card. A later ask doesn't undo that answer, but a new or
changed deny can stop a [send](sends.md) before its next attempt. The server compares positions in
the event log so two changes in the same millisecond still have an order.

## Permission for later actions

When the rules ask because no rule covers the action, the card can offer to save an allow. An
explicit ask gets no such offer because adding an allow would leave the ask in force. Repeated
approvals can prompt a separate suggestion. A rejection among the similar answers in the same period
suppresses that suggestion. Repetition alone never grants permission.

A mandate groups rules for a limited time. Approval writes the rules, so later actions face the same
checks as any other action. Expiry takes effect when the rules are read, even if nobody has cleaned
up the expired items. Ending a mandate early retires the unchanged rules together. A rule the user
has since edited has a different [version](../platform/settings-and-versions.md), so ending the
mandate leaves that edit alone.
