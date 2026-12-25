# places

The user keeps a list of the sites, addresses and phone numbers that they know or block. nixie never
reaches a blocked place, however it is written, and treats a known one by the rule the user wrote
for the places they know.

## Sub-features

- list: `/places` shows the known places, then the blocked ones, each with its kind, its name and
  who added it.
- form: the user adds a place as Known or Blocked, with a name when they want one. The page says
  when the list held it already.
- change: on its row, the user blocks a known place, marks a blocked one known, names it or removes
  it. Marking a blocked place known, or removing it, takes a passkey.
- proposal: the assistant proposes places on one card in Approvals. The user can untick a place
  before they approve. Each approval takes a passkey.
- contact: the assistant proposes to know one contact, by a name, on a card of its own.
- narrowing: the assistant blocks a listed place, or takes a known one off, at once. A line under
  that turn of the conversation says so.
- host: `nixie places list`, `mark-known` and `unmark` read and change the list on the machine that
  nixie runs on.
- own: the user's own addresses and numbers stand above the rest, with no buttons. Connect a number
  as the [texts map](feature-texts.md) says, or an account as the [Google map](feature-google.md)
  says.
- reach: a known site opens to a fetch. nixie sends a blocked one no request, even when another page
  redirects there.
- browser-reach: a known site opens to the assistant's browser too. A blocked one doesn't, even when
  another site redirects there.
- card-choice: a card about one place offers to mark it known.
- closed: while the assistant uses its computer, and for up to 15 seconds after, the page says so
  and its buttons are off.

## How a user reaches it

- Open "Places" in the main navigation.
- Open "Approvals" for a proposal of the assistant.
- Ask the assistant in the conversation to block a place or take one off.
- Run `nixie places` on the machine that nixie runs on.

## How to drive it

Add a known place and block another:

```wringer
bun verify browser goto /places
bun verify browser type --role textbox --name 'Site, email address or phone number' --value 'Sam@Shop.example'
bun verify browser click --role button --name 'Add place'
bun verify browser check --role radio --name 'Blocked'
bun verify browser type --role textbox --name 'Site, email address or phone number' --value 'https://www.ads.example/offer'
bun verify browser click --role button --name 'Add place'
```

To see how the rules treat a place, open a rule or "New rule", and test a call under the form. Name
any operation, untick "Can be undone", and give the place as the call's destination with the kind
`address`, `host` or `phone-number`. For a blocked place, expect the rule `deny-blocked` in the
answer, whichever of its forms you give, such as `CDN.Ads.example` once `ads.example` is blocked.

To check what a fetch reaches, add `tides.example` as known and `harbour.example` as blocked. The
test build stands in for both sites, and its page `/away` redirects to the harbour site. Queue the
fetches, and send a message as the [chat map](feature-chat.md) says. Read which sites nixie asked in
the `web-site.asked` records of `conversation turn`:

```wringer
bun verify action script-reply --web-fetches '[{"url":"https://tides.example/long"},{"url":"https://tides.example/away"},{"url":"https://harbour.example/hours"}]' --text 'I read what I may.'
bun verify conversation turn
```

To check what the assistant's browser reaches, start nixie with a computer, as the
[computer map](feature-computer.md) says. Add `tide-shop.example` as blocked, queue this reply, and
send a message. Then open `/activity`, which shows the open denied and names the rule:

```wringer
bun verify action script-reply --computer '[{"use":"browser_open","input":{"url":"http://www.tide-shop.example/about"}}]' --text 'That site is blocked.'
```

To see the page closed, queue a command that keeps the computer busy. Send a message, and open the
page while the command runs. Its buttons work again within 15 seconds of the command's end:

```wringer
bun verify action script-reply --computer '[{"use":"run","input":{"command":"sleep 20"}}]' --text 'I am done.'
```

To see a card offer to mark its place known, write a rule that asks first for `web.fetch`, as the
[rules map](feature-rules.md) says. Then queue a fetch of a site on neither list, send a message,
and open the card in `/approvals`.

Queue a proposal, and send a message as the [chat map](feature-chat.md) says. Queue a second reply
for the turn that your answer starts, then answer the card in `/approvals`:

```wringer
bun verify action script-reply --place-proposal '[{"place":"news.example","level":"known","why":"You read it."},{"place":"ads.example","level":"blocked","why":"It follows you around."}]' --text 'The card waits for you.'
bun verify action script-reply --text 'Noted.'
```

Propose a contact the same way, with `--contact-proposal` in place of `--place-proposal`. To have
the assistant block a listed place, queue a reply with `--block-place`, then send a message and read
the line below the reply:

```wringer
bun verify action script-reply --contact-proposal '{"place":"ana@garden.example","name":"Ana"}' --text 'The card waits for you.'
bun verify action script-reply --block-place 'news.example' --text 'It is blocked.'
```

To have it take a known place off, queue a reply with `--remove-place` and the place's ID. Read the
ID with `bun verify db query "select place_id, kind, level from places_places"`.

Run the host commands on the test build with
`bun verify exec -- env NIXIE_DATA_PATH=<db> NIXIE_ROOT_KEY_PATH=<root key> bun <cli> places list`.
Read `<db>` and `<cli>` from `data.endpoints` of `bun verify status`. The root key is `root.key` in
the folder of the store. Run the other two the same way, with these words in place of `list`:

- `mark-known ana@garden.example --name Ana` marks a place known.
- `unmark <place_id>` takes a known place off. Read `<place_id>` from the output of `places list`.

## Gotchas

- Add a passkey, as the [sign-in map](feature-sign-in.md) says, before you lift a block or approve a
  proposal.
- A block of a site covers its subdomains, and a known site covers itself alone.
- Read the address, number or host of a place on the page. `db query` gives only its ID, kind and
  level, because the tables hold no address.
