# sign-up-for-account

The assistant opens an account of its own on a site. nixie makes the password, keeps it in the vault
and types it into the page without showing it to the assistant.

## Sub-features

- sign-up: the user approves a card that shows the entry's label, the username, the site and the
  page. The account is then in the vault, in the default group.
- pending: when the page stays after the submit, the entry is marked as pending until its first
  sign-in. Can't be driven: the shop loads a new page after every form, also when it refuses one.
- refused: when nothing was typed, the vault keeps no entry.

## How a user reaches it

- Ask in the conversation for an account on a site.
- See the new entry on the "Vault" page.

## How to drive it

Start the test build with the computer's image, as the [computer map](feature-computer.md) says.
Queue 2 replies, because your answer to the card starts a turn:

```wringer
bun verify action script-reply --computer '[{"use":"browser_open","input":{"url":"https://tide-shop.example/join"}},{"use":"vault_sign_up","control":"Join","input":{"label":"Fern at the tide shop","username":"fern"}}]' --text 'I asked for an account.'
bun verify action script-reply --computer '[{"use":"browser_read"}]' --text 'I have an account.'
```

Send a message, as the [chat map](feature-chat.md) says, and wait for the first reply. Then approve
the card:

```wringer
bun verify browser goto /approvals
bun verify browser click --role button --name 'Sign up on tide-shop.example'
bun verify browser click --role button --name 'Sign up'
bun verify model received --text 'Welcome, fern'
bun verify browser goto /vault
```

The "Vault" page lists "Fern at the tide shop" with no pending mark.

## Gotchas

- The shop keeps its accounts until the test build stops, so pick another username for a second
  sign-up. When the shop already has the username, nixie still keeps a ready entry in the vault,
  because the page moved on.
- Reveal the made password with a passkey to read it. No result, event or log line holds it.
