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
- own: the user's own addresses and numbers stand above the rest, with no buttons. Can't be driven:
  no feature of nixie has an account or a number yet.
- reach: a known site opens to both a fetch and the assistant's browser, and a blocked one to
  neither. Can't be driven: nixie fetches no page and drives no browser yet.
- card-choice: a card about one place, such as the card for starting a coding session, offers to
  mark the place known. Drive it as the [coding map](feature-coding.md) says.
- closed: while the assistant acts in a browser, the page says so and takes no change. Can't be
  driven: nixie drives no browser yet.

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
