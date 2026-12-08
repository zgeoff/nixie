# wallet-pay

Contents: [Journey](#journey), [End state](#end-state).

The user asks the assistant to buy something with a card from the vault. On `local`, a scripted
model answers in place of the real one. It opens the harness checkout in the assistant's browser,
then calls `wallet.pay` for 8.00 US dollars on the card `club card`. The harness serves the checkout
over HTTPS on `shop.test`, with the same total, and puts the card fields in a frame from `pay.test`,
as a payment provider does, with a hidden decoy field beside them. The starter rule `allow-spending`
allows the purchase, so nixie fills the card and clicks Pay with no approval card and no passkey
tap, and records the purchase. The wallet page at `/wallet` then lists the purchase and counts it in
the month's totals. The browser tests and the end-to-end tests cover the refusals, the unconfirmed
purchase and the approval of a locked card.

Run this journey on `local` only, on an `up` of its own:

- On `local`, `NIXIE_VERIFY_WALLET=1 bun verify up --restart` runs a test build of nixie with a
  `vault` and a `wallet` section in its config, and the harness checkout.
- On `preview`, skip this journey, and list the feature as not verified there in your reply.

The vault page adds a card only after a passkey tap. The action `pay-with-card` adds the card
`club card` for the harness checkout as the host does.

The test build's clock starts in January 1970, so nixie dates the purchase then. Step 4 sets the
wallet page's month to `1970-01` to read its totals.

Before each run of this journey, run `NIXIE_VERIFY_WALLET=1 bun verify up --restart` and
`bun verify doctor`. Run the journey once per `up`: it adds the card again on each run, its scripted
`wallet.pay` names `t1`, the first tab the assistant opens after an `up`, and step 3 expects exactly
one `wallet.pay` action, so a second run on the same `up` fails. When a step fails, act on it as
step 5 of the [verify skill](../SKILL.md#check-a-change) says, and keep `NIXIE_VERIFY_WALLET=1` on
each `up --restart` it asks for.

## Journey

1. Sign the browser in, and record every later command under this feature:

   ```bash
   bun verify use --feature wallet-pay
   bun verify sign-in
   ```

2. Add the card, send the user's message and script the model's turn. The action queues 3 replies: a
   `computer.browser_open` call on the harness checkout, a `wallet.pay` call on the card, and the
   text in `--text`. The starter rule allows the purchase, so nixie queues the action at once:

   ```bash
   bun verify action pay-with-card --text 'The assistant is waiting to pay.'
   ```

3. Check that the action paid under the starter rule, that nixie recorded one purchase and asked
   nothing, and that no record holds the card:

   ```bash
   bun verify db query "select tool, status from actions where tool = 'wallet.pay'" --expect-data '{"rows":[{"tool":"wallet.pay","status":"done"}]}' --wait-ms 30000
   bun verify db query "select count(*) as paid from records where kind = 'purchase.recorded' and payload ->> '$.allowedBy.rule' = 'allow-spending'" --expect-data '{"rows":[{"paid":1}]}'
   bun verify db query "select count(*) as asked from records where kind like '%propos%' or kind like 'passkey%'" --expect-data '{"rows":[{"asked":0}]}'
   bun verify db query "select count(*) as leaked from records where cast(payload as text) like '%4929111122223333%' or cast(payload as text) like '%58173%'" --expect-data '{"rows":[{"leaked":0}]}'
   ```

4. Open the wallet page. Check that it lists the purchase with the rule that allowed it, that for
   January 1970 it counts 8.00 USD on the card and at the shop, and that it never shows the number:

   ```bash
   bun verify browser goto /wallet
   S=$(bun verify browser snapshot --until-text 'one font licence' --get snapshot)
   [[ $S == *'allowed by the rule allow-spending'* && $S == *'page total 8.00 USD'* ]]
   bun verify browser type --role textbox --name Month --value 1970-01
   S=$(bun verify browser snapshot --until-text '8.00 USD in 1 purchase' --get snapshot)
   [[ $S == *'club card'* && $S == *'8.00 USD'* && $S == *'shop.test'* ]]
   [[ $S != *'4929111122223333'* && $S != *'58173'* ]]
   ```

## End state

- Step 2: nixie held no purchase for an answer.
- Step 3: the `wallet.pay` action is done, one `purchase.recorded` record names the rule
  `allow-spending`, nixie wrote no proposal and asked for no passkey, and no record holds the card.
- Step 4: the wallet page listed the font licence with a page total of 8.00 USD and the rule
  `allow-spending`. For January 1970 it showed 8.00 USD on `club card` and 8.00 USD in 1 purchase at
  the `shop.test` merchant, and it showed no card number or code.
