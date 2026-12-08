# vault-accounts

The assistant uses the vault in its own browser: it signs in to an account the vault holds, signs up
for a new one, and pays with a card. nixie holds each call and shows a card, and once the user
approves, nixie fills the page's fields itself. The model never sees a password or a card number:
the page after a sign-in prints the password back, and the model's result shows dots in its place.

## Sub-features

- sign-in: `account.sign_in` waits as "Sign in to <label> at <origin>.". Its card shows the
  account's short ID, the label, the group, the username and the origin, and the button "Sign in",
  which needs no passkey. After it, nixie fills the email and password fields and submits.
- sign-up: `account.sign_up` waits with the label, the username, the group and the origin, and the
  button "Sign up". nixie makes a password, fills the fields, submits, and the vault page lists the
  new entry as ready and owned by the assistant.
- pay: `wallet.pay` waits with the card's short ID, label and group, the merchant, the declared
  amount, the total on the page, the cost in dollars and whether it repeats, and never the card's
  number. A purchase passes with no card only under a lift, an allow rule up to a set amount.
  Approving a purchase takes a passkey.

## How a user reaches it

- Ask in the conversation for the assistant to sign in, sign up or buy something. The model opens
  the page in its browser and calls the tool.
- Open "Proposals", expand the entry, and press "Sign in", "Sign up" or the purchase's approval.

## How to drive it

Start the run with `NIXIE_VERIFY_VAULT=1`, or `NIXIE_VERIFY_WALLET=1` for a payment. Each action
adds what the vault page adds only after a passkey tap, sends the user's message and queues the
model's turn, which opens a test build page on `pages.test`. Queue the reply for the turn after the
answer, then find the card:

```wringer
bun verify action sign-in-to-account --text 'The assistant is waiting to sign in.'
bun verify action script-reply --text 'Thanks, you are signed in.'
bun verify proposals --tool account.sign_in --waiting pending --wait-ms 30000
bun verify browser goto /proposals
```

Expand the entry by its ref, and press "Sign in". Then read what the model got, the action, and that
the password reached no record:

```wringer
bun verify model input --contains 'signed_in' --wait-ms 25000
bun verify db query "select tool, status from actions where tool = 'account.sign_in'"
bun verify db query "select count(*) as leaked from records where cast(payload as text) like '%fern-and-moss-12%'"
```

`action sign-up-for-account` and `action pay-with-card` work the same way, with the tools
`account.sign_up` and `wallet.pay`. After a sign-up, read
`select state, is_assistant_owned from vault_entries` and the vault page. For a payment, read that
nothing was paid:
`select count(*) from records where kind in ('purchase.submitting', 'purchase.recorded')`.

## Gotchas

- Each action's turn names `t1`, the first tab the assistant opens after `up`. Drive one of the
  three per run, before any other check that opens a page in the assistant's browser, and start a
  new run with `up --restart` for the next.
- The test build's entry `library card` has the password `fern-and-moss-12`, so a search for it
  shows a leak.
- The approval of a purchase takes a passkey, which `bun verify` can't give: check the card, say so
  in `--not-reached` of `done`, and leave the purchase to the repo's browser and end-to-end tests.
