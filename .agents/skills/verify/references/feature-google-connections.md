# google-connections

On the connections page, the user sets up Google and sees the connected accounts. The user creates
an OAuth client in their own Google Cloud project, registers it on the page, presses Connect,
consents on Google's page and lands on the connection's page. A new connection takes a passkey tap,
which the last tap covers for 10 minutes; with none covering it, the page "Finish connecting" asks
for it. Forget there revokes the grant and deletes the connection's keys.

## Sub-features

- setup: `/settings/connections` lists the steps that set up Google under "Set up Google", such as
  "Create a Google Cloud project" and "Create a web client", with this nixie's redirect URI and
  origin.
- register: the textboxes "Client ID" and "Client secret" and the button "Register the client" store
  the client. The button "Connect a Google account" then starts the consent.
- connection-page: after the consent, the page shows the account as its heading, its status, the
  scopes granted and the button "Forget this connection". The list under "Your connections" links
  it.
- finish: with no tap covering the consent, Google's return opens `/settings/connections/finish`,
  which shows the button "Finish connecting". A nixie with no passkey set up lands there too, and
  the button answers with how to add the first passkey, keeping the consent to use again.
- forget: "Forget this connection", then "Forget for good", revokes the grant and removes the keys.
  The page then shows the erasure, the revocation and the key backups apart.

## How a user reaches it

- Open "Connections" in the main navigation.

## How to drive it

The local test build reaches Google's endpoints at a fake Google that the harness serves, whose
consent passes at once as `verify@example.test`. Register the client and connect. The consent of a
new account ends on the page "Finish connecting", because `bun verify` can't give the tap:

```wringer
bun verify browser goto /settings/connections
bun verify browser type --role textbox --name 'Client ID' --value 'verify-client.apps.test'
bun verify browser type --label 'Client secret' --value 'verify-secret-value'
bun verify browser click --role button --name 'Register the client'
bun verify browser click --role button --name 'Connect a Google account'
bun verify db query "select binding, status from connections"
```

Connect the account with `action connect-google`, which signs in as a tapped "Finish connecting"
does, with the client you registered. Name the "Finish connecting" tap in `--not-reached`. Open the
connection's page from the list:

```wringer
bun verify action connect-google
bun verify browser goto /settings/connections
bun verify browser click --role link --name 'verify@example.test'
bun verify browser snapshot
```

Forget it, and read that the keys are gone:

```wringer
bun verify browser click --role button --name 'Forget this connection'
bun verify browser click --role button --name 'Forget for good'
bun verify db query "select binding, status, refresh_token_sealed is null as no_token, account_sealed is null as no_account from connections"
```

## Gotchas

- `action connect-google` registers a passkey that the browser doesn't hold, so from then on each
  change that takes a tap asks for one that `bun verify` can't give. Drive the "finish" path of a
  nixie with no passkey before you run the action, or run `up --restart` first.
- The [gmail](feature-gmail.md), [calendar](feature-calendar.md) and [drive](feature-drive.md) maps
  need a connected account. Forget it only after their checks, or connect again.
- `preview` and `prod` reach the real Google, so drive the connection on `local` only.
