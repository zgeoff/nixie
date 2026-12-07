# The wallet

The wallet lets the assistant hold payment cards in the [vault](vault.md), read their budgets and
purchases, and pay with one. The user adds each card on the vault page with a monthly budget of its
own. The [wallet module](../../../modules/wallet/) owns the budgets of the cards, the purchase
records and the 3 tools `wallet.read`, `wallet.cancel` and `wallet.pay`. A card's number never
reaches the model: `wallet.pay` fills it into a checkout the way a sign-in fills a password.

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
bank's conversion fee. `wallet.pay` applies it, as [paying](#paying) says.

## What the wallet gives the vault

The wallet part binds hooks into the vault service, and unbinds them when the server stops. The
hooks give the vault the record that sets a card's limit, written in the vault's own transaction,
and the limits that the vault list shows. No core module names a card, a purchase or the wallet: the
server fills each core list from `apps/server`, as it does for the vault.

The wallet also adds to these core lists, and takes its entries back when the server stops:

- the list of tools that wait while a person holds the desktop, with `wallet.pay`;
- the list of fresh-tap checks, with the wallet's own check;
- the list of settlers that say what became of an action whose attempt left no result;
- the list of readers that fill the body of an approval card, with the purchase card.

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

## The tools

`wallet.read` and `wallet.cancel` declare the
[effect](../policy/decision-point.md#effects-and-declarations) `note` and run direct. Neither moves
money. The [tool folder](../../../modules/wallet/src/tool/) holds their inputs, results and
refusals.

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

## Paying

`wallet.pay` declares the effect `spend`, runs queued and takes a `tab`, an `amount` (a decimal
string and an ISO currency code, in the page's own currency), an `item`, a `submit` element, a
`card` when the vault holds more than one, and `repeats` (`monthly` or `yearly`) for a subscription.
Its destination is the tab's site place, and its amount for the policy is `charged`, the cost in US
dollars. The [wallet tool folder](../../../modules/wallet/src/pay/) holds the code.

```mermaid
flowchart LR
  model[assistant] -->|"wallet.pay"| tool[prepare reads card, origin and page total]
  tool --> point[decision point]
  point -->|"lift or the user's approval"| queue[action queue]
  queue --> broker[payment broker]
  broker -->|"read card"| vault[(vault)]
  broker -->|"fill frame"| guest[browser guest]
  guest -->|"fill, recheck total, submit"| page[checkout]
  broker --> record[(purchase records)]
```

### Before the decision

The `prepare` hook runs before the decision point and refuses at once, with no approval card, for
`WHICH_CARD` (the vault holds several cards and the call names none), `UNKNOWN_CARD`, `WRONG_KIND`,
`BAD_AMOUNT`, `NO_RATE` (the rate source has no rate from the page's currency to dollars),
`TAB_GONE` (no open tab has the call's tab ID) and `ORIGIN_MISMATCH` (the tab shows no web page). It
then:

1. reads the tab's live origin, URL and total from the guest, as
   [reading the total](computer.md#reading-the-total) says;
2. converts the amount to US dollars at the day's reference rate of the shared rate source and adds
   `conversion_margin` for the bank's conversion fee. A page in dollars is charged its amount, with
   no margin. The `charged` amount is what a lift and the budget check, and the purchase record
   keeps the rate and its date. The card's own currency shows only as an approximate figure beside
   it;
3. puts the card entry's version and the total the guest observed inside the hashed call, with the
   tab's origin and URL, so an approval covers this card entry and this total alone;
4. sets the prepared call's `canLift`, which the decision point reads for any spend.

`canLift` is false when the page's total is missing, differs from the declared amount, or names
another currency, when the card is locked, and when the call repeats. A total matches when it equals
the declared amount to the currency's smallest unit. A call on a locked card is also always asked,
whatever a rule says. The decision before each attempt reads the lift's amount again from what the
lift charged.

A `wallet.pay` passes without asking only under a lifting rule whose budget is the card's, whose
destinations include the merchant's site place and whose `perAction` covers `charged`, with
`canLift` true, while the card's budget covers `charged`. The ledger reserves the charge as it does
for every lift, so two purchases at the card's last room cannot both pass. Every other `wallet.pay`
asks the user. A purchase that the user approves never counts against the budget.

### The approval card

The card shows the card's short ID, label and group, the merchant, the declared amount, the total
the guest read from the page or "no total found", `charged` in dollars with the card's currency
beside it, and whether the purchase repeats. A total that differs from the declared amount shows
both. The number never shows. An entry that changed since the proposal fails the answer as
`CONFLICT`, and the attempt as `ENTRY_CHANGED`.

A one-off purchase on an unlocked card is a passkey check, and the passkey window covers it. A
purchase that repeats, and a purchase on a locked card, take a fresh tap every time, as
[fresh taps](#fresh-taps) says.

### After the approval

The payment broker runs the action, and does these in order:

1. It reads the entry again and refuses with `ENTRY_CHANGED` when the entry is forgotten or its
   version differs from the one the card showed.
2. It writes `purchase.submitting`, then reads the card through the vault's `fill` and sends the
   guest a fill frame with the card's 3 parts, its payment frames and the total that the approval
   bound. A locked card reads only inside the key that the action's tap holds open. The card's
   number, expiry and code live inside that call, and nothing logs the frame.
3. The guest types each card part into a field whose `autocomplete` names it, in a frame of the
   merchant's origin or of one of the card's payment frames. It reads the total again, and clicks
   only while the total is the bound one. [Filling a card](computer.md#filling-a-card) says how.
4. After the click, the guest waits for a bank's check to end, up to the limit that
   [filling a card](computer.md#filling-a-card) names. A check is a large frame whose origin is
   neither the merchant's nor one of the card's payment frames. The call returns `paid` only when
   the page ends on the origin the card was typed on, with no card field and no check. A whole page
   on another origin may be a bank's check or a receipt, and the guest can't tell which, so it
   doesn't wait for that page. When the page ends on another origin, the check stayed past the wait,
   or the page still holds a card field, the click went out and nobody knows whether the money
   moved. The attempt then ends as an [unknown outcome](#an-unknown-outcome) and writes no purchase
   record until the user answers.

The result of a `paid` purchase carries `status`, the `purchase` ID, the `merchant`, the
`pageTotal`, `charged`, the card's `cardCharge` when the card bills in another currency, and the
page after the submit. The user settles an unknown outcome from the bank's app.

A refusal before the click ends the action as failed, and its charge goes back to the budget:

| Refusal               | When                                                             |
| --------------------- | ---------------------------------------------------------------- |
| `ENTRY_CHANGED`       | the card changed or was forgotten after the approval             |
| `TAP_REQUIRED`        | the card is locked and the attempt holds no key                  |
| `NO_CARD_FIELD`       | the guest finds no card field it may fill; carries `report`      |
| `TOTAL_CHANGED`       | the total changed after the approval, so the guest never clicked |
| `PAGE_CHANGED`        | the tab shows another page than the call was prepared for        |
| `STALE_ELEMENT`       | the submit control or a card field changed after the read        |
| `ORIGIN_MISMATCH`     | the tab moved to another origin after the approval               |
| `CROSS_ORIGIN_SUBMIT` | the card's form posts to another origin                          |
| `TAB_GONE`            | the tab closed after the approval                                |
| `FAILED`              | the browser failed before it typed a card part                   |

A `FAILED` reply after the guest typed a card part may follow the click, so the attempt ends as an
unknown outcome.

A refusal after the guest typed a card part clears every card field of the tab. A card fill that
fails writes the `account.fill_failed` record and a page dump with no screenshot, as
[debugging a fill](vault.md#debugging-a-fill) says. A call that finds the computer busy asks the
queue to retry.

### Fresh taps

The wallet adds its own check to the list of fresh-tap checks that the proposals module keeps, as
the [vault](vault.md#approving-a-call-on-a-locked-entry) does for a locked entry. A purchase that
repeats takes a fresh tap every time, and so does a purchase on a locked card, where the vault's
check opens the card's key. For a row that either check matches:

- no passkey window covers the answer, and the card offers no "always allow";
- `approvals.answerProposals` refuses the row with `PASSKEY_REQUIRED`, and the host's route refuses
  it too;
- the answer carries `prf` beside the passkey, or `entryKey` for a
  [sealed entry](vault.md#sealed-entries), and the action waits in a
  [hold for a fresh tap](../core/actions.md#a-hold-for-a-fresh-tap) when a retry, a restart or a
  pause leaves it with none.

No lift passes a `wallet.pay` on a locked card or one that repeats.

### An unknown outcome

An attempt that wrote `purchase.submitting` may have clicked, so a crash or a computer that stops
answering leaves an unknown outcome. An attempt that wrote none never clicked: a restart or a claim
fails it and gives its charge back. The user answers an unknown purchase with one of the
[choices for an unknown outcome](../core/actions.md#reconciling-an-unknown-outcome):

- It did not happen fails the action and gives the charge back.
- It happened settles the action as done, and Drop fails it with `dropped`. Both keep the charge,
  because the money may have left, and each writes `purchase.recorded` from the submitting record
  with the page total unknown.
- Retry is refused, and the digest leaves it out, because the checkout may already have taken the
  money.

## The purchase records

Three record kinds belong to the wallet, besides `wallet.budget_set`.

| Kind                  | Holds                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `purchase.submitting` | the action, the attempt, the short ID that the purchase will carry and each plain field of the purchase, written before a fill |
| `purchase.recorded`   | one purchase: its amounts, currency, merchant, `approval` (`lift` or an approval's ID), the card's fingerprint and its repeat  |
| `purchase.cancelled`  | the short ID of a repeating purchase that the assistant marked as cancelled                                                    |

`wallet.pay` writes `purchase.recorded` for a `paid` call, and for an unknown outcome that the user
answers with It happened or Drop. Its `rate` holds the exchange rate and its date, and is null when
the page is in USD. `wallet.read` shows an approval's ID as `owner`.

Every amount of a purchase sits in a plain field, so a forget of the purchase leaves what the budget
counts. The item the assistant bought is the one erasable field of `purchase.recorded`, which the
[record forget](../core/erasable-fields.md) lists as a forgettable kind. The `wallet_purchases`
projection keeps one row for each purchase, with the time of its cancel.

A merchant can charge more than the page showed, and a merchant that saved the card can charge it
again. nixie sees neither: the bank's limit on the card caps both, and the purchase records let the
user spot them in the bank's app. A repeating purchase counts once, when it is made.
