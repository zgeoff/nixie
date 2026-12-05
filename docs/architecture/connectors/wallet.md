# The wallet

The wallet lets the assistant hold payment cards in the [vault](vault.md) and read their budgets and
purchases. The user adds each card on the vault page with a monthly budget of its own. The
[wallet module](../../../modules/wallet/) owns the budgets of the cards, the purchase records and
the two tools `wallet.read` and `wallet.cancel`. A card's number never reaches the model, and the
assistant pays by no tool yet: the design for `wallet.pay`, which fills a card into a checkout, is
in [the wallet design](../../design/queue/wallet.md).

The wallet is the `wallet` feature, and it needs the vault and the computer. The config schema
refuses a `wallet` section without a `vault` section and a `computer` section. With no `wallet`
section, nixie offers no wallet tool, and the vault keeps each card entry as stored. `vault.list`
still lists each card, and every other vault call on a card refuses, as
[card entries](vault.md#card-entries) says. The feature ID, `listFeaturesOn` and the part
declaration follow [feature switches](../deployment/server.md#feature-switches).

```yaml
# deployment config. Absent: the wallet is off. It requires the vault and the computer.
wallet:
  conversion_margin: 0.03
```

`conversion_margin` is the fraction to add to a purchase converted from another currency, for the
bank's conversion fee. No built tool reads it: `wallet.pay`, in the wallet design, applies it.

## What the wallet gives the vault

The wallet part binds hooks into the vault service, and unbinds them when the server stops. The
hooks give the vault the record that sets a card's limit, written in the vault's own transaction,
and the limits that the vault list shows. No core module names a card, a purchase or the wallet: the
server fills each core list from `apps/server`, as it does for the vault.

## Card budgets

Each card has a budget `card-<account>` that counts `spend` in a month. The `wallet.budget_set`
record holds its account, its budget ID and its limit in USD micros, and the `wallet_budgets`
projection keeps the newest limit of each budget.

The wallet fills the core list of
[budgets that features fill](../policy/budgets.md#budgets-that-features-fill) with one budget for
each card that the vault still holds. The rule parser reads that list without waiting, so the wallet
keeps the list it last read, and reads it again at its start and after a card is added, changed or
forgotten. The ledger reads each card's limit from the database at each charge. A new card gets a
budget of 65 USD a month and no lifting rule, so every purchase on it asks until the user adds a
rule whose lift names its budget.

## The purchase records

Three record kinds belong to the wallet, besides `wallet.budget_set`. Only tests write
`purchase.recorded`, because no tool pays.

| Kind                  | Holds                                                                                                                         |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `purchase.submitting` | the action, the attempt and the short ID that the purchase will carry, written before a submit                                |
| `purchase.recorded`   | one purchase: its amounts, currency, merchant, `approval` (`lift` or an approval's ID), the card's fingerprint and its repeat |
| `purchase.cancelled`  | the short ID of a repeating purchase that the assistant marked as cancelled                                                   |

Every amount of a purchase sits in a plain field, so a forget of the purchase leaves what the budget
counts. The item the assistant bought is the one erasable field of `purchase.recorded`, which the
[record forget](../core/erasable-fields.md) lists as a forgettable kind. The `wallet_purchases`
projection keeps one row for each purchase, with the time of its cancel.

## The tools

Both tools declare the [effect](../policy/decision-point.md#effects-and-declarations) `note` and run
direct. Neither moves money. The [tool folder](../../../modules/wallet/src/tool/) holds their
inputs, results and refusals.

- `wallet.read` returns the cards with this month's figures, the lifts, the purchases and the
  purchases that repeat until cancelled. `liftBudget` is the card's limit, `liftSpent` is what the
  [ledger](../policy/budgets.md#the-ledger) counted for its budget in the period, and `left` is the
  limit less `liftSpent`, never below 0. `approvedSpent` sums the card's purchases in the same
  period whose `approval` is the ID of an approval and not `lift`. The ledger never counts those
  purchases. A lift is an allow rule in force whose lift names the budget of a card that the vault
  still holds. A purchase pages by `before` and `next`. This is the one tool that shows the
  assistant dollar figures, and only for its own cards.
- `wallet.cancel` marks one repeating purchase as cancelled in nixie's record, and cancels nothing
  at the merchant. It refuses `UNKNOWN_PURCHASE` for an ID that no purchase has, and `NOT_REPEATING`
  for a purchase that does not repeat.

An item that the user forgot reads `[forgotten]`. The record of the call keeps the result without
the items, so a forget of a purchase leaves no copy of its item.
