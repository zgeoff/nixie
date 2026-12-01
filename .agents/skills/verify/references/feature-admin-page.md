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

Before you start, run `bun verify up --restart` and `bun verify doctor`, then
[sign-in-enrol](feature-sign-in-enrol.md).

## Journey

1. Record every later command of this journey under this feature, and open the page:

   ```bash
   bun verify use --feature admin-page
   bun verify browser goto /admin
   bun verify browser snapshot --until-text 'Backup'
   ```

   Expect: all three commands exit 0. The snapshot shows the heading "Admin", the "Health" list, the
   region "Model keys" with the text "No model profile names a stored key", the region "Connections"
   with the text "No account is connected", and the links "Proposals" and "Mandates" under "Pages
   that correct state in place".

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
   bun verify browser snapshot --until-text 'Turn off'
   ```

   Expect: all commands exit 0. The list "Connection switches" holds one item, with the link
   `verify@example.test`, the text "Active" and the button "Turn off verify@example.test".

3. Press Turn off. No passkey is registered, so nixie refuses:

   ```bash
   bun verify browser click --role button --name 'Turn off verify@example.test'
   bun verify browser snapshot --until-text 'No passkey is set up yet'
   bun verify db query "select binding, status, turned_off_at is null as is_on from connections"
   bun verify db query "select count(*) as turned_off from records where kind = 'connection.turned_off'"
   ```

   Expect: the snapshot shows an alert that reads "No passkey is set up yet", and the item still
   reads "Active". The first query lists one row, with `binding` `enabled`, `status` `active` and
   `is_on` 1. The second shows `turned_off` 0.

## End state

- Step 1: the health read "Off" for the gateway, the plan logins and the backup, and the page asked
  for no passkey to show it.
- Step 2: the page listed the connection with a Turn off button.
- Step 3: nixie refused the change with the alert, and the connection stayed enabled and active with
  no turn-off record.

Once the end state matches, run `bun verify done`.
