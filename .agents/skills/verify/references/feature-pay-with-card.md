# pay-with-card

Ask the assistant to buy something with a card from the vault. nixie fills the card fields and
submits the payment without giving the assistant the saved values to type. Open "Wallet" to check
the purchase.

Contents: [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- pay: with an unlocked card and a clear total on the test shop's plain checkout, a starter rule
  allows the payment. It ends as paid once the browser returns to the shop with the card fields
  gone.
- bank-check: nixie waits for a check that the bank shows over the page, up to 5 minutes.
- unconfirmed: nixie records a payment as unconfirmed when it can't tell whether the payment went
  through. nixie never retries it automatically. Before a possible second payment, nixie asks and
  identifies the unconfirmed purchase.
- mark-paid: the assistant can use a receipt to mark an unconfirmed purchase as paid. The starter
  rule `allow-everyday-actions` covers `wallet.mark-paid`.
- currency: when a checkout shows only `$`, the assistant names the currency the shop charges in.
- card fields: the assistant can point out the number, security code, and expiry fields, including
  separate month and year fields.
- shops: Wallet records shops separately when they share a payment processor.
- locked: nixie waits for the user to approve a payment with a locked card. One passkey tap opens
  the number, the expiry and the code.
- no-rate: nixie asks before a payment in a currency that it has no exchange rate for.
- refusal: nixie types nothing when the amount isn't the page's total or it can't identify the card
  fields from the page and the assistant's selections.
- page: pick a month in "Wallet". Switch between "By card" and "By shop". Check that purchases from
  every month still appear below the totals, newest first.
- forget: forget an item in Wallet and check that the amounts stay.
- cancel: the assistant marks a repeating purchase as cancelled.

## How a user reaches it

- Ask in the conversation to buy something, or to say what was bought.
- "Wallet" in "Tinker", at `/wallet`. It links to the "Vault" page, where the cards are.

## How to drive it

Start the disposable local test build with a computer image built from the same branch, as the
[computer map](feature-computer.md) says. Use only the test build's checkout fixtures and an
invented card. The checkout at `https://tide-shop.example/checkout` asks 8.00 EUR.

```wringer
bun verify browser goto /vault
bun verify browser click --role button --name 'Add an item'
bun verify browser click --role button --name Card
bun verify browser type --role textbox --name 'Card label' --value 'Reef card'
bun verify browser type --label 'Card number' --value '4000 0000 0000 0002'
bun verify browser type --role textbox --name 'Expiry' --value '04/31'
bun verify browser type --label 'Security code' --value 737
bun verify browser click --role button --name 'Add card'
```

Once the card is added, press "Close". Queue the payment and send a message as the
[chat map](feature-chat.md) says. Find the purchase in Wallet. Follow "View in Yap" to check the
source thread when available.

```wringer
bun verify action script-reply --computer '[{"use":"browser_open","input":{"url":"https://tide-shop.example/checkout"}},{"use":"wallet_pay","control":"Pay now","input":{"amount":{"value":"8.00","currency":"EUR"},"item":"a tide table"}}]' --text 'I bought the tide table.'
bun verify db query "select shop, status, amount_micros, charged_micros from wallet_purchases"
```

For a bank's check, queue the same reply with the address
`https://tide-shop.example/checkout?way=bank`. The check shows for 8 seconds, and the payment ends
as paid.

For a payment with no exchange rate, queue the first reply with the address
`https://tide-shop.example/checkout?currency=GBP` and currency `GBP`. The test build has no rate for
pounds. Check the approval card for the missing rate, then reject the payment.

For a page with no total, use `https://tide-shop.example/checkout?way=no-total`. Check the approval
card for the missing total.

Open `https://tide-shop.example/checkout?way=split-expiry` to check a bare `$` and unmarked card
fields. Use `vault_inspect` with kind `card` to find the controls. Queue `wallet_pay` for 8.00 CAD
with the selected controls in `card.number`, `card.expiryMonth`, `card.expiryYear` and `card.code`.
Check the receipt. The fixture accepts the payment only when it receives April and the four-digit
year 2031. Check that the bare sign raises no approval question and Wallet records CAD. Wallet
records the purchase as unconfirmed when nixie cannot verify the outcome from the unmarked fields.

On the "Vault" page, press "Reveal card". If you have no passkey yet, press "Add a passkey" in the
sheet. Adding one counts as the tap. Check that one tap reveals the number, expiry and security code
on one line because they belong to one secret. Press "Hide card".

On the "Vault" page, press "Set up locks", then "Lock" on "Reef card". Queue the payment and a reply
for the turn after approval. Press "Pay" and tap the passkey. Check the purchase in Wallet.

To check how the vault stores a card, export the log with an invented card locked before its first
payment. Follow the [export runbook](../../../../docs/runbooks/export-the-log.md). nixie can remove
an unlocked secret from the export, so keep the card locked to check whether the events contain its
values. Search the events for the number and security code, then delete the export.

To check a total that changes while approval waits, request a payment with the locked card at
`https://tide-shop.example/checkout?way=changing`. Wait for the total to change to 9.00 EUR, then
press "Pay". Check that the assistant reports that nothing was charged.

Unlock "Reef card" on the "Vault" page before the checks below, because nixie asks before each
payment with a locked card.

To cancel, queue the payment with `"repeats":"yearly"` in its input, and read the purchase's short
ID in what the model received. Then queue
`--tool-calls '{"calls":[{"name":"wallet_cancel","input":{"purchaseID":"<purchase>"}}]}'`, and check
`cancelled_at_ms` in `wallet_purchases`.

Open the three dots beside the purchase in Wallet. Choose "Forget item", then "Keep". Check that the
item remains. Repeat and choose "Forget for good". Check that the shop, date and amounts stay
without the item.

To test a declined payment, use `https://tide-shop.example/checkout?way=declined`. The shop takes no
money and asks for a card again. Check that nixie records the payment as unconfirmed because the
card fields are still there. In "Wallet", press "Never charged" on the declined purchase. Check the
shop and amount in the dialog. Press "Cancel". On the same purchase, press "Never charged" again.
Confirm with "Mark as never charged". Reload "Wallet". Check that the purchase is still listed.
Check that nixie excludes it from totals and warnings about repeat payments.

Test a restart during payment last. Queue the same reply with
`https://tide-shop.example/checkout?way=silent`. The fixture takes the payment and leaves the
browser waiting for a response. Once the log shows `wallet.payment-started`, wait 5 seconds and stop
nixie with `kill -9`. Follow the [sign-in map](feature-sign-in.md). After the harness restarts
nixie, check that the payment is unconfirmed. If you leave nixie running, it waits 6 minutes before
recording the payment as unconfirmed.

Check the purchase in "Wallet". Before settling it, queue the same payment again. Find the first
purchase on the approval card, then reject the request. Have the assistant read the fixture's
`/receipt` before making another payment. Queue `wallet_mark_paid` with the first purchase ID. With
the starter rule active, Wallet shows the same purchase as paid without an approval card. Check that
the mark created no new purchase and sent nothing to the checkout.

To check shops with one processor, keep a purchase unconfirmed and queue the same amount at the same
checkout with a different invented `shop`, such as `shell-shop.example`. Check that the unconfirmed
purchase doesn't trigger a second-payment question for the other shop, and that Wallet groups the
purchases under separate shops. Use the shop names only in `wallet_pay` and keep the browser on the
test checkout.

## Gotchas

- Tap your passkey to approve a payment. For an unlocked card, nixie accepts a tap from the last 10
  minutes. For a locked card, tap again each time. If you have no passkey yet, press "Add a passkey"
  in the sheet that opens.
- Each call to `browser_open` opens a tab. The computer holds up to 5. Before opening a sixth, call
  `browser_close` with the tab's `tabID`, such as `t1`.
- An unconfirmed payment can trigger a question for the same shop and amount until the purchase is
  marked as paid or never charged. The repeat check groups dollar currencies together.
- The test build serves a rate of 1.25 USD per euro. nixie adds a 3% margin, so 8.00 EUR reads as
  10.30 USD.
- nixie reads the rates on the worker's first turn after startup. Until then, nixie asks before
  paying in euros because it has no rate to convert the amount to dollars.
