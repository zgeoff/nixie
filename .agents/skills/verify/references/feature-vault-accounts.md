# vault-accounts

The assistant uses the vault in its own browser: it signs in to an account the vault holds, signs up
for a new one, and pays with a card. A sign-in on an unlocked entry runs at once under the starter
rule `allow-sign-in`, and nixie fills the page's fields itself. A sign-up runs at once under
`allow-sign-ups` on a site the places directory marks as known or the user's own, and waits on a
card on any other site. A locked entry waits on a card until the user taps. A password rotation for
an account that nixie did not create also waits on a card. A purchase that an allow rule covers runs
with no card. The model never sees a password or a card number. The page after a sign-in prints the
password back, and the model's result shows the vault marker in its place, such as
`[vault password removed: A3]`.

## Sub-features

- sign-in: on an unlocked entry `account.sign_in` runs with no card: nixie fills the email and
  password fields and submits. On a locked entry it waits on a card that shows the account's short
  ID, label, group, username and origin, and the button "Sign in", which asks a fresh tap.
- sign-up: on a known site `account.sign_up` runs with no card. Mark the test site as known in the
  places directory first, or the sign-up waits on a card. nixie makes a password, fills the fields,
  submits, and the vault page lists the new entry as ready and owned by the assistant.
- pay: the starter rule `allow-spending` allows `wallet.pay`, so nixie fills the card in the
  checkout's payment frame, clicks Pay, and records the purchase with no card and no passkey. The
  bank's limit on the card caps what nixie spends. The wallet page, `/wallet`, lists the purchase
  with the rule that allowed it, and counts it in the month's totals by card and by merchant.
- held-pay: a purchase that no allow rule covers waits on a card with the card's short ID, label and
  group, the merchant, the amounts and whether it repeats, and never the card's number. Can't be
  driven: the test build's starter rule allows every purchase, so none waits.

## How a user reaches it

- Ask in the conversation for the assistant to sign in, sign up or buy something. The model opens
  the page in its browser and calls the tool.
- Open "Wallet" to read the purchases.

## How to drive it

Start the run with `NIXIE_VERIFY_VAULT=1`, or `NIXIE_VERIFY_WALLET=1` for a payment. Each action
adds what the vault page adds, sends the user's message and queues the model's turn, which opens a
test build page. Queue the closing reply, then read that no card waited:

```wringer
bun verify action sign-in-to-account --text 'The assistant is waiting to sign in.'
bun verify action script-reply --text 'Thanks, you are signed in.'
bun verify proposals --tool account.sign_in
```

Expect an empty list. Then read what the model got, which shows the sign-in with the vault marker in
place of the password, the action, and that the password reached no record:

```wringer
bun verify model input
bun verify db query "select tool, status from actions where tool = 'account.sign_in'"
bun verify db query "select count(*) as leaked from records where cast(payload as text) like '%fern-and-moss-12%'"
```

`action sign-up-for-account` works the same way, with the tool `account.sign_up`. After it, read
`select state, is_assistant_owned from vault_entries` and the vault page.

`action pay-with-card` pays with no card to answer, and returns before the purchase ends. Wait for
the closing reply on the conversation page, then read the `wallet.pay` action, the newest
`purchase.recorded` record and the rule it names, and the wallet page. Set the page's "Month" to
`1970-01` to read the month's totals:

```wringer
bun verify action pay-with-card --text 'The font licence is paid.'
bun verify browser goto /
bun verify browser snapshot --wait-ms 30000 --until-text 'The font licence is paid.'
bun verify db query "select tool, status from actions where tool = 'wallet.pay'"
bun verify db query "select payload ->> '$.allowedBy.rule' as rule from records where kind = 'purchase.recorded' order by sequence desc limit 1"
bun verify browser goto /wallet
bun verify browser type --role textbox --name Month --value 1970-01
```

A record or a page never shows the card's number or its code.

## Gotchas

- Each action's turn names `t1`, the first tab the assistant opens after `up`. Drive one of the
  three per run, before any other check that opens a page in the assistant's browser, and start a
  new run with `up --restart` for the next.
- The test build's entry `library card` has the password `fern-and-moss-12`, so a search for it
  shows a leak.
- The test build's card `club card` has the number `4929111122223333` and the code `58173`, so a
  search for either shows a leak.
