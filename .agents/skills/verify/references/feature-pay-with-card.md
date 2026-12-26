# pay-with-card

The assistant pays at a checkout with a card of the vault. nixie types the card and presses pay in
one step, and cuts the number of an unlocked card out of what the assistant reads. The "Wallet" page
lists what nixie bought.

## Sub-features

- pay: a payment with an unlocked card goes through with no card to approve, because a starter rule
  allows it. It ends as paid once the page is back on the shop's site with no card field.
- bank-check: nixie waits for a check that the bank shows over the page, up to 5 minutes.
- unconfirmed: a payment whose end nixie can't tell is unconfirmed, and nixie never tries it again.
  nixie asks before an equal payment, on a card that names the unconfirmed one.
- locked: nixie waits for the user to approve a payment with a locked card. One passkey tap opens
  the number, the expiry and the code.
- no-rate: nixie asks before a payment in a currency that it has no exchange rate for.
- refusal: nixie types nothing when the amount isn't the page's total, or when the page has no card
  field.
- page: "Wallet" shows a month's total for each card and each shop, then the purchases. "Never
  charged" on an unconfirmed purchase takes it out of the totals.
- forget: on a payment in the conversation, the user forgets what it bought. The amounts stay.
- cancel: the assistant marks a repeating purchase as cancelled.

## How a user reaches it

- Ask in the conversation to buy something, or to say what was bought.
- "Wallet" in the main menu, at `/wallet`. It links to the "Vault" page, where the cards are.

## How to drive it

Start the test build with the computer's image, as the [computer map](feature-computer.md) says. Its
shop has a checkout at `https://tide-shop.example/checkout`, which asks 8.00 EUR and takes any card.
Never open another shop, and never type a real card, because a payment there takes real money. Add
an invented card:

```wringer
bun verify browser goto /vault
bun verify browser type --role textbox --name 'Card label' --value 'Reef card'
bun verify browser type --role textbox --name 'Card number' --value '4000 0000 0000 0002'
bun verify browser type --role textbox --name 'Expiry, such as 12/30' --value '04/31'
bun verify browser type --role textbox --name 'Security code' --value 737
bun verify browser click --role button --name 'Add card'
```

Queue the payment, and send a message as the [chat map](feature-chat.md) says. Then check that the
model hears that it paid, and that no request to the model holds the number, though the shop's
receipt repeats it:

```wringer
bun verify action script-reply --computer '[{"use":"browser_open","input":{"url":"https://tide-shop.example/checkout"}},{"use":"wallet_pay","control":"Pay now","input":{"amount":{"value":"8.00","currency":"EUR"},"item":"a tide table"}}]' --text 'I bought the tide table.'
bun verify model received --text 'Thank you for your order'
bun verify model received --text '4000 0000 0000 0002'
bun verify db query "select shop, status, amount_micros, charged_micros from wallet_purchases"
```

For a bank's check, queue the same reply with the address
`https://tide-shop.example/checkout?way=bank`. The check shows for 8 seconds, and the payment ends
as paid.

For a payment with no exchange rate, queue the first reply with the address
`https://tide-shop.example/checkout?currency=GBP` and the currency `GBP`, because the test build has
a rate for the euro alone. A card waits, though "Reef card" is unlocked and a starter rule allows
payments. Read `https://tide-shop.example/charges` before and after you reject it, and check that
the count is the same.

For a page that shows no total, use `https://tide-shop.example/checkout?way=no-total`. A card waits,
and says "no total found".

A card is one secret with the parts number, expiry and code, so one tap shows all of it. On the
"Vault" page, press "Reveal card". With no passkey yet, press "Add a passkey" in the sheet that
opens, which also counts as the tap. The page then shows the 3 parts on one line. Press "Hide card".

For a locked card, press "Set up locks" on the "Vault" page, then "Lock" on "Reef card". Queue the
payment, and a reply for the turn after your answer. Then approve the card, whose button is "Pay",
with the passkey.

To check that nixie keeps no part of the card, export the log while the card is locked, as
[the export runbook](../../../../docs/runbooks/export-the-log.md) says. nixie cuts a secret that it
can open out of an export, and it can't open a locked one, so a number that nixie kept would show.
Search the events for the number and the code, and delete the file.

For a total that changes after you approved, pay with the locked card at
`https://tide-shop.example/checkout?way=changing`. Press "Pay" once the page has been open for 30
seconds, when its total turns to 9.00 EUR. The model hears that nothing was charged.

Unlock "Reef card" on the "Vault" page before the checks below, because nixie asks before each
payment with a locked card.

To cancel, queue the payment with `"repeats":"yearly"` in its input, and read the purchase's short
ID in what the model received. Then queue
`--tool-calls '{"calls":[{"name":"wallet_cancel","input":{"purchaseID":"<purchase>"}}]}'`, and check
`cancelled_at_ms` in `wallet_purchases`.

To forget, stay on the conversation after a payment. Open the turn's line of tools, then the tool
that starts with "Pay 8.00 EUR". Press "Forget" below its result, then "Forget for good". "Wallet"
then lists the purchase as "Something you forgot", with its amounts.

For an error of the shop, use `https://tide-shop.example/checkout?way=declined`. The shop takes no
money and asks for a card again, so the payment ends as unconfirmed. Press "Never charged" on the
purchase before you go on, or the next payment asks first.

Drive the payment that nixie's end cuts off last. Queue the same reply with the address
`https://tide-shop.example/checkout?way=silent`, where the shop takes the payment and never answers.
Once the log holds `wallet.payment-started`, wait 5 seconds and end nixie with `kill -9`, as the
[sign-in map](feature-sign-in.md) says. The harness starts it again, and the payment is unconfirmed.
Without the kill, nixie waits for 6 minutes before it calls the payment unconfirmed.

To see that nixie doesn't try it again, have the assistant open `https://tide-shop.example/charges`,
where the shop says how often it was paid. Then queue the first payment again: a card waits, because
an equal payment is unconfirmed. Reject it, and read the page of the shop once more. Open "Wallet",
and press "Never charged".

## Gotchas

- "Pay" takes a passkey tap, or one from the last 10 minutes. With a locked card, it takes a new tap
  every time. With no passkey yet, press "Add a passkey" in the sheet that opens.
- The computer holds 5 tabs, and `browser_open` takes a new one each time. Close some with
  `browser_close` and their `tabID`, such as `t1`, before a sixth payment.
- After an unconfirmed payment of 8.00 EUR, nixie asks before each later one, until you mark the
  unconfirmed one as never charged.
- The receipt shows a locked card's number to the model, because nixie can't open the value to cut
  it out.
- The test build answers for the site of the exchange rates, at 1.25 dollars to the euro. nixie adds
  its margin of 3%, so 8.00 EUR reads as 10.30 USD.
- nixie first reads the rates on the worker's first turn after the start. Before then, nixie asks
  about each payment in euros, because it knows no price in dollars.
