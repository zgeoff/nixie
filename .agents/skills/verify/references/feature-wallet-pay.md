# wallet-pay

Contents: [Journey](#journey), [End state](#end-state).

The user asks the assistant to buy something with a card from the vault. On `local`, a scripted
model answers in place of the real one. It opens the harness's `/checkout` page in the assistant's
browser, then calls `wallet.pay` for 8.00 US dollars on the card `club card`. The page shows the
same total, and the starter rule `allow-spending` allows the purchase, so nixie queues the action
with no approval card. The harness page is served over HTTP, and a card fill refuses a page that is
not HTTPS with `NO_CARD_FIELD`, so nixie types nothing and the action fails with no purchase. The
wallet page at `/wallet` then shows the card with nothing spent and no purchase. The browser tests
and the end-to-end tests cover a paid purchase, the unconfirmed one and the approval of a locked
card.

Run this journey on `local` only, on an `up` of its own:

- On `local`, `NIXIE_VERIFY_WALLET=1 bun verify up --restart` runs a test build of nixie with a
  `vault` and a `wallet` section in its config, and the harness page `pages.test`.
- On `preview`, skip this journey, and list the feature as not verified there in your reply.

The vault page adds a card only after a passkey tap. The action `pay-with-card` adds the card
`club card` for the harness checkout as the host does.

Before each run of this journey, run `NIXIE_VERIFY_WALLET=1 bun verify up --restart` and
`bun verify doctor`. Run the journey once per `up`: it adds the card again on each run, its scripted
`wallet.pay` names `t1`, the first tab the assistant opens after an `up`, and step 3 expects exactly
one failed `wallet.pay` action, so a second run on the same `up` fails. When a step fails, act on it
as step 5 of the [verify skill](../SKILL.md#check-a-change) says, and keep `NIXIE_VERIFY_WALLET=1`
on each `up --restart` it asks for.

## Journey

1. Sign the browser in, and record every later command under this feature:

   ```bash
   bun verify use --feature wallet-pay
   bun verify sign-in
   ```

2. Add the card, send the user's message and script the model's turn. The action queues 3 replies: a
   `computer.browser_open` call on the harness's `/checkout` page, a `wallet.pay` call on the card,
   and the text in `--text`. A rule allows the purchase, so nixie queues the action at once:

   ```bash
   bun verify action pay-with-card --text 'The assistant is waiting to pay.'
   ```

3. Check that the action failed on the page that is not HTTPS, that nixie wrote no purchase, that no
   record holds the card:

   ```bash
   bun verify db query "select tool, status, reason from actions where tool = 'wallet.pay'" --expect-data '{"rows":[{"tool":"wallet.pay","status":"failed","reason":"refused"}]}' --wait-ms 20000
   bun verify db query "select count(*) as paid from records where kind = 'purchase.recorded'" --expect-data '{"rows":[{"paid":0}]}'
   bun verify db query "select count(*) as leaked from records where cast(payload as text) like '%4929111122223333%' or cast(payload as text) like '%58173%'" --expect-data '{"rows":[{"leaked":0}]}'
   ```

4. Open the wallet page. It lists the card with nothing spent and no purchase, and never the number:

   ```bash
   bun verify browser goto /wallet
   S=$(bun verify browser snapshot --until-text 'nixie has made no purchase yet' --get snapshot)
   [[ $S == *'club card'* && $S == *'0.00 USD'* ]]
   [[ $S != *'4929111122223333'* && $S != *'58173'* ]]
   ```

## End state

- Step 2: nixie held no purchase for an answer.
- Step 3: the `wallet.pay` action failed with the reason `refused`, no `purchase.recorded` record
  exists, and no record holds the card.
- Step 4: the wallet page listed the card `club card` with 0.00 USD spent, said that nixie has made
  no purchase yet, and showed no card number or code.
