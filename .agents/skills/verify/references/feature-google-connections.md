# google-connections

Contents: [Journey](#journey), [End state](#end-state).

The connections page at `/settings/connections` lists the 6 steps that set up Google, a form for the
OAuth client, a Connect button and the connections. The user registers a client, presses Connect,
consents on Google's page and lands on the connection's page. Forget there revokes the grant and
deletes the connection's keys. The page then shows the erasure, the revocation and the key backups
apart.

Run this journey on `local` only. There, the test build reaches Google's endpoints at a fake Google
that the harness serves. The fake grants every scope to one account, `verify@example.test`.
`preview` and `prod` reach the real Google, which needs your own Google Cloud project. On them, skip
this journey and run no `done`. In your reply, list the feature as not verified there.

Run this journey once per `up`, because a deployment registers one client. Before you run it again,
even after a failed pass, run `bun verify up --restart` and `bun verify doctor`.

## Journey

1. Record every later command of this journey under this feature, sign the browser in, and open the
   page. The list "Setup steps" holds 6 items in order, and the button "Connect a Google account" is
   disabled.

   ```bash
   bun verify use --feature google-connections
   bun verify sign-in
   bun verify browser goto /settings/connections
   bun verify browser snapshot --until-text 'heading "Connections"' --until-text 'No account is connected yet' --until-text 'Create a Google Cloud project' --until-text 'Turn on the APIs' --until-text 'Fill in the branding' --until-text 'Publish the app' --until-text 'Create a web client' --until-text 'Connect an account' --until-text 'button "Connect a Google account" [disabled]'
   bun verify judge 'The list Setup steps holds 6 items, in the order Create a Google Cloud project, Turn on the APIs, Fill in the branding, Publish the app, Create a web client, Connect an account.'
   ```

2. Register the OAuth client. The region "Registered OAuth client" shows a redirect URI that ends in
   `/connections/google/return` and a secret fingerprint, and the secret itself shows nowhere.

   ```bash
   bun verify browser type --role textbox --name 'Client ID' --value 'verify-client.apps.test'
   bun verify browser type --label 'Client secret' --value 'verify-secret-value'
   bun verify browser click --role button --name 'Register the client'
   SNAPSHOT=$(bun verify browser snapshot --until-text 'region "Registered OAuth client"' --until-no-text 'verify-secret-value' --until-no-text 'button "Connect a Google account" [disabled]' --get snapshot)
   grep -Pzq 'term \[ref=\w+\]: Redirect URI\n\s+- definition \[ref=\w+\]: https?://[^\n]+/connections/google/return\n' <<<"$SNAPSHOT"
   grep -Pzq 'term \[ref=\w+\]: Secret fingerprint\n\s+- definition \[ref=\w+\]: ("[0-9a-f]{8}"|[0-9a-f]{8})\n' <<<"$SNAPSHOT"
   ```

3. Press Connect. The browser goes to the fake Google, which sends it back to nixie's return route.
   The page shows the account, the status "Active", the 4 granted scopes and no "Missing scopes"
   region.

   ```bash
   bun verify browser click --role button --name 'Connect a Google account'
   SNAPSHOT=$(bun verify browser snapshot --until-url '/settings/connections/' --until-text 'heading "verify@example.test" [level=1]' --until-text 'Scopes granted' --until-no-text 'Missing scopes' --get snapshot)
   grep -Pzq 'term \[ref=\w+\]: Account\n\s+- definition \[ref=\w+\]: verify@example\.test\n' <<<"$SNAPSHOT"
   grep -Pzq 'term \[ref=\w+\]: Status\n\s+- definition \[ref=\w+\]: Active\n' <<<"$SNAPSHOT"
   grep -Pzq 'term \[ref=\w+\]: Scopes granted\n\s+- definition \[ref=\w+\]: gmail\.modify, calendar\.events, calendar\.calendarlist\.readonly, drive\n' <<<"$SNAPSHOT"
   bun verify db query "select binding, status from connections" --expect-data '{"rows":[{"binding":"enabled","status":"active"}]}'
   ```

4. Check the list. It holds one item, a link named `verify@example.test`, with the text "Active".

   ```bash
   bun verify browser goto /settings/connections
   SNAPSHOT=$(bun verify browser snapshot --until-text 'link "verify@example.test"' --get snapshot)
   CONNECTIONS=$(awk '/- list "Connections"/ { match($0, /^ */); depth = RLENGTH; inside = 1; next } inside { match($0, /^ */); if (RLENGTH <= depth) inside = 0; else print }' <<<"$SNAPSHOT")
   [[ $(grep -Ec '^      - listitem( "[^"]*")? \[ref=' <<<"$CONNECTIONS") -eq 1 ]]
   grep -Pzq 'link "verify@example\.test" \[ref=\w+\] \[cursor=pointer\]:\n[^\n]+\n\s+- generic \[ref=\w+\]: verify@example\.test · Active\n' <<<"$SNAPSHOT"
   ```

5. Forget the connection from its page. The region "Forget status" holds 3 lines that start with
   "Erasure: done", "Revocation: confirmed" and "Key backups:". The status is "Forgotten", and the
   account reads "No account kept".

   ```bash
   bun verify browser click --role link --name 'verify@example.test'
   bun verify browser click --role button --name 'Forget this connection'
   bun verify browser click --role button --name 'Forget for good'
   SNAPSHOT=$(bun verify browser snapshot --until-text 'region "Forget status"' --get snapshot)
   grep -Pzq 'term \[ref=\w+\]: Account\n\s+- definition \[ref=\w+\]: No account kept\n' <<<"$SNAPSHOT"
   grep -Pzq 'term \[ref=\w+\]: Status\n\s+- definition \[ref=\w+\]: Forgotten\n' <<<"$SNAPSHOT"
   grep -Pzq 'region "Forget status" \[ref=\w+\]:\n\s+- paragraph \[ref=\w+\]: "Erasure: done\.[^\n]*\n\s+- paragraph \[ref=\w+\]: "Revocation: confirmed\.[^\n]*\n\s+- paragraph \[ref=\w+\]: "Key backups:[^\n]*\n' <<<"$SNAPSHOT"
   bun verify judge 'The region Forget status holds 3 lines, which start with Erasure: done, Revocation: confirmed and Key backups.'
   bun verify db query "select binding, status, refresh_token_sealed is null as no_token, account_sealed is null as no_account from connections" --expect-data '{"rows":[{"binding":"removed","status":"forgotten","no_token":1,"no_account":1}]}'
   ```

6. Check the list again. It holds one item, a link named "Forgotten connection", with the text "No
   account kept · Forgotten".

   ```bash
   bun verify browser goto /settings/connections
   SNAPSHOT=$(bun verify browser snapshot --until-text 'link "Forgotten connection"' --until-no-text 'verify@example.test' --get snapshot)
   CONNECTIONS=$(awk '/- list "Connections"/ { match($0, /^ */); depth = RLENGTH; inside = 1; next } inside { match($0, /^ */); if (RLENGTH <= depth) inside = 0; else print }' <<<"$SNAPSHOT")
   [[ $(grep -Ec '^      - listitem( "[^"]*")? \[ref=' <<<"$CONNECTIONS") -eq 1 ]]
   grep -Pzq 'link "Forgotten connection" \[ref=\w+\] \[cursor=pointer\]:\n[^\n]+\n\s+- generic \[ref=\w+\]: No account kept · Forgotten\n' <<<"$SNAPSHOT"
   bun verify browser screenshot
   bun verify judge 'The list holds one item, a link named Forgotten connection, marked as forgotten with no account.'
   ```

## End state

- After step 1, the page lists the 6 setup steps in order, and Connect stays disabled until a client
  is registered.
- After step 2, the registered client shows its redirect URI and a fingerprint of the secret. The
  secret appears nowhere on the page.
- After step 3, the consent has come back through the return route to the connection's page, with
  the account from the ID token, the status "Active" and no missing scopes.
- After step 5, the Forget status shows the erasure and the revocation apart from the key backups.
  The row is `removed` and `forgotten`, and holds neither a refresh token nor an account.
- After step 6, the list marks the connection as forgotten, with no account.
