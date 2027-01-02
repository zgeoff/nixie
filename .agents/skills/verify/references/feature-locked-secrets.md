# locked-secrets

The user locks an entry of the vault, so that only a passkey or the recovery code opens it. nixie
can't open a locked entry by itself. A sign-in with one waits for a card, and approving the card
takes a passkey tap.

## Sub-features

- set-up: the user sets up locks with a passkey, and nixie shows a recovery code once.
- lock: the user locks and unlocks an entry. Unlocking takes a tap.
- read: the assistant can tell whether locks are set up and count the locked entries. It sees a mark
  for the lock details.
- open: the user reveals a locked entry, or approves a sign-in or a password change with one. Each
  takes a tap of its own.
- tap-again: when the user approves a sign-in while nixie is paused, nixie doesn't sign in. Once the
  user resumes nixie, the card asks for another tap, under "Waiting for a tap" in "Approvals".
- new-code: the user replaces the recovery code.
- another-passkey: under "Locked secrets", follow "Manage passkeys" for ordinary registration. A
  sign-in passkey needs separate access to existing locks. When an active passkey opens the locks,
  look for "Add a passkey for Vault", then press "Add with a passkey" in the dialog. The new passkey
  can get access during registration if the browser supports it. Can't be driven: a tab's virtual
  authenticator refuses a second passkey for nixie.

## How a user reaches it

- "Lock" on an entry of the "Vault" page, and the "Locked secrets" section below the entries.
- The card of a sign-in with a locked entry, under "Approvals".

## How to drive it

Open "Manage passkeys" in Vault and press "Add a passkey" on `/passkeys`, as the
[devices map](feature-devices.md) says. If the build omits that page, use "Add a passkey" in Vault.
Add the test account from the [sign-in-to-account map](feature-sign-in-to-account.md). To check what
the assistant sees, queue `vault_read_lock` with `action script-reply --tool-calls`, send a message
and read `model input`. Repeat after setting up locks and locking the entry. Compare `isSetUp` and
the `locked` count with the Vault page. Look for a mark in `lock`.

```wringer
bun verify browser goto /vault
bun verify browser click --role button --name 'Set up locks'
bun verify browser snapshot --until-text 'Your recovery code'
bun verify browser click --role button --name Lock
```

Queue the sign-in's reply as the sign-in-to-account map says, and a second reply that reads the
page. Send the message and wait for the first reply. Then approve the card with your passkey. Check
that the model received the greeting, and that no request to it holds the password,
`low-tide-at-dawn`:

```wringer
bun verify browser goto /approvals
bun verify browser click --role button --name 'Sign in on tide-shop.example'
bun verify browser click --role button --name 'Sign in'
bun verify model received --text 'Welcome, marlow'
bun verify model received --text low-tide-at-dawn
```

To check that nixie asks for another tap after a pause, start with a sign-in whose card still waits.
Press "Pause nixie" first, because nixie signs in soon after you approve. Approve the card with
"Sign in" while nixie is paused, then press "Resume nixie". Find the card under "Waiting for a tap"
in "Approvals", and press "Tap and resume".

To replace the recovery code, press "Make a new recovery code" on the "Vault" page. Then look for a
second `vault.recovery-copy-set` in the log:

```wringer
bun verify db query "select seq, kind from events_log where kind like 'vault.%' order by seq"
```

## Gotchas

- When the page shows the button "Use your passkey", press it to go on.
- Run `up --restart` to set up locks again, because nixie sets them up once.
- A page that repeats a locked password shows it to the model, because nixie can't open the value to
  cut it out.
