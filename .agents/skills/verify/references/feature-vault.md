# vault

The vault holds the passwords of the accounts nixie signs in to, and the payment cards it may use,
each one sealed. On the vault page, the user lists, adds, changes, reveals, locks and forgets the
entries and the cards, and manages the groups. A reveal asks for a fresh tap each time. A forget of
an unlocked entry asks for a tap that the last tap covers for 10 minutes, and a forget of a locked
entry asks for a fresh tap. The page never shows a card's number.

## Sub-features

- entries: `/vault` shows the region "Entries", which says so when the vault holds none.
- add-entry: the region "Add an entry" has "Label", "Site, such as https://forum.example.org",
  "Username", "Password", the combobox "Group" and "Add entry".
- add-card: with a `wallet` section in the config, the region "Add a card" has "Card label", "Card
  number", "Expiry, such as 12/30", "Security code", "Card group" and "Add card", and asks the user
  to set a spending limit at the bank. It asks for no budget. A card lists with its kind and label,
  never its number.
- groups: the region "Groups" lists the groups, with the default one marked, and adds one from "Name
  of the new group".
- passkey: a forget needs a passkey tap, and so does a move of an entry to a group that widens an
  allow rule, as [what takes a tap](../../../../docs/architecture/channels/auth.md#what-takes-a-tap)
  says. An add, a change of the groups and any other move need none. With no passkey set up, a
  forget shows an alert that asks for the first passkey, and nothing is forgotten.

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

Read the entries, fill the form as a user does, and press the button. The add asks for no passkey,
so the entries list "library card" afterwards.

```wringer
bun verify db query "select entry_id, account, state from vault_entries"
bun verify browser type --role textbox --name Label --value 'library card'
bun verify browser type --label 'Site, such as https://forum.example.org' --value 'https://library.example.org'
bun verify browser type --label Password --value 'fern-and-moss-12'
bun verify browser click --role button --name 'Add entry'
bun verify browser snapshot
bun verify db query "select entry_id, account, state from vault_entries"
```

The card form works the same way with `--label 'Card label'` and the other card fields, and the
button "Add card".

## Gotchas

- A reveal, a forget, a first lock and a move to a widened group each need a passkey tap, which
  `bun verify` can't give. Say in `--not-reached` of `done` which of them you couldn't drive. The
  repo's unit and browser tests cover them.
- `vault_entries` gains rows from `action sign-in-to-account` and `action pay-with-card` of the
  [vault-accounts map](feature-vault-accounts.md). Read the entries before you drive.
