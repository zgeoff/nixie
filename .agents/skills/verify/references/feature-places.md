# places

The user keeps a list of the sites, addresses and phone numbers that they know or block. nixie never
reaches a blocked place, however it is written, and treats a known one by the rule the user wrote
for the places they know.

## Sub-features

- list: `/places` shows the known places, then the blocked ones, each with its kind, its name and
  who added it.
- form: the user adds a place as Known or Blocked, with a name when they want one. The page says
  when the list held it already.
- change: on its row, the user blocks a known place, marks a blocked one known, names it, removes it
  or forgets it. Whatever lifts a block takes a passkey.
- proposal: the assistant proposes places on one card in Approvals. The user can untick a place
  before they approve.
- own: the user's own addresses and numbers stand above the rest, with no buttons. To see one,
  connect a phone number as the [texts map](feature-texts.md) says.
- card-choice: on a card about one place, the user can mark the place known, and nixie then does
  what the card asked for. To see such a card, send a text to an unknown number as the
  [texts map](feature-texts.md) says.
- closed: while the assistant acts in a browser, the page says so and takes no change. Can't be
  driven: nixie drives no browser yet.

## How a user reaches it

- Open "Places" in the main navigation.
- Open "Approvals" for a proposal of the assistant.

## How to drive it

Add a known place and block another:

```wringer
bun verify browser goto /places
bun verify browser type --role textbox --name 'Site, email address or phone number' --value 'Sam@Shop.example'
bun verify browser click --role button --name 'Add place'
bun verify browser check --role radio --name 'Blocked'
bun verify browser type --role textbox --name 'Site, email address or phone number' --value 'robin@bücher.example'
bun verify browser click --role button --name 'Add place'
```

To see how the rules treat a place, open a rule or "New rule", and test a call under the form. Name
any operation, untick "Can be undone", and give the place as the call's destination with the kind
`address`, `host` or `phone-number`. For a blocked place, expect the rule `deny-blocked` in the
answer, whichever of its forms you give, such as `ROBIN@xn--bcher-kva.example.`.

Queue a proposal, and send a message as the [chat map](feature-chat.md) says. Queue a second reply
for the turn that your answer starts, then answer the card in `/approvals`:

```wringer
bun verify action script-reply --place-proposal '[{"place":"news.example","level":"known","why":"You read it."},{"place":"ads.example","level":"blocked","why":"It follows you around."}]' --text 'The card waits for you.'
bun verify action script-reply --text 'Noted.'
```

## Gotchas

- Add a passkey, as the [sign-in map](feature-sign-in.md) says, before you lift a block, forget a
  blocked place or approve a proposal that lifts one.
- A block of a site covers its subdomains, and a known site covers itself alone.
- The tables hold no address. Read a place on the page, never with `db query`.
