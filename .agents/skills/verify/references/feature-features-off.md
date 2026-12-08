# features-off

Each optional feature turns on only when the deployment config has its section: `voice` for calls,
`spendStop` for spending, `computer`, `devices`, `mcp`, `images`, `search`, `google`, `mail`,
`coding`, `vault` and `wallet`. With the section absent, nixie offers the model none of the
feature's tools, starts none of its background work, and leaves the feature out of what `nixie.read`
reports. The web client hides the feature's entry in the main navigation, and a direct visit to its
page shows a page that says the feature is off.

## Sub-features

- navigation: with a feature off, its entry leaves the main navigation, such as "Call", "Spending",
  "Computer", "Device view", "Add a device", "MCP servers", "Images", "Connections" and "Vault".
- off-page: a direct visit, such as to `/call`, `/spend`, `/computer`, `/device-view`,
  `/settings/mcp`, `/images` or `/settings/connections`, shows the heading "This feature is off in
  this nixie" and "The <feature> feature is not set up here, so there is nothing to show. Add its
  section to the deployment config to turn it on."
- no-page: search, mail and coding have no page of their own, so only their tools and background
  work go away.

## How a user reaches it

- Leave the feature's section out of the deployment config, and open the app.

## How to drive it

A plain `up` leaves out the sections of calls, spending, mail, coding, the vault and the wallet,
because only their `NIXIE_VERIFY_*` variable adds them. The other features are on by default, and
each has a `NIXIE_VERIFY_NO_*` variable that turns it off: `NO_COMPUTER`, `NO_DEVICES`, `NO_MCP`,
`NO_IMAGES`, `NO_SEARCH` and `NO_GOOGLE`. They combine on one `up`. Run `up --restart` with all of
them, sign in, and read the navigation and each page:

```wringer
bun verify sign-in
bun verify browser goto /
bun verify browser goto /call
bun verify browser snapshot --until-text 'This feature is off in this nixie'
bun verify browser goto /settings/connections
bun verify browser snapshot --until-text 'This feature is off in this nixie'
```

Visit the other pages in the list above the same way. Then read the tools that nixie offered the
model at its last start, and look for the tools of each feature you turned off:

```wringer
bun verify db query "select json_extract(payload, '$.given.tools') as tools from records where kind = 'server.started' order by sequence desc limit 1"
```

## Gotchas

- `bun verify` can't read what `nixie.read` reports: say so in `--not-reached` of `done`.
- Run `up --restart` without the `NO_*` variables before the next check, because each one stays
  until then.
