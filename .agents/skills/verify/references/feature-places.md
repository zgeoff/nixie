# places

The places directory is a contact list of the websites, addresses, mail domains and numbers that
nixie deals with, each shown as Known or Blocked, or as the user's own. The directory holds a mark,
known or self, and a blocked place sits in the deny rule `place-blocked`. The rules decide what each
place may do, and the keyword `@known` covers the known ones. The user manages the directory on the
places page, and can also mark a place known from the card of a held call.

## Sub-features

- places-page: `/places` shows the form "Add a place", with the textbox "Place", the radio group
  "Level" and the textbox "Name", and the list "Places". Each entry shows its kind, a radio group
  "Level of <place>", a "Remove <place>" button, and who added it.
- levels: the form and each entry offer Known and Blocked only. Block a place or mark it Known
  without a passkey. Use a passkey to unblock it.
- place-rules: look for a blocked site in `place-blocked`, and check that Known adds no rule. Check
  that nixie attributes the changes to the user.
- one-answer: with a Known site, check that the starter rules allow both `web.fetch` and
  `computer.browser_open` on the site without a card.
- mark-known-card: under "Remember a permission", check the site before choosing "Mark known". The
  choice needs no passkey beyond what the approval itself takes, and approves the waiting call. It
  marks the site known and adds no rule.

## How a user reaches it

- Open "Places" in the main navigation.
- Expand a held call on the approvals page, as the [approvals map](feature-approvals.md) says. Open
  "Remember a permission" to choose "Mark known".

## How to drive it

Add a place at Blocked, then remove it. You need no passkey. Check the directory and rules after
each change.

```wringer
bun verify browser goto /places
bun verify browser type --role textbox --name Place --value library.example.org
bun verify browser type --role textbox --name Name --value Library
bun verify browser click --role radio --name 'Add at Blocked'
bun verify browser click --role button --name 'Add place'
bun verify db query "select domain, trust, name, removed_sequence from places"
bun verify db query "select rule_id, rule_hash from rules where rule_id like 'place-%'"
```

Press `Remove library.example.org`. On `local`, mark the test build's site known, then have the
assistant fetch and open it. Check the decision for each call.

```wringer
bun verify action mark-site-known --domain pages.test
bun verify action use-computer --kind fetch-and-open --text 'The assistant fetched and opened the page.'
bun verify db query "select payload, decision from records where kind = 'tool_called' order by sequence desc limit 2"
```

Run `action use-computer --kind screen` and check that a click that acts on the known site still
asks, because no starter rule allows it. For the Mark known card, open a site that is not known as
the [computer map](feature-computer.md) describes. Run `action use-computer --kind screen` and
expand "Remember a permission" on the card.

## Gotchas

- While the assistant acts in its browser, the page changes nothing and shows an alert that says so.
  A conversation turn left waiting on a reply keeps the assistant acting; start a new run with
  `up --restart`.
- `action mark-site-known` writes the change that the card's Mark known answer writes, and adds the
  place with no passkey, as that answer does.
- An earlier check that opened a page in the assistant's browser, such as a computer check that
  approved a call on `pages.test`, changes what the card shows. Drive one Mark known path per run,
  before any other check that opens a page there, and start a new run with `up --restart` for the
  next.
