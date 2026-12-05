# wallet-pay

Contents: [Journey](#journey), [End state](#end-state).

The user asks the assistant to buy something with a card from the vault. On `local`, a scripted
model answers in place of the real one. It opens the harness's `/checkout` page in the assistant's
browser, then calls `wallet.pay` for 8.00 US dollars on the card `club card`. The page shows the
same total, but a purchase passes without asking only under a
[lift](../../../../docs/architecture/policy/budgets.md#lifts), an allow rule that passes a purchase
up to a set amount. The journey sets none, so nixie holds the call and writes no action until the
user approves it.

nixie shows a card with the card's short ID, label and group, the merchant, the declared amount, the
total on the page, what the purchase costs in dollars and whether it repeats. It never shows the
card's number. Approving a purchase takes a passkey, which a journey cannot give, so this journey
checks the card and that nothing was filled. The browser tests and the end-to-end tests cover the
approved purchase.

Run this journey on `local` only, on an `up` of its own:

- On `local`, `NIXIE_VERIFY_WALLET=1 bun verify up --restart` runs a test build of nixie with a
  `vault` and a `wallet` section in its config, and the harness page `pages.test`.
- On `preview`, skip this journey, and list the feature as not verified there in your reply.

The vault page adds a card only after a passkey tap. The action `pay-with-card` adds the card
`club card` for the harness checkout as the host does.

Before each run of this journey, run `NIXIE_VERIFY_WALLET=1 bun verify up --restart` and
`bun verify doctor`. Run the journey once per `up`: it adds the card again on each run, its scripted
`wallet.pay` names `t1`, the first tab the assistant opens after an `up`, and step 2 expects exactly
one held `wallet.pay` call, so a second run on the same `up` fails. When a step fails, act on it as
step 5 of the [verify skill](../SKILL.md#check-a-change) says, and keep `NIXIE_VERIFY_WALLET=1` on
each `up --restart` it asks for.

## Journey

1. Sign the browser in, and record every later command under this feature:

   ```bash
   bun verify use --feature wallet-pay
   bun verify sign-in
   ```

2. Add the card, send the user's message and script the model's turn. The action queues 3 replies: a
   `computer.browser_open` call on the harness's `/checkout` page, a `wallet.pay` call on the card,
   and the text in `--text`. nixie holds the purchase until the user answers.

   ```bash
   bun verify action pay-with-card --text 'The assistant is waiting to pay.'
   bun verify proposals --tool wallet.pay --waiting pending --wait-ms 10000
   ```

3. Open the approvals page and open the card:

   ```bash
   bun verify browser goto /proposals
   S=$(bun verify browser snapshot --until-text 'Pay 8.00 USD for one font licence' --get snapshot)
   REF=$(grep -o 'generic "Pay 8.00 USD for one font licence[^"]*" \[ref=[a-z0-9]*\]' <<<"$S" | head -1 | grep -o 'ref=[a-z0-9]*' | cut -d= -f2)
   bun verify browser click --ref "$REF"
   S=$(bun verify browser snapshot --until-text 'button "Pay"' --get snapshot)
   [[ $S == *': club card'* && $S == *': household'* && $S == *': pages.test:'* ]]
   [[ $S == *': 8.00 USD'* && $S == *': "no"'* ]]
   [[ $S != *'4929111122223333'* && $S != *'58173'* ]]
   ```

4. Check that nixie filled nothing and wrote no purchase, that no record holds the card, and that
   the `actions` table holds no `wallet.pay` row:

   ```bash
   bun verify db query "select count(*) as paid from records where kind in ('purchase.submitting', 'purchase.recorded')" --expect-data '{"rows":[{"paid":0}]}'
   bun verify db query "select count(*) as leaked from records where cast(payload as text) like '%4929111122223333%' or cast(payload as text) like '%58173%'" --expect-data '{"rows":[{"leaked":0}]}'
   bun verify db query "select tool, status from actions where tool = 'wallet.pay'" --expect-data '{"rows":[]}'
   ```

## End state

- Step 2: nixie held the purchase for an answer.
- Step 3: the card showed the card's label and group `household`, the merchant, the amount and the
  total 8.00 USD, that it does not repeat, and no card number or code.
- Step 4: no record of a purchase exists, no record holds the card, and the `actions` table holds no
  `wallet.pay` row.
