# locked-secrets

The user sets up locks, so that only a passkey or the recovery code opens a locked secret. The vault
owns the page and the locks.

## Sub-features

- set-up: the user sets up locks with a passkey, and nixie shows a recovery code once.
- new-code: the user replaces the recovery code.
- open: the user opens a locked secret with a passkey. Can't be driven: the vault has no operation
  that adds an entry or locks one yet.
- another-passkey: the user adds a second passkey. Can't be driven: a tab's virtual authenticator
  refuses to make a second one for nixie.

## How a user reaches it

- Open "Locked secrets" in the main navigation.

## How to drive it

Add a passkey first, as the [sign-in map](feature-sign-in.md) says. Then set up locks, and make a
new code. nixie holds the new one once the log has a second `vault.recovery-copy-set`:

```wringer
bun verify browser goto /locked-secrets
bun verify browser click --role button --name 'Set up locks'
bun verify browser snapshot --until-text 'Your recovery code'
bun verify browser click --role button --name 'Make a new recovery code'
bun verify db query "select seq, kind from events_log where kind like 'vault.%' order by seq"
```

## Gotchas

- When the page shows the button "Use your passkey", press it to go on.
- Run `up --restart` to set up locks again, because nixie sets them up once.
