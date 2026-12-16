# 0059: You give nixie standing consent through rules

- Date: 2026-12-08
- Decided by: the user
- Status: decided

## Decision

Use rules to give nixie standing consent for eligible actions. Inside your rules, nixie acts without
asking and never tries to prove that you asked. nixie keeps your secrets from outsiders itself: it
refuses or fails and tells you why, and never hands that work to you as an approval or a tap. Even
when an allow rule matches, you approve 3 kinds of action: widening a rule or raising a budget,
adding a site to a saved password, and using a locked entry. When policy allows a purchase under a
rule, nixie can attempt it without asking if the card is unlocked and the safety checks pass. nixie
relies on any card limit you set with your bank.

Read how nixie
[authorizes actions](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/policy/decision-point.md)
and
[handles checkout](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/policy/spending.md).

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
