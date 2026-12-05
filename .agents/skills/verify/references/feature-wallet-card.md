# wallet-card

Contents: [Journey](#journey), [End state](#end-state).

With a `wallet` section in its config, nixie keeps payment cards in the vault. The vault page at
`/vault` adds a card with its currency, number, expiry, code, payment frame origins, group and
monthly budget, lists it with its kind and budget but never its number, changes the budget and
reveals the card with a fresh tap. Each change asks for a passkey bound to that request. A journey
cannot give a passkey, so this journey checks the card form and the refusal. The unit tests, the
server tests and the browser tests cover the add, the budget change and the reveal.

Run this journey on `local` only, on an `up` of its own:

- On `local`, run `NIXIE_VERIFY_WALLET=1 bun verify up --restart`, then `bun verify doctor`.
  `NIXIE_VERIFY_WALLET=1` gives the test build a `vault` and a `wallet` section in its config, and
  the vault's default group is `household`. Other features' builds have no `wallet` section.
- On `preview`, skip this journey, and list the feature as not verified there in your reply.

When a step fails, act on it as step 5 of the [verify skill](../SKILL.md#check-a-change) says, and
keep `NIXIE_VERIFY_WALLET=1` on each `up --restart` it asks for.

## Journey

1. Sign the browser in, then open the page. It shows the card form and lists no entry:

   ```bash
   bun verify use --feature wallet-card
   bun verify sign-in
   bun verify browser goto /vault
   S=$(bun verify browser snapshot --until-text 'form "Add a card"' --get snapshot)
   [[ $S != *'- alert'* && $S != *'- dialog'* ]]
   bun verify db query "select count(*) as held from vault_entries" --expect-data '{"rows":[{"held":0}]}'
   ```

2. Fill the card form and press Add card. No passkey is registered, so nixie refuses and holds no
   card and no budget:

   ```bash
   bun verify browser type --label 'Card label' --value 'travel card'
   bun verify browser type --label 'Billing currency, such as AUD' --value 'AUD'
   bun verify browser type --label 'Card number' --value '4929111122223333'
   bun verify browser type --label 'Expiry, such as 12/30' --value '12/31'
   bun verify browser type --label 'Security code' --value '58173'
   bun verify browser click --role button --name 'Add card'
   S=$(bun verify browser snapshot --until-text 'No passkey is set up yet' --get snapshot)
   [[ $S != *'The card is added'* ]]
   bun verify db query "select count(*) as held from vault_entries" --expect-data '{"rows":[{"held":0}]}'
   bun verify db query "select count(*) as held from wallet_budgets" --expect-data '{"rows":[{"held":0}]}'
   ```

## End state

- Step 1: the page showed the form "Add a card" and no alert, and the `vault_entries` table holds no
  row.
- Step 2: nixie refused the add with an alert that starts "No passkey is set up yet", and the
  `vault_entries` and `wallet_budgets` tables hold no row.
