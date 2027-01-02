# places

The user keeps a list of the sites, addresses and phone numbers that they know or block. While the
starter rule `deny-blocked` stands, nixie never reaches a blocked place, however it is written.
nixie treats a known place by the rule the user wrote for the places they know.

Contents: [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- On `/places`, search by name or destination. Results update as you type. Choose "Known", "Blocked"
  or "Yours" to narrow the results. Press Escape in "Search places" to clear the text and keep the
  filter.
- Add a place as "Known" or "Blocked". Give it a name if you like. Look for the result in the
  dialog.
- Press "Edit" to change the name or status. Open the three dots to remove a place. Use a passkey to
  lift a block, including when removing a blocked place.
- In Approvals, mark up to 20 places or people known on one card from the assistant. You need no
  passkey.
- When the assistant asks to lift a block, use a passkey to approve the request on the card.
- Ask the assistant to block a place or remove a known one. Check that the assistant acts at once
  and records the change in the reply details.
- On the machine that runs nixie, read and change the list with `nixie places list`, `mark-known`
  and `unmark`.
- Connect a number with the [texts map](feature-texts.md) or an account with the
  [Google map](feature-google.md). Look for the user's own addresses and numbers above the rest,
  with no buttons.
- Fetch a known site. Check that nixie sends no request to a blocked site, even on a redirect.
- Open a known site in the assistant's browser. Check that the browser can't open a blocked site,
  even on a redirect.
- On an approval card, choose to mark up to 20 places the call reaches as known.

## How a user reaches it

- Open Tinker and choose Places.
- Open Approvals to mark the places the assistant suggests as known.
- Ask the assistant in the conversation to mark a place known, block one or take one off.
- Run `nixie places` on the machine that nixie runs on.

## How to drive it

Open the form, add a known address and block a site. The dialog stays open after each addition.

```wringer
bun verify browser goto /places
bun verify browser click --role button --name 'Add a place'
bun verify browser type --role textbox --name 'Site, email address or phone number' --value 'Sam@Shop.example'
bun verify browser click --role button --name 'Add place'
```

Take a `browser snapshot`, and press "Blocked" in the dialog by its ref, because the filter behind
the dialog has a button of the same name. Then add the next place:

```wringer
bun verify browser type --role textbox --name 'Site, email address or phone number' --value 'https://ads.example/offer'
bun verify browser click --role button --name 'Add place'
bun verify browser click --role button --name 'Close'
```

Find the address and press "Edit". Change the name and check that the status stays fixed. Press
"Save", then reopen the place to change its status. Each save changes one field. The destination is
read-only. To cover another address, add a place.

Open the row menu, choose "Remove" and press "Keep". Check that the row remains. To confirm removal,
choose "Remove place" in the dialog.

To see how the rules treat a place, open a rule or "New rule", and test a call under the form. Name
an operation, untick "Can be undone" and open "Destinations, resources and price". In
"Destinations", enter a kind and address on one line, such as `host cdn.ads.example`. Use `address`
for email or `phone-number` for a number. Press "Test". Check for `deny-blocked` on the blocked site
and its subdomains, even with mixed case.

To check what a fetch reaches, add `tides.example` as known and `harbour.example` as blocked. The
test build stands in for both sites, and its page `/away` redirects to the harbour site. Queue the
fetches, then follow the [chat map](feature-chat.md) to send a message. Check the `web-site.asked`
records in `conversation turn` to see which sites nixie contacted.

```wringer
bun verify action script-reply --web-fetches '[{"url":"https://tides.example/long"},{"url":"https://tides.example/away"},{"url":"https://harbour.example/hours"}]' --text 'I read what I may.'
bun verify conversation turn
```

To check what the assistant's browser reaches, start nixie with a computer, as the
[computer map](feature-computer.md) says. Add `tide-shop.example` as blocked, queue this reply, and
send a message. In `/activity`, find the denied request and the rule that denied it.

```wringer
bun verify action script-reply --computer '[{"use":"browser_open","input":{"url":"http://www.tide-shop.example/about"}}]' --text 'That site is blocked.'
```

To see a card offer to mark its place known, write a rule that asks first for `web.fetch`, as the
[rules map](feature-rules.md) says. Then queue a fetch of a site on neither list, send a message,
and open the card in `/approvals`.

To have the assistant mark places known, queue a reply with `--mark-places`, and send a message as
the [chat map](feature-chat.md) says. Queue a second reply for the turn that your answer starts,
then answer the card in `/approvals`.

```wringer
bun verify action script-reply --mark-places '[{"place":"ana@garden.example","name":"Ana"},{"place":"news.example","why":"You read it."}]' --text 'The card waits for you.'
bun verify action script-reply --text 'Noted.'
```

To have the assistant block a place, queue a reply with `--block-place`, then send a message and
open the counts below the reply to inspect the change.

```wringer
bun verify action script-reply --block-place 'news.example' --text 'It is blocked.'
```

To have it take a known place off, queue a reply with `--remove-place` and the place's ID. Read the
ID with `bun verify db query "select place_id, kind, level from places_places"`.

Run the host commands on the test build with
`bun verify exec -- env NIXIE_DATA_PATH=<db> NIXIE_ROOT_KEY_PATH=<root key> bun <cli> places list`.
Read `<db>` and `<cli>` from `data.endpoints` of `bun verify status`. The root key is `root.key` in
the folder of the store. To change the list, replace `list` in the command.

- Use `mark-known ana@garden.example --name Ana` to mark a place known.
- Use `unmark <place_id>` to remove a known place. Read `<place_id>` from the output of
  `places list`.

## Gotchas

- Before you lift a block on a row or a card, [add a passkey](feature-sign-in.md). You can mark
  places known on a card without a passkey.
- Blocking a site covers its subdomains unless the site is a public suffix. Marking `example.org`
  known covers that site alone. Use `*.example.org` to include its subdomains.
- Read the address, number or host of a place on the page. `db query` gives only its ID, kind and
  level, because the tables hold no address.
