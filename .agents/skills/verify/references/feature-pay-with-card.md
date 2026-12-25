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
- locked: nixie waits for the user to approve a payment with a locked card, which takes one passkey
  tap.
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

For a locked card, set up locks and lock "Reef card" as the
[locked-secrets map](feature-locked-secrets.md) says. Queue the payment, and a reply for the turn
after your answer. Then approve the card, whose button is "Pay", with the passkey.

Drive the unconfirmed payment last. Unlock "Reef card" on the "Vault" page first, because nixie asks
before each payment with a locked card. Queue the same reply with the address
`https://tide-shop.example/checkout?way=silent`, where the shop takes the payment and never answers.
The payment ends as unconfirmed. To see that nixie doesn't try it again, have the assistant open
`https://tide-shop.example/charges`, where the shop says how often it was paid. Then queue the first
payment again: a card waits, because an equal payment is unconfirmed. Reject it, and read the page
of the shop once more. Open "Wallet", and press "Never charged".

## Gotchas

- After an unconfirmed payment of 8.00 EUR, nixie asks before each later one, until you mark the
  unconfirmed one as never charged.
- The receipt shows a locked card's number to the model, because nixie can't open the value to cut
  it out.
- The test build answers for the site of the exchange rates, at 1.25 dollars to the euro. nixie adds
  its margin of 3%, so 8.00 EUR reads as 10.30 USD.
- nixie first reads the rates on the worker's first turn after the start. Before then, nixie asks
  about each payment in euros, because it knows no price in dollars.
