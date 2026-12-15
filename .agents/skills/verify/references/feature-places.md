# places

The places directory lists the websites, addresses, mail domains and numbers that nixie deals with,
each shown at one level: Blocked, Known, Read or Act. The directory holds a mark, known or self, and
the level comes from the place rules `place-blocked`, `place-read` and `place-act`, so the user
trusts a site once and the rules decide every tool. The user manages the directory on the places
page, and can also trust a place from the card of a held call.

## Sub-features

- places-page: `/places` shows the form "Add a place", with the textbox "Place", the radio group
  "Level" and the textbox "Name", and the list "Places". Each entry shows its kind, a radio group
  "Level of <place>", a "Remove <place>" button, and who added it.
- levels: a block takes no passkey. A raise to Known, Read or Act, and an unblock, take one.
- place-rules: a site at Read sits in the rule `place-read`, a site at Act in `place-read` and
  `place-act`, and a blocked site in `place-blocked`, as changes of the user's own.
- one-answer: once a site is at Read, `web.fetch` and `computer.browser_open` on it both run with no
  card, and one rule allowed both.
- trust-card: under "Remember a permission", check the site before choosing "Trust this place to
  read" or "Trust this place to act". Both choices require a passkey and approve the waiting call.
  With Read, nixie adds the site to `place-read`. With Act, nixie adds it to `place-read` and
  `place-act`.

## How a user reaches it

- Open "Places" in the main navigation.
- Expand a held call on the approvals page, as the [approvals map](feature-approvals.md) says. Open
  "Remember a permission" to choose a trust level.

## How to drive it

Add and remove an entry at the level Blocked, which takes no passkey, and read the directory and the
rules after each press:

```wringer
bun verify browser goto /places
bun verify browser type --role textbox --name Place --value library.example.org
bun verify browser type --role textbox --name Name --value Library
bun verify browser click --role radio --name 'Add at Blocked'
bun verify browser click --role button --name 'Add place'
bun verify db query "select domain, trust, name, removed_sequence from places"
bun verify db query "select rule_id, rule_hash from rules where rule_id like 'place-%'"
```

Press `Remove library.example.org` the same way. On `local`, trust the test build's site, then have
the assistant fetch it and open it, and read each call's decision:

```wringer
bun verify action trust-site --domain pages.test
bun verify action use-computer --kind fetch-and-open --text 'The assistant fetched and opened the page.'
bun verify db query "select payload, decision from records where kind = 'tool_called' order by sequence desc limit 2"
```

For a site at Act, raise it with `action trust-site --domain pages.test --trust act`, run
`action use-computer --kind screen`, and read the decision of the call, which names `place-act`. For
the trust card, open a site at Read or below as the [computer map](feature-computer.md) describes.
Run `action use-computer --kind screen` and expand "Remember a permission" on the card.

## Gotchas

- While the assistant acts in its browser, the page changes nothing and shows an alert that says so.
  A conversation turn left waiting on a reply keeps the assistant acting; start a new run with
  `up --restart`.
- `action trust-site` writes the change that a passkey answer writes: say so in `--not-reached` of
  `done`.
- An earlier check that opened a page in the assistant's browser, such as a computer check that
  approved a call on `pages.test`, changes what the trust card shows. Drive one trust path per run,
  before any other check that opens a page there, and start a new run with `up --restart` for the
  next.
