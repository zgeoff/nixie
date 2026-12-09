# 0059: The rules are the consent

- Date: 2026-12-08
- Status: decided

## Decision

nixie trusts you inside the limits you set. Your rules are your consent: when a rule allows an
action and the action turns out not to be what you wanted, the rule needs changing, and nixie did
nothing wrong.

- nixie starts permissive. The starter rules allow everyday work, spending included, and you tighten
  them when you want to.
- You set each limit once, where the resource lives, such as the card limit at your bank or the
  budget on your model key. nixie keeps no copy of a limit that a provider already enforces, and
  keeps a limit of its own only where no provider can.
- Your rules decide what nixie may do. Inside them, nixie acts without asking, whatever prompted the
  action, and never tries to prove that you asked for something.
- Keeping your secrets out of outsiders' hands is nixie's own job, such as a card number from a
  hostile frame or a password from the wrong site. nixie does that work itself: it refuses, or fails
  and tells you why. It never hands the work to you as an approval, a tap or a "did this happen?".
  When you allow a purchase in a rule, the merchant's page, and the frames that page embeds
  directly, are where the card belongs.
- Core asks you, whatever your rules say, in 3 cases only, because nixie can't decide them alone:
  - nixie tries to raise its own limits, by widening a rule or raising a budget;
  - nixie adds a site to a saved password, which decides where that password may go from then on;
  - nixie uses a vault entry you locked. Locking an entry is a limit you set, and only your tap
    opens it.
- nixie keeps a record of what it did and why, which you can open at any time.

## Why

- When every action asks, you learn to approve without reading. Claude Code users approve 93% of
  permission prompts
  ([Anthropic engineering](https://www.anthropic.com/engineering/claude-code-auto-mode)), so a yes
  to an ask is no sign that you read it.
- A provider enforces its own limit better than nixie can copy it. The bank's limit on a card holds
  for every charge, including the charges nixie never sees, such as a merchant charging a saved card
  again.
- Proving that you asked for an action needs a model to judge your words, and a page the model read
  can steer that judge. A rule is plain data that matches the same way every time.
- A human assistant with a company card works under a limit and a statement, and asks no approval
  for each purchase.

## Rejected alternatives

| Option                                                                                                                             | Why not                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| a separate gate in core for each catastrophic outcome, such as spending, installing a package or adding a site to a saved password | Your rules can't turn the gate off, even for an action you'd gladly allow, so each one adds a step to everyday work.    |
| a spend passes only a rule with a lift that charges a nixie budget                                                                 | The budget copies the limit you set at your bank, and drifts from it. Your bank's limit wins anyway.                    |
| a model checks that you asked for the action in your own words                                                                     | It never proves where the words came from, and it adds a model to a decision that a rule makes the same way every time. |
| ask before the first purchase at a new merchant                                                                                    | Your limit covers the loss, and the purchase record shows the merchant.                                                 |

## Consequences

- When a rule allows an action you didn't want, you put it right by undoing the action where it can
  be undone and by narrowing the rule.
- A limit you set at a provider is the one nixie relies on. Without one, such as a card with no
  limit, nothing caps that resource until you add a rule or a limit.
- Each gate that asks or refuses, outside the 3 cases above, needs a reason in this record's terms,
  or it goes. Installing a package still always asks until its own review.
- The decision point's consent checker, which judges whether you asked for a call in typed words,
  goes: your rules cover what it decided.
