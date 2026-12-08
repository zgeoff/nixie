# vault

The vault holds the passwords of the accounts nixie signs in to, and the payment cards it may use,
each one sealed. The vault page lists the entries and the cards, adds them, changes them, reveals
them, locks them, forgets them and manages the groups. Each change asks for a passkey bound to that
request, and a reveal asks for a fresh tap each time. The page never shows a card's number.

## Sub-features

- entries: `/vault` shows the region "Entries", with "The vault holds no entry yet." when it holds
  none.
- add-entry: the region "Add an entry" has "Label", "Site, such as https://forum.example.org",
  "Username", "Password", the combobox "Group" and "Add entry".
- add-card: with a `wallet` section in the config, the region "Add a card" has "Card label",
  "Billing currency, such as AUD", "Card number", "Expiry, such as 12/30", "Security code", "Payment
  frames the card may fill, one https origin on each line", "Card group", "Monthly budget in US
  dollars, 65.00 when left empty" and "Add card". A card lists with its kind and budget.
- groups: the region "Groups" lists the groups, with the default one marked, and adds one from "Name
  of the new group".
- passkey: each change needs a passkey tap. With no passkey set up, a press shows the alert "No
  passkey is set up yet, so add the first one with a code from nixie passkey-code.", and nothing is
  stored.

## How a user reaches it

- Open "Vault" in the main navigation.
- Add the first passkey on the "Passkeys" page with a code from `nixie passkey-code` on the host.

## How to drive it

Start the run with `NIXIE_VERIFY_VAULT=1`, which adds a `vault` section whose default group is
`household`, or with `NIXIE_VERIFY_WALLET=1`, which adds the `wallet` section too. Read the page and
the groups:

```wringer
bun verify browser goto /vault
bun verify db query "select name, is_default from vault_groups"
```

Fill the form as a user does, and press the button. A browser that `bun verify` drives can't give a
passkey, so check the refusal and that nothing was stored:

```wringer
bun verify browser type --role textbox --name Label --value 'library card'
bun verify browser type --label 'Site, such as https://forum.example.org' --value 'https://library.example.org'
bun verify browser type --label Password --value 'fern-and-moss-12'
bun verify browser click --role button --name 'Add entry'
bun verify browser snapshot --until-text 'No passkey is set up yet'
bun verify db query "select count(*) as held from vault_entries"
```

The card form works the same way with `--label 'Card label'` and the other card fields, the button
"Add card", and the table `wallet_budgets`.

## Gotchas

- An add, a change, a reveal and a first lock each need a passkey tap, which `bun verify` can't
  give. Say in `--not-reached` of `done` which of them you couldn't drive. The repo's unit and
  browser tests cover them.
- `vault_entries` gains rows from `action sign-in-to-account` and `action pay-with-card` of the
  `vault-accounts` map. Read the count before you drive.
