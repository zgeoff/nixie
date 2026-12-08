# The wallet

The wallet lets the assistant hold payment cards in the [vault](vault.md), read what they spent and
pay with one. The user adds each card on the vault page, and the bank's limit on the card caps what
nixie spends with it, so nixie keeps no card budget of its own. The
[wallet module](../../../modules/wallet/) owns the purchase records, the wallet page's procedures
and the 3 tools `wallet.read`, `wallet.cancel` and `wallet.pay`. A card's number never reaches the
model: `wallet.pay` fills it into a checkout the way a sign-in fills a password.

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

The wallet part switches the vault's card entries on with `bindCards`, and off when the server
stops. No core module names a card, a purchase or the wallet: the server fills each core list from
`apps/server`, as it does for the vault. The wallet adds to these core lists, and takes its entries
back when the server stops:

- the list of tools that wait while a person holds the desktop, with `wallet.pay`;
- the list of settlers that say what became of an action whose attempt left no result, as
  [an unconfirmed purchase](#an-unconfirmed-purchase) says.

## The rules are the consent

A rule that allows a `wallet.pay` is the user's consent to the purchase, as
[decision 0059](../../decisions/0059-the-rules-are-the-consent.md) says. The starter rules hold
`allow-spending`, which allows `wallet.pay` for every destination, so nixie pays with an unlocked
card whenever no ask or deny rule says otherwise. The starter rules apply only at the first seed, so
a deployment that started before the rule existed copies it into its definitions repo by hand.

```yaml
# the starter rule
allow-spending:
  outcome: allow
  tools: [wallet.pay]
  destinations: ['*']
  note: Your bank's limit on each card caps the spending.
```

A rule can narrow this: an ask rule on `wallet.pay` asks before each purchase, a check on `repeats`
asks before a subscription, and a deny rule refuses a merchant. nixie asks the user about a purchase
in 2 cases whatever the rules say: the card is locked, because only the user's tap opens its key,
and an ask rule matches. The [decision point](../policy/decision-point.md) never lets its consent
checker allow a `wallet.pay`: a purchase needs a rule that allows it, or the user's answer on an
approval card. An allow rule that holds a `lift` matches nothing, as
[rules](../policy/rules.md#the-rule-format) says.

## The tools

`wallet.read` and `wallet.cancel` declare the
[effect](../policy/decision-point.md#effects-and-declarations) `note` and run direct. Neither moves
money. The [tool folder](../../../modules/wallet/src/tool/) holds their inputs, results and
refusals.

- `wallet.read` returns the cards with what each spent this month, the purchases and the purchases
  that repeat until cancelled. A card's `spent` is the sum of its purchases' estimates in the month
  in US dollars, an unconfirmed purchase included. A purchase pages by `before` and `next`, which
  are purchase short IDs. This is the one tool that shows the assistant dollar figures, and only for
  its own cards.
- `wallet.cancel` marks one repeating purchase as cancelled in nixie's record, and cancels nothing
  at the merchant. It refuses `UNKNOWN_PURCHASE` for an ID that no purchase has, and `NOT_REPEATING`
  for a purchase that does not repeat.

An item that the user forgot reads `[forgotten]`. The record of the call keeps the result without
the items, so a forget of a purchase leaves no copy of its item.

## Paying

`wallet.pay` declares the effect `spend`, runs queued and takes a `tab`, an `amount` (a decimal
string and an ISO currency code, in the page's own currency), an `item`, a `submit` element, a
`card` when the vault holds more than one, and `repeats` (`monthly` or `yearly`) for a subscription.
Its destination is the tab's site place, and its amount for the policy is `charged`. The
[wallet tool folder](../../../modules/wallet/src/pay/) holds the code.

```mermaid
flowchart LR
  model[assistant] -->|"wallet.pay"| tool[prepare reads card, origin and page total]
  tool --> point[decision point]
  point -->|"a rule allows"| queue[action queue]
  queue --> broker[payment broker]
  broker -->|"fill frame"| guest[browser guest]
  guest -->|"page and its direct frames"| page[checkout]
  guest -->|"picked frame origins"| broker
  broker --> record[(purchase records)]
  record --> view[wallet page]
```

Every amount named `charged` or `spent` is an estimate in US dollars: the page's total at the day's
reference rate, plus `conversion_margin` for a page in another currency. A page in dollars is
charged its amount, with no margin. With no page total, the estimate uses the declared amount. When
the rate source has no rate for the page's currency, `charged` is null and the purchase goes ahead.
Every `pageTotal` carries the checkout's own currency code.

### Before the decision

The `prepare` hook runs before the decision point and refuses at once, with no approval card, for
`WHICH_CARD` (the vault holds several cards and the call names none), `UNKNOWN_CARD`, `WRONG_KIND`,
`BAD_AMOUNT`, `TAB_GONE` (no open tab has the call's tab ID), `ORIGIN_MISMATCH` (the tab shows no
web page) and `TOTAL_MISMATCH`. It then:

1. reads the tab's live origin, URL and total from the guest, as
   [reading the total](computer.md#reading-the-total) says;
2. refuses `TOTAL_MISMATCH`, with the total the page shows, when that total differs from the
   declared amount to the currency's smallest unit or names another currency, so the assistant reads
   the page again and declares the right amount. A page that shows no total goes ahead on the
   declared amount;
3. converts the amount to US dollars, and keeps the rate and its date in the purchase record;
4. puts the card entry's version and the total the guest observed inside the hashed call, with the
   tab's origin and URL, so an approval covers this card entry and this total alone.

The prepared call asks whatever a rule says when the card is locked. A purchase that repeats takes
no tap of its own: the rules decide it like a one-off purchase, and on a locked card it takes the
lock's tap like any purchase.

### The approval card

A purchase asks the user on a locked card and when an ask rule matches. The card shows the card's
short ID, label and group, the merchant, the declared amount, the total the guest read from the page
or "no total found", `charged` in dollars and whether the purchase repeats. The number never shows.
An entry that changed since the proposal fails the answer as `CONFLICT`, and the attempt as
`ENTRY_CHANGED`. A purchase on a locked card takes a fresh tap, as the
[vault](vault.md#approving-a-call-on-a-locked-entry) says.

### After the decision

The payment broker runs the action, and does these in order:

1. It reads the entry again and refuses with `ENTRY_CHANGED` when the entry is forgotten or its
   version differs from the one the call was prepared on.
2. It writes `purchase.submitting`, then reads the card through the vault's `fill` and sends the
   guest a fill frame with the card's 3 parts and the total of the prepared call. A locked card
   reads only inside the key that the action's tap holds open. The card's number, expiry and code
   live inside that call, and nothing logs the frame.
3. The guest picks the card's fields, as [filling a card](computer.md#filling-a-card) says, and asks
   the broker with `card_frames_picked`, naming the origin of each frame that holds a picked field.
   The broker adds those origins to the senders its [scan](#the-scan-of-a-fill) allows, reads the
   card's lock as its last step, and answers. A card changed, forgotten or locked since the
   decision, without a held key, cancels the fill before the guest types anything.
4. The guest types each part, reads the total again and clicks only while it is the total of the
   prepared call, which includes a total that appears or changes by the click.
5. After the click, the guest waits for a bank's check to end, up to the limit that
   [filling a card](computer.md#filling-a-card) names. A bank's check is a large frame whose origin
   is neither the top frame's nor a picked origin. The call returns `paid` only when the page ends
   on the origin the card was typed on, with no card field and no check. A whole page on another
   origin may be a bank's check or a receipt, and the guest can't tell which, so it doesn't wait for
   that page.

The result of a `paid` purchase carries `status`, the `purchase` ID, the `merchant`, the
`pageTotal`, `charged` and the page after the submit.

A refusal before the guest types a card part ends the action as failed:

| Refusal               | When                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------- |
| `ENTRY_CHANGED`       | the card changed or was forgotten after the decision                                  |
| `TAP_REQUIRED`        | the card is locked and the attempt holds no key                                       |
| `NO_CARD_FIELD`       | the guest finds no card field it may fill, or finds one it may not; has `report`      |
| `TOTAL_CHANGED`       | the total appeared or changed since the call was prepared, so the guest never clicked |
| `PAGE_CHANGED`        | the tab shows another page than the call was prepared for                             |
| `STALE_ELEMENT`       | the submit control or a card field changed after the read                             |
| `ORIGIN_MISMATCH`     | the tab moved to another origin after the decision                                    |
| `CROSS_ORIGIN_SUBMIT` | the card's form posts to an origin other than the page's or its frame's               |
| `TAB_GONE`            | the tab closed after the decision                                                     |
| `FAILED`              | the broker cancelled the fill after the guest picked its fields, before it typed      |

A card fill that fails writes the `account.fill_failed` record and a page dump with no screenshot,
as [debugging a fill](vault.md#debugging-a-fill) says. A call that finds the computer busy asks the
queue to retry.

### The scan of a fill

The scan of the fill's requests passes the card's number and code only in a request that comes from
the merchant's page or a picked frame: its `Origin` header is the top frame's origin or a picked
origin, or it has no `Origin` header and goes to the top frame's origin. It compares origins by
origin, so a hidden controller frame of a payment provider, on the same origin as its field frame,
passes. The picked origins stay allowed until the fill's call returns, the wait for a bank's check
included. After that, the vault's guard refuses every request that holds the card. The scan lets a
request go to any host, because a payment frame usually sends the card to its provider's own API on
a sibling host.

### An unconfirmed purchase

Once the guest has typed any card part, every outcome that nixie can't tell ends as an unconfirmed
purchase, because the page may have submitted on its own: a refusal after the first typed part, a
page that still asks for a card, a bank's check that stayed open, a page that left the checkout's
origin, a computer that stopped answering and a crash after `purchase.submitting`. The attempt then
writes `purchase.recorded` with the status `unconfirmed`, takes its time and its page total from
`purchase.submitting`, and ends the action as done with a result that says so. Nothing asks the
user. The assistant tells the user to check the bank's app and never pays again for it.

A purchase that crashed leaves the attempt with no result. The wallet's settler says so at the
restart sweep, and the sweep writes the same record, so no unknown-outcome card is needed. An
unconfirmed purchase counts in `spent` until the user marks it as never charged on the wallet page,
which writes `purchase.not_charged`. A same-origin page that declines the card reads as paid,
because the guest calls a purchase paid when the page ends on the checkout's origin with no card
field.

## The purchase records

Four record kinds belong to the wallet. The kind `wallet.budget_set` stays so that the log replays,
and nothing reads it.

| Kind                   | Holds                                                                                                                                    |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `purchase.submitting`  | the action, the attempt, the short ID that the purchase will carry, its time, the page total and each plain field, written before a fill |
| `purchase.recorded`    | one purchase: its amounts, currency, merchant, status, what allowed it, where it came from, the card's fingerprint and its repeat        |
| `purchase.cancelled`   | the short ID of a repeating purchase that the assistant marked as cancelled                                                              |
| `purchase.not_charged` | the short ID of an unconfirmed purchase that the user marked as never charged                                                            |

`allowedBy` is the rule and its revision that allowed the purchase, or the approval that let it
through, read from the decision that the queue stored for the action. An older purchase that a
rule's lift allowed reads `lift`. `origin` is the conversation, or the task by its ID. `at` is when
the purchase was submitted. `pageTotal` is the total the guest read last, or null when it found
none.

Every amount of a purchase sits in a plain field, so a forget of the purchase leaves what the
spending view counts. The item the assistant bought is the one erasable field of
`purchase.recorded`, which the [record forget](../core/erasable-fields.md) lists as a forgettable
kind. The `wallet_purchases` projection keeps one row for each purchase, with its status and the
time of its cancel.

## The wallet page

The wallet procedures `wallet.spending`, `wallet.purchases` and `wallet.markNotCharged` serve the
web client's wallet page at `/wallet`, which shows only while the `wallet` feature is on.

- `wallet.spending` takes a month and returns, for each card the vault holds, this month's total,
  0.00 included, then one row with a null short ID for the cards the vault forgot. It also returns
  each merchant with its total and purchase count, highest first, and `unpriced`, the number of
  purchases with a null `charged`, which no total counts. A purchase marked never charged counts in
  none of them.
- `wallet.purchases` returns the purchases newest first, 50 to a page, each with its short ID, time,
  merchant, status, item, `charged`, `pageTotal`, card, repeat, `allowedBy` and `origin`. It pages
  by the short ID of the last purchase of the page before.
- `wallet.markNotCharged` marks an unconfirmed purchase as never charged. It refuses
  `UNKNOWN_PURCHASE` for an ID that no purchase has, and `NOT_UNCONFIRMED` for a purchase that is
  not unconfirmed.

A purchase from a task links to the task, and one from the conversation links to the conversation. A
purchase with no page total shows "no total found", and an unconfirmed one says the money may have
left, with a button to mark it as never charged. The page reminds the user that the bank's limit on
each card caps the spending, and shows only what nixie spent, never the bank's limit or statement.

## Accepted risks

Each of these reaches the user through the wallet page or the bank's app, and none asks the user
first.

- A rule allows a purchase the user did not want. The user returns the item or disputes the charge,
  then narrows the rule.
- A merchant's page embeds a hostile frame, and the card goes into it. The merchant's own page could
  take the number without a frame, so a list of frames would stop nothing more. The user freezes the
  card at the bank.
- A card has no limit at the bank. Nothing caps its spending, so the card form and the wallet page
  tell the user to set one.
- A page charges more than it showed, or shows no total. The bank's limit caps it, and the purchase
  record shows the declared amount and "no total found".
- The merchant's page or a payment frame forwards the card to another host, or a redirect carries it
  on. The scan checks where a request comes from and lets it go to any host, because a check of each
  destination would block the payment frames, and the merchant could still forward the card from its
  own server.
- The page sends the expiry alone, or relays the card in a form the scan can't read. The scan looks
  for the number and the code, which the expiry is useless without.
- The user locks a card while nixie is typing it in. The broker reads the lock last before the guest
  types, so the purchase can finish after a lock made between that read and the click.
- A same-origin page declines the card and reads as paid. The wallet totals count the purchase until
  the user compares them with the bank's app.
- A checkout embedded one level down refuses. When a merchant's checkout sits in a frame of another
  page, its card fields are at depth 2 and the fill refuses with `NO_CARD_FIELD`. nixie tells the
  user why the purchase failed, and the user pays.
- A checkout with only split month and year expiry fields refuses with `NO_CARD_FIELD`, because the
  guest maps `cc-exp` alone.
- Braintree's card frames are unverified. If they break the frame rule, a Braintree checkout
  refuses, and nixie tells the user why.
