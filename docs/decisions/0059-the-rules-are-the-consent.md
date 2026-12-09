# 0059: You give nixie standing consent through rules

- Date: 2026-12-08
- Decided by: the owner
- Status: decided

## Decision

Use rules to give nixie standing consent for eligible actions. nixie enforces destination
restrictions and protects secrets. Even when an allow rule matches, you must approve some actions.
When policy allows a purchase under a rule, nixie can attempt it without asking if the card is
unlocked and the safety checks pass. nixie relies on any card limit you set with your bank.

Read how nixie [authorizes actions](../architecture/policy/decision-point.md) and
[handles checkout](../architecture/policy/spending.md).

## Why

- Give permission once for routine work. Narrow the rule if it allows more than you intended.
- nixie can check a rule without asking a model what you meant.
- Your bank counts charges nixie never sees, including repeat charges a merchant makes to a saved
  card.
- See recent purchases and what authorized them in the wallet.

## Rejected alternatives

| Option                                                                   | Why not                                                    |
| ------------------------------------------------------------------------ | ---------------------------------------------------------- |
| Require approval for every high-impact action                            | You would have to approve actions your rules allow.        |
| Require rules for card purchases to draw from a nixie budget             | The nixie budget can differ from your bank's limit.        |
| Require a model to verify your intent every time a rule allows an action | The model can misread what you authorized.                 |
| Ask before the first purchase from each merchant                         | Your bank can cap spending and nixie records the merchant. |
