# locked-secrets

The user locks an entry of the vault, so that only a passkey or the recovery code opens it. nixie
can't open a locked entry by itself. A sign-in with one waits for a card, and approving the card
takes a passkey tap.

## Sub-features

- set-up: the user sets up locks with a passkey, and nixie shows a recovery code once.
- lock: the user locks and unlocks an entry. Unlocking takes a tap.
- open: the user reveals a locked entry, or approves a sign-in or a password change with one. Each
  takes a tap of its own.
- tap-again: when nixie paused after the approval, the sign-in waits for another tap under
  "Approvals".
- new-code: the user replaces the recovery code.
- another-passkey: the user adds a second passkey. Can't be driven: a tab's virtual authenticator
  refuses to make a second one for nixie.

## How a user reaches it

- "Lock" on an entry of the "Vault" page, and the "Locked secrets" section below the entries.
- The card of a sign-in with a locked entry, under "Approvals".

## How to drive it

Add a passkey from the lock screen, then add the account of
[sign-in-to-account](feature-sign-in-to-account.md) and lock it:

```wringer
bun verify browser click --role button --name 'Lock now'
bun verify browser click --role button --name 'Add a passkey'
bun verify browser click --role button --name 'Open with your passkey'
bun verify browser goto /vault
bun verify browser click --role button --name 'Set up locks'
bun verify browser snapshot --until-text 'Your recovery code'
bun verify browser click --role button --name Lock
```

Queue the sign-in's reply as that map says, and a second reply that reads the page. Send the message
and wait for the first reply. Then approve the card, which opens the passkey sheet:

```wringer
bun verify browser goto /approvals
bun verify browser click --role button --name 'Sign in on tide-shop.example'
bun verify browser click --role button --name 'Sign in'
bun verify model received --text 'Welcome, marlow'
bun verify model received --text low-tide-at-dawn
```

To check that a pause asks for another tap, press "Pause nixie" before you approve the card. Then
run `action advance-clock --minutes 3`, press "Resume nixie", and press "Tap and resume" on the card
under "Approvals".

To replace the recovery code, press "Make a new recovery code" on the "Vault" page. nixie holds the
new one once the log has a second `vault.recovery-copy-set`:

```wringer
bun verify db query "select seq, kind from events_log where kind like 'vault.%' order by seq"
```

## Gotchas

- When the page shows the button "Use your passkey", press it to go on.
- Run `up --restart` to set up locks again, because nixie sets them up once.
- A page that repeats a locked password shows it to the model, because nixie can't open the value to
  cut it out.
