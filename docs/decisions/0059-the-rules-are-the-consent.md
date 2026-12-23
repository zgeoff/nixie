# 0059: The standard distribution's rules are the consent

- Date: 2026-12-08
- Updated: 2026-12-23
- Decided by: the user
- Status: decided
- Not built yet: the passkey tap, saved passwords and card payments, in
  [Devices and taps](../design/core/devices-and-taps.md), [Vault](../design/features/vault.md) and
  [Wallet](../design/features/wallet.md)

## Decision

In the standard distribution, you give nixie standing consent through rules. Inside your rules,
nixie acts without asking and never tries to prove that you asked.

The standard distribution's configuration sets these consent choices:

- An action of the assistant's whose impact widens access always becomes a question. A change you
  make yourself never does, as [decision 0016](0016-trust-the-definitions-repo.md) says.
- Widening access yourself, or approving the assistant's widening, needs a passkey tap. One tap
  covers the next ten minutes in that browser. Opening a locked secret, removing a passkey and
  changing the automatic lock each take a tap of their own.
- A deny you write after your answer stops later attempts.
- nixie always asks before it adds a site to a saved password and before it uses a locked entry.
- Only you can undo a change to a job definition.
- A rule change has no Undo action.

nixie keeps your secrets from outsiders itself. When a secret would reach a place its binding
doesn't name, nixie refuses or fails and tells you why, and never hands that check to you as a
question or a tap. When a rule allows a purchase, nixie can attempt it without asking if the card is
unlocked and the safety checks pass. nixie relies on any card limit you set with your bank.

## Why

- Give permission once for routine work. Narrow the rule if it allows more than you intended.
- nixie can check a rule without asking a model what you meant.
- Another distribution can set consent another way without a change to the kernel or a feature.
- Your bank counts charges nixie never sees, including repeat charges a merchant makes to a saved
  card.

## Rejected alternatives

| Option                                                                   | Why not                                                    |
| ------------------------------------------------------------------------ | ---------------------------------------------------------- |
| An always-ask list built into the architecture                           | It takes a distribution's choice away from you (2026-12).  |
| Require approval for every high-impact action                            | You would have to approve actions your rules allow.        |
| Require rules for card purchases to draw from a nixie budget             | The nixie budget can differ from your bank's limit.        |
| Require a model to verify your intent every time a rule allows an action | The model can misread what you authorized.                 |
| Ask before the first purchase from each merchant                         | Your bank can cap spending and nixie records the merchant. |
