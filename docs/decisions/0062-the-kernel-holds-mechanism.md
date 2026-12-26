# 0062: The kernel holds mechanism; consent is the distribution's choice

- Date: 2026-12-17
- Updated: 2026-12-22
- Decided by: the user
- Status: decided

## Decision

The kernel runs every action through one path and holds the mechanisms of consent: rulings,
questions, answers and capabilities. It asks the policy at every check, and it enforces only the
ruling, the capability's reach and a rejection the user already gave. It holds no roles, no consent
choice and no reason of its own.

Here "holds" means "keeps". A hold that stops work, such as a pause or the one a restore starts
([decision 0079](0079-a-restored-store-starts-held.md)), is a different thing.

A rejection lasts as long as the work that asked, when the capability names that work, such as a
task run. The kernel then rejects the same operation with the same input again and asks nothing,
unless the policy now allows or denies it. A question that expired, was withdrawn or was put off is
no rejection. The kernel leaves it to whoever makes the capability to name the work or not. The
conversation's capability names none, so the assistant can ask there again.

The distribution decides every consent question: whether a rules feature exists, what widening
access needs, which capability reaches what, who may answer a question, and how presence is handled.
In the standard distribution, [the rules are the consent](0059-the-rules-are-the-consent.md). A host
with no policy does not start, and a distribution that wants no consent passes `allowAll`. Put each
cautious default in the standard distribution's configuration, never in the kernel or a feature. A
feature still declares the facts it knows about its own operations, such as its impact or whether
its send is safe to retry.

## Why

- Each choice sits where the fact it needs is known: the kernel knows the mechanism, and the policy
  holds your preferences.
- A distribution can set consent another way, or leave it out, without a change to the kernel.
- A cautious default built into the kernel or a feature would take that choice away from you and
  from every distribution.

## Rejected alternatives

| Option                           | Why not                                                                                                  |
| -------------------------------- | -------------------------------------------------------------------------------------------------------- |
| an always-ask flag in the kernel | One distribution's caution would bind every distribution.                                                |
| the rule engine in the kernel    | The kernel would name the nouns of rules, and a distribution with no rules would still carry the engine. |
| roles in the kernel              | The capability already decides what an actor can reach, so the policy would check reach twice.           |
