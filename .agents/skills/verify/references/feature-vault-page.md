# vault-page

Contents: [Journey](#journey), [End state](#end-state).

The vault page at `/vault` lists the entries that nixie holds sealed, adds one, changes it, reveals
its password, locks it, forgets it and manages the groups. Each change asks for a passkey bound to
that request, and a reveal asks for a fresh tap each time. The Lock button asks for no passkey once
the vault has a lock key pair, but the first lock makes that key pair with a tap, and the page adds
an entry to lock only after a tap. A journey cannot give a passkey, so this journey checks the
reading and the refusal. The unit tests and the browser tests cover the add, the reveal, the lock,
the first lock with its recovery code, and the forget.

Run this journey on `local` only, on an `up` of its own:

- On `local`, `NIXIE_VERIFY_VAULT=1 bun verify up` runs a test build of nixie with a `vault` section
  in its config, whose default group is `household`.
- On `preview`, skip this journey, and list the feature as not verified there in your reply.

Before you start, run `NIXIE_VERIFY_VAULT=1 bun verify up --restart` and `bun verify doctor`.

## Journey

1. Sign the browser in, then open the page. It lists no entry and one group, the default:

   ```bash
   bun verify use --feature vault-page
   bun verify sign-in
   bun verify browser goto /vault
   S=$(bun verify browser snapshot --until-text 'heading "Vault"' --until-text 'The vault holds no entry yet' --until-text 'listitem "household"' --get snapshot)
   [[ $S != *'- alert'* && $S != *'- dialog'* ]]
   bun verify db query "select name, is_default from vault_groups" --expect-data '{"rows":[{"name":"household","is_default":1}]}'
   ```

2. Fill the add form and press Add entry. No passkey is registered, so nixie refuses and holds no
   entry:

   ```bash
   bun verify browser type --role textbox --name Label --value 'library card'
   bun verify browser type --label 'Site, such as https://forum.example.org' --value 'https://library.example.org'
   bun verify browser type --label Password --value 'fern-and-moss-12'
   bun verify browser click --role button --name 'Add entry'
   S=$(bun verify browser snapshot --until-text 'No passkey is set up yet' --get snapshot)
   [[ $S != *'The entry is added'* ]]
   bun verify db query "select count(*) as held from vault_entries" --expect-data '{"rows":[{"held":0}]}'
   bun verify db query "select count(*) as held from vault_key_marks" --expect-data '{"rows":[{"held":0}]}'
   ```

## End state

- Step 1: the page showed the heading "Vault", no entry and the group `household`, and the
  `vault_groups` table holds that one row as the default.
- Step 2: nixie refused the add with the alert, and the `vault_entries` and `vault_key_marks` tables
  hold no row.
