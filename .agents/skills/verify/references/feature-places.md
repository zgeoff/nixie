# places

The places directory lists the websites, addresses, mail domains and numbers that nixie deals with,
each at one level: Blocked, Known, Read or Act. Every tool reads the same entry, so the user trusts
a site once. The user manages the directory on the places page, and can also trust a place from the
card of a held call.

## Sub-features

- places-page: `/places` shows the form "Add a place", with the textbox "Place", the radio group
  "Level" and the textbox "Name", and the list "Places". Each entry shows its kind, such as
  "website", a radio group "Level of <place>", a "Remove <place>" button, and who added it and when
  a call last used it.
- levels: a raise to Act, an unblock and a key that covers subdomains take a passkey. Known and Read
  take none.
- one-answer: once a site is at Read, `web.fetch` and `computer.browser_open` on it both run with no
  card, and one entry allowed both.
- trust-card: the card of a held call on a site offers "Trust this place to read" and "Trust this
  place to act" beside the approval. "Trust this place to read" approves the call and adds the site
  at Read, with no rule.
- acted-line: once a site is at Act, a screen click on it runs with no card, and the conversation
  shows the region "places acted" with a heading per site and tool, such as "pages.test:
  computer.screen_click".

## How a user reaches it

- Open "Places" in the main navigation.
- Expand a held call on the approvals page, as the `approvals` map says, and press a trust button.

## How to drive it

Add, raise and remove an entry on the page, at the levels that take no passkey, and read the
directory after each press:

```wringer
bun verify browser goto /places
bun verify browser type --role textbox --name Place --value library.example.org
bun verify browser type --role textbox --name Name --value Library
bun verify browser click --role button --name 'Add place'
bun verify browser click --role radio --name 'Read for library.example.org'
bun verify db query "select domain, trust, name, removed_sequence from places"
```

Press `Remove library.example.org` the same way. On `local`, trust the test build's site, then have
the assistant fetch it and open it, and read each call's decision:

```wringer
bun verify action trust-site --domain pages.test
bun verify action use-computer --kind fetch-and-open --text 'The assistant fetched and opened the page.'
bun verify db query "select payload, decision from records where kind = 'tool_called' order by sequence desc limit 2"
```

For the acted line, raise the site with `action trust-site --domain pages.test --trust act`, run
`action use-computer --kind screen`, and read the conversation page and
`select payload from records where kind = 'places.acted'`. For the trust card, run
`use-computer --kind screen` on a site at Read or below, and answer its card as the `computer` map
says.

## Gotchas

- While the assistant acts in its browser, the page changes nothing and shows the alert "The
  assistant is acting in a browser right now". A conversation turn left waiting on a reply keeps it
  acting; start a new run with `up --restart`.
- A browser that `bun verify` drives can't give a passkey. `action trust-site` writes the change
  that a passkey answer writes: say so in `--not-reached` of `done`.
- An earlier check that opened a page in the assistant's browser, such as a computer check that
  approved a call on `pages.test`, changes what the trust card shows. Drive one trust path per run,
  before any other check that opens a page there, and start a new run with `up --restart` for the
  next.
- The test build lists a phone number in the directory from its own setup.
