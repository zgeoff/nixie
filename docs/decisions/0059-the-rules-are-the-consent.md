# 0059: You give nixie standing consent through rules

- Date: 2026-12-08
- Decided by: Not recorded
- Status: decided

## Decision

You give nixie standing consent to act within the limits you set in your rules. nixie enforces
destination restrictions and protects secrets. Some actions always need your approval. When your
rule allows a purchase with an unlocked card and the safety checks pass, nixie buys without asking.
For card spending, nixie relies on the limit you set with your bank.

## Why

- You can give permission once for routine work and narrow the rule when it allows more than you
  wanted.
- nixie can check a rule without asking a model what you meant.
- Your bank counts charges nixie never sees, such as a merchant billing a saved card again.
- You can see each recorded purchase and what authorized it.

## Rejected alternatives

| Option                                                                   | Why not                                             |
| ------------------------------------------------------------------------ | --------------------------------------------------- |
| Require approval for every high-impact action                            | You have to repeat a choice you made in a rule.     |
| Require rules for card purchases to draw from a nixie budget             | The nixie budget can differ from your bank's limit. |
| Require a model to verify your intent every time a rule allows an action | The model can misread what you authorized.          |
| Ask before the first purchase from each merchant                         | You control which merchants the rule covers.        |
