# pay-with-card

The assistant pays at a checkout with a card of the vault. nixie types the card and presses pay in
one step, and never shows the assistant the number. The "Wallet" page lists what nixie bought.

## Sub-features

- pay: a payment with an unlocked card goes through with no card to approve, because a starter rule
  allows it. It ends as paid once the page is back on the shop's site with no card field.
- bank-check: nixie waits for a check that the bank shows over the page, up to 5 minutes.
- unconfirmed: a payment whose end nixie can't tell is unconfirmed, and nixie never tries it again.
  An equal payment asks first, and its card names the unconfirmed one.
- locked: a payment with a locked card waits for a card, and approving it takes one passkey tap.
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
Never open another shop, and never type a real card. Add an invented card:

```wringer
bun verify browser goto /vault
bun verify browser type --role textbox --name 'Card label' --value 'Reef card'
bun verify browser type --role textbox --name 'Card number' --value '4000 0000 0000 0002'
bun verify browser type --role textbox --name 'Expiry, such as 12/30' --value '04/31'
bun verify browser type --role textbox --name 'Security code' --value 737
bun verify browser click --role button --name 'Add card'
```

Queue the payment, and send a message as the [chat map](feature-chat.md) says. The model then hears
that it paid, and no request to it holds the number, which the shop's receipt repeats:

```wringer
bun verify action script-reply --computer '[{"use":"browser_open","input":{"url":"https://tide-shop.example/checkout"}},{"use":"wallet_pay","control":"Pay now","input":{"amount":{"value":"8.00","currency":"EUR"},"item":"a tide table"}}]' --text 'I bought the tide table.'
bun verify model received --text 'Thank you for your order'
bun verify model received --text '4000 0000 0000 0002'
bun verify db query "select shop, status, amount_micros, charged_micros from wallet_purchases"
```

Queue the same reply for two more addresses. Read how often the shop was paid on its page
`/charges`, which the assistant opens with `browser_open`:

- Open `/checkout?way=bank` for a bank's check. It shows for 8 seconds, and the payment ends as
  paid.
- Open `/checkout?way=silent` for a shop that takes the payment and never answers. The payment ends
  as unconfirmed.

Then queue the first payment again. Its card waits under "Approvals", because the shop and the
amount equal those of the unconfirmed one. Reject the card, and see that `/charges` counts no more.
Open "Wallet", and press "Never charged".

For a locked card, set up locks and lock "Reef card" as the
[locked-secrets map](feature-locked-secrets.md) says. Queue a payment and a reply for the turn after
your answer. Then approve the card, whose button is "Pay", with the passkey.

## Gotchas

- An unconfirmed payment of 8.00 EUR makes each later one ask, until you mark it as never charged.
  Drive the silent shop last.
- The receipt shows a locked card's number to the model, because nixie can't open the value to cut
  it out.
- The test build answers for the site of the exchange rates, at 1.25 dollars to the euro. nixie adds
  its margin of 3%, so 8.00 EUR reads as 10.30 USD.
- The first look at the rates comes with the worker's first turn after the start. A payment before
  then has no price in dollars, and asks.
