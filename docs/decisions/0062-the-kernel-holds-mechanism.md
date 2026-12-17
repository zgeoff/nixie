# 0062: The kernel holds mechanism; consent is the distribution's choice

- Date: 2026-12-17
- Decided by: the user
- Status: decided

## Decision

The kernel runs every action through one path and provides the mechanisms of consent: rulings,
questions, answers and capabilities. It asks the policy at every check, and it enforces only the
ruling and the capability's reach. It holds no roles, no consent choice and no reason of its own.

The distribution decides every consent question: whether a rules feature exists, what widening
access needs, which capability reaches what, who may answer a question, and how presence is handled.
A host with no policy does not start, and a distribution that wants no consent passes `allowAll`.
Put each cautious default in the standard distribution's configuration, never in the kernel or a
feature. A feature still declares the facts it knows about its own operations, such as its impact or
whether its send is safe to retry.

## Why

- Each choice sits where the fact it needs is known: the kernel knows the mechanism, and the policy
  holds your preferences.
- A distribution can set consent another way, or leave it out, without a change to the kernel.
- Agents have pushed cautious defaults into the architecture more than once, and each one took a
  choice away from you.

## Rejected alternatives

| Option                           | Why not                                                                                                  |
| -------------------------------- | -------------------------------------------------------------------------------------------------------- |
| an always-ask flag in the kernel | One distribution's caution would bind every distribution.                                                |
| the rule engine in the kernel    | The kernel would name the nouns of rules, and a distribution with no rules would still carry the engine. |
| roles in the kernel              | The capability already decides what an actor can reach, so the policy would check reach twice.           |
