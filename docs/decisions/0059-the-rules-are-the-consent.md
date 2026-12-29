# 0059: The standard distribution's rules are the consent

- Date: 2026-12-08
- Updated: 2026-12-29
- Decided by: the user
- Status: decided

## Outcome

Your rules are still the consent. A rule that you approved on a card can lift a question that
requires your permission, as a rule you last wrote, edited or restored does. A rule that the
assistant proposed stays the assistant's after you approve it. The rule must still explicitly cover
widening access, or name in full every effect that requires a question. Under "Decision at the
time", the limit to a rule that you last wrote, edited or restored no longer applies.

Marking a place known needs no passkey tap, although nixie asks before the assistant marks one.

Rule changes have no general undo. To reverse a change, edit, retire or restore the rule.

The assistant can ask to add the site of a sign-in page to a saved password without choosing a
button. Once the entry names the page's site, the assistant can ask to add the site that receives
the form. When the page has one destination, the assistant can leave out the button. When it has
several, nixie shows the assistant which buttons it can choose and waits for a choice. If your rules
require a card, the card names the exact site and approving it adds only that site.

On an approved card in the web client, press "Undo" to take back only the rules that the card wrote.
A rule that you changed after the approval can stay. That button is the one exception to the line
below that says a rule change has no Undo action.

## Decision at the time

In the standard distribution, you give nixie standing consent through rules. nixie checks those
rules without trying to prove that you asked for each action.

The standard distribution configures how nixie handles consent.

- By default, nixie asks before the assistant widens access or takes certain actions, such as adding
  a site to a saved password or using a locked entry.
- Only a [matching allow](../architecture/policy/rules.md) that you last wrote, edited or restored
  can lift that question. The same rule must explicitly cover widening access or name in full every
  effect that requires a question. When the action widens access, every effect counts. If there are
  no names to match, the rule must explicitly cover widening.
- nixie never asks you to approve a change you make yourself, as
  [decision 0016](0016-trust-the-definitions-repo.md) says.
- Widening access yourself, or approving the assistant's widening, needs a passkey tap. One tap
  covers the next ten minutes in that browser. Opening a locked secret, removing a passkey and
  changing the automatic lock each take a tap of their own.
- A deny you write after your answer stops later attempts.
- Only you can undo a change to a task definition.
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
