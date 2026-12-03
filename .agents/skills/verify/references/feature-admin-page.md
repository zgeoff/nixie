# admin-page

Contents: [Journey](#journey), [End state](#end-state).

The admin page at `/admin` holds the controls that correct nixie's own state: keys for model
profiles, a switch for each connection, and links to the pages that correct state in place. It also
reads the health of the model gateway, of each ChatGPT plan login and of the backups. Reading asks
for no passkey. Each control that changes something does, so a nixie with no passkey refuses the
change and keeps its state. A journey cannot give a passkey, so this journey checks the reading and
the refusal. The unit and browser tests cover the change itself.

Run this journey on `local` only, on an `up` of its own, because it registers the fake Google
client, which a deployment does once. The local test build has no model gateway and no backup, so
each health line reads "Off". On `preview` and `prod`, skip this journey, and list the feature as
not verified there in your reply.

Before you start, run `bun verify up --restart` and `bun verify doctor`.

## Journey

1. Sign the browser in, then open the page:

   ```bash
   bun verify use --feature admin-page
   bun verify sign-in
   bun verify browser goto /admin
   S=$(bun verify browser snapshot --until-text 'heading "Admin"' --until-text 'region "Health"' --until-text 'region "Model keys"' --until-text 'region "Connections"' --until-text 'region "Pages that correct state in place"' --get snapshot)
   [[ $S != *'- alert'* && $S != *'- dialog'* ]]
   H=${S#*'region "Health"'}; H=${H%%'region "'*}
   [[ $H == *': Model gateway'* && $H == *': ChatGPT plan logins'* && $H == *': Backup'* ]]
   [[ $(grep -c 'Off: ' <<<"$H") -eq 3 ]]
   K=${S#*'region "Model keys"'}; K=${K%%'region "'*}
   [[ $K == *'No model profile names a stored key'* ]]
   C=${S#*'region "Connections"'}; C=${C%%'region "'*}
   [[ $C == *'No account is connected'* ]]
   P=${S#*'region "Pages that correct state in place"'}
   [[ $P == *'link "Proposals"'* && $P == *'link "Mandates"'* ]]
   ```

2. Connect the fake Google account as [google-connections](feature-google-connections.md) does, then
   open the page again:

   ```bash
   bun verify browser goto /settings/connections
   bun verify browser type --role textbox --name 'Client ID' --value 'verify-client.apps.test'
   bun verify browser type --label 'Client secret' --value 'verify-secret-value'
   bun verify browser click --role button --name 'Register the client'
   bun verify browser snapshot --until-text 'Secret fingerprint'
   bun verify browser click --role button --name 'Connect a Google account'
   bun verify browser snapshot --until-text 'Scopes granted'
   bun verify browser goto /admin
   S=$(bun verify browser snapshot --until-text 'list "Connection switches"' --until-text 'link "verify@example.test"' --until-text 'button "Turn off verify@example.test"' --get snapshot)
   C=${S#*'region "Connections"'}; C=${C%%'region "'*}
   [[ $(grep -c 'listitem' <<<"$C") -eq 1 ]]
   [[ $C == *'link "verify@example.test"'* && $C =~ paragraph\ \[ref=[a-z0-9]+\]:\ Active && $C == *'button "Turn off verify@example.test"'* ]]
   [[ $S != *'- alert'* && $S != *'- dialog'* ]]
   ```

3. Press Turn off. No passkey is registered, so nixie refuses and keeps the connection on:

   ```bash
   bun verify browser click --role button --name 'Turn off verify@example.test'
   S=$(bun verify browser snapshot --until-text 'No passkey is set up yet' --until-text 'button "Turn off verify@example.test"' --get snapshot)
   C=${S#*'region "Connections"'}; C=${C%%'region "'*}
   [[ $C =~ alert\ \[ref=[a-z0-9]+\]:\ No\ passkey\ is\ set\ up\ yet ]]
   [[ $C =~ paragraph\ \[ref=[a-z0-9]+\]:\ Active ]]
   bun verify db query "select binding, status, turned_off_at is null as is_on from connections" --expect-data '{"rows":[{"binding":"enabled","status":"active","is_on":1}]}'
   bun verify db query "select count(*) as turned_off from records where kind = 'connection.turned_off'" --expect-data '{"rows":[{"turned_off":0}]}'
   ```

## End state

- Step 1: the health read "Off" for the gateway, the plan logins and the backup, and the page asked
  for no passkey to show it.
- Step 2: the page listed the connection with a Turn off button.
- Step 3: nixie refused the change with the alert, and the connection stayed enabled and active with
  no turn-off record.
