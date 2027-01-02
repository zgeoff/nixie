# Pay with a card

Set a spending limit at your bank before adding a card to nixie. With the starter rules, the
assistant can pay with an unlocked card without asking first. Lock the card in "Vault" to approve
each payment with a fresh passkey tap.

## Add a card

The assistant needs its [computer](sandbox-host.md) to pay. Without it, "Wallet" still lists past
purchases.

1. Open "Vault", press "Add an item" and choose "Card". Give the card a label that distinguishes it
   from your other cards.
2. Enter the number, expiry and security code in the card form. Keep them out of the conversation.
3. Press "Add card". Once nixie adds the card, press "Close" and find its label in "Entries".
4. To approve every payment, press "Lock" beside the card. If nixie needs to set up locks, add a
   passkey if prompted, then tap it and save the recovery code somewhere safe. If you already set up
   locks, the card locks without a tap. The button changes to "Unlock".

## Ask for a purchase

1. In the conversation, name the shop, item, price and card label. Say whether the payment repeats.
   If the checkout shows only `$` and you know the currency, include it with the price.
2. If nixie asks you to approve a payment, open it in "Approvals". Check the shop, payment sites,
   item, total, card and how often the payment repeats. If the details match, press "Pay".
   Otherwise, press "Reject", then press "Reject" again to confirm.
3. Open "Wallet". Pick a month and choose "By card" or "By shop" to compare totals. The purchases
   below span all months, newest first. Follow "View in Yap" when available to open the thread
   behind a purchase.

The dollar amounts are estimates. For other currencies, nixie uses a daily exchange rate and adds a
margin. With the starter rules, nixie asks before paying when it has no rate. "Wallet" counts
purchases without a rate separately from the dollar totals.

## Check an unconfirmed payment

Check your bank before asking the assistant to pay again. The shop could have charged the card even
if the page stopped responding. nixie never retries an unconfirmed payment. With the starter rules,
nixie asks before paying the same amount in the same currency at that shop again. For this check,
nixie treats all dollar currencies as the same currency.

Ask the assistant to look for a receipt or check the shop's order history. If the shop shows the
payment went through, ask the assistant to mark the purchase as paid. Leave it unconfirmed while the
outcome is unclear.

Marking it as never charged removes it from spending totals. Marking it as paid or never charged
stops it from triggering a warning about a repeat payment. You can't undo either mark.

Only when the bank confirms there was no charge, press "Never charged" on the purchase in "Wallet".
Check the shop and amount in the dialog. Press "Cancel" to leave the record alone or "Mark as never
charged" to confirm. The purchase stays in the list with a note that you marked it.

## Cancel a subscription or forget an item

Cancel a subscription with the shop first. Then ask the assistant to mark the subscription
cancelled. Ask the assistant which payments still repeat to check that it left the subscription out.
"Wallet" still shows how often the original payment repeated.

Open "Wallet" and find the purchase. Use "Older purchases" if you need to go further back. Open the
three dots beside the purchase and choose "Forget item". Press "Keep" to cancel or "Forget for good"
to erase the item and its private checkout page. The shop, date, amounts and spending totals stay.
Forgetting the payment tool call in the conversation removes a separate record.
