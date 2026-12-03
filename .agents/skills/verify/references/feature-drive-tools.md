# drive-tools

Contents: [Journey](#journey), [End state](#end-state).

With a connected Google account, the assistant searches and reads the files and folders of the
account, and lists a folder's files, with the `drive` tools. Each result that holds a file's name or
text counts as outside content. A new file reaches no one: it is private to the account, so nixie
runs the create without a card.

Run this journey on `local` only. There, the test build reaches Google's endpoints at a fake Google
that the harness serves. The fake holds one Google Doc, "Trip plan". `preview` and `prod` reach the
real Google. On them, skip this journey and run no `done`. In your reply, list the feature as not
verified there.

Run this journey once per `up`, because a deployment registers one client. Before you run it again,
even after a failed pass, run `bun verify up --restart` and `bun verify doctor`. Run this journey
and [calendar-tools](feature-calendar-tools.md) in either order, with that restart between them.
When a command fails, restart as above before any rerun, and never retry a single step: the OAuth
client is already registered, and the create may have run.

## Journey

1. Sign the browser in, register the OAuth client and connect the account, as in steps 1 to 3 of
   [google-connections](feature-google-connections.md). The page shows the heading
   `verify@example.test` with the status "Active".

   ```bash
   bun verify use --feature drive-tools
   bun verify sign-in
   bun verify browser goto /settings/connections
   bun verify browser type --role textbox --name 'Client ID' --value 'verify-client.apps.test'
   bun verify browser type --label 'Client secret' --value 'verify-secret-value'
   bun verify browser click --role button --name 'Register the client'
   bun verify browser snapshot --until-text 'Secret fingerprint'
   bun verify browser click --role button --name 'Connect a Google account'
   SNAPSHOT=$(bun verify browser snapshot --until-text 'heading "verify@example.test" [level=1]' --until-text 'Scopes granted' --get snapshot)
   grep -Pzq 'term \[ref=\w+\]: Account\n\s+- definition \[ref=\w+\]: verify@example\.test\n' <<<"$SNAPSHOT"
   grep -Pzq 'term \[ref=\w+\]: Status\n\s+- definition \[ref=\w+\]: Active\n' <<<"$SNAPSHOT"
   ```

2. Script the model's next turn to search the files for "plan", create a text file and then answer.
   The create runs only after a search that found a file.

   ```bash
   bun verify action script-reply --text 'The file is made.' --drive-create '{"query":"plan","name":"Packing list","text":"Passport and charger."}' --expect-data '{"replies":3}'
   ```

3. Send the message:

   ```bash
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Make a packing list file.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Make a packing list file.' --reply 'The file is made.'
   ```

4. Check that the search found the seeded file, that the create ran once with no card, and that the
   file is in the fake Drive. `model received` exits 0 when the search result held "Trip plan", and
   fails with `check-failed` when the search returned an error or no file. `drive files` fails with
   `check-failed` for no file, for a double create and for other text.

   ```bash
   bun verify model received --text 'Trip plan'
   bun verify proposals --tool drive.create --waiting none
   bun verify db query "select json_extract(payload, '$.status') as status from records where kind = 'action.outcome' and json_extract(payload, '$.tool') = 'drive.create'" --expect-data '{"rows":[{"status":"done"}]}'
   bun verify drive files --name 'Packing list' --text 'Passport and charger.'
   ```

## End state

- Step 4: the search returned the seeded "Trip plan" to the model, with no error.
- Step 4: the create ran with no card, and its action is done.
- Step 4: the fake Drive holds one "Packing list" with the text the model gave, beside the seeded
  "Trip plan".
