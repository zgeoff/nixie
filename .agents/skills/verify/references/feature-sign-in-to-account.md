# sign-in-to-account

The vault keeps the user's accounts and cards. The assistant asks nixie to sign in with an account,
and nixie types the password into the page without showing it to the assistant. For a locked entry,
use the [locked-secrets map](feature-locked-secrets.md).

## Sub-features

- entries: search by label, site, username or group. Reveal and lock controls stay on the row. Open
  the three dots and choose "Edit" to change a password or group, or "Forget" to forget the entry.
  Press "Cancel" to discard an edit.
- groups: press "Add a group", enter a name and press "Add group". In the new group's menu, pick
  "Make default" or "Remove". You can remove only an empty group that isn’t the default. Forgotten
  entries still count. Check the name and press "Keep" or "Remove group" in the dialog.
- sign-in: the assistant signs in on a page of a site that the entry names. No card shows, because a
  starter rule allows it.
- change-password: the assistant changes a password, and nixie makes the new one. A card shows for
  an account that the user added.
- add-site: the assistant asks to use an entry on one more site, including where a sign-in form
  sends the password. The user's rules decide whether nixie asks for approval. The fixture form has
  one destination. Use the focused vault tests to check a form with buttons for different sites.

## How a user reaches it

- Open "Vault" in Tinker at `/vault`. The links jump to "Entries", "Groups" and "Locked secrets".
- Press "Add an item" for the account form. If the user can save cards, switch to "Card" and back to
  "Account". Check that both drafts survive switching and that closing clears them.
- Ask in the conversation to sign in somewhere, or to change a password.

## How to drive it

Follow the [computer map](feature-computer.md) to start the test build with the computer image. Add
the shop's "marlow" account with password `low-tide-at-dawn`. Use the shop's HTTPS address because
the vault accepts only HTTPS sites.

```wringer
bun verify browser goto /vault
bun verify browser click --role button --name 'Add an item'
bun verify browser type --role textbox --name Label --value 'Tide shop'
bun verify browser type --role textbox --name 'Site' --value 'https://tide-shop.example'
bun verify browser type --role textbox --name Username --value marlow
bun verify browser type --label Password --value low-tide-at-dawn
bun verify browser click --role button --name 'Add entry'
bun verify db query "select short_id from events_short_ids where subject_type = 'vault.entry'"
```

Wait for the entry to be added, read any warning and press "Close". Queue one reply that opens the
form, signs in and reads the page, with the entry's short ID in place of `<entry>`:
`bun verify action script-reply --computer '[{"use":"browser_open","input":{"url":"https://tide-shop.example/sign-in"}},{"use":"vault_sign_in","control":"Sign in","input":{"entryID":"<entry>"}},{"use":"browser_read"}]' --text 'I am signed in.'`

Send a message, as the [chat map](feature-chat.md) says. The page that the assistant reads then
greets the user by name, and no request to the model holds the password:

```wringer
bun verify model received --text 'Welcome, marlow'
bun verify model received --text low-tide-at-dawn
```

To check a change of the password, use the page `/password`, the tool `vault_change_password` and
the control "Change it". Queue a second reply for the turn that your answer to the card starts. The
card is under "Approvals".

To check that nixie cuts a password out of a page that repeats it, have the assistant open
`https://tide-shop.example/details?name=marlow` and read it.

On a fresh test build, save a fixture entry for `https://tide-shop.example` with username `reed` and
password `lantern-fern-47`. Open `https://tide-shop.example/partner-sign-in` and use `vault_sign_in`
with "Sign in". Check that nixie stops before typing the password and reports
`https://tide-signin.example` as the site to add.

Use `vault_add_site` from the same page and check the exact destination on the card. After approval,
repeat the sign-in and look for the receipt at `tide-signin.example`. Check that the password is
absent from the model's input.

When the entry names the page's site and its buttons submit to different sites, `vault_add_site`
lists the buttons if the assistant leaves out `submit`. The assistant can then name a button. The
card asks to add only the site that button submits to.

## Gotchas

- Revealing a password takes a passkey tap each time. Add a passkey first, as the
  [sign-in map](feature-sign-in.md) says.
- When several entries share a label, check the site and username. Use the button reference on the
  matching row. Open "Actions for Tide shop" for the sample account. Choose "Forget" and press
  "Keep" to cancel or "Forget for good" to confirm.
- The shop keeps its accounts until the test build stops, so a changed password stays changed.
