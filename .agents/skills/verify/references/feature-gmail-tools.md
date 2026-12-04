# gmail-tools

Contents: [Journey](#journey), [End state](#end-state).

With a connected Google account, the assistant searches and reads its mail with the `gmail` tools.
Each result that holds a mail's words counts as outside content. A reply takes its recipients from
the mail it answers. The send passes the decision point like any other: when a recipient has no
permission, nixie holds the call on a card, and the mail goes out once the user approves. The mail
carries the action's ID in its `Message-ID` and in no other header.

Run this journey on `local` only. There, the test build reaches Google's endpoints at a fake Google
that the harness serves. The fake holds one mail from `Sam Lee <sam@example.org>`, subject "Q3
numbers", whose `Reply-To` is `reports@example.org`, so the reply goes to that address. That address
has no permission. `preview` and `prod` reach the real Google. On them, skip this journey and run no
`done`. In your reply, list the feature as not verified there.

Run this journey once per `up`, because a deployment registers one client and the card of step 6
must be the only held call. Before you run it again, even after a failed pass, run
`bun verify up --restart` and `bun verify doctor`.

## Journey

1. Sign the browser in, register the OAuth client and connect the account, as in steps 1 to 3 of
   [google-connections](feature-google-connections.md). The page shows the heading
   `verify@example.test` with the status "Active".

   ```bash
   bun verify use --feature gmail-tools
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

2. Script the model's next turn: it searches the mail for "numbers", opens the first mail, replies
   to it, and then answers.

   ```bash
   bun verify action script-reply --text 'The reply waits for your approval.' --gmail-reply '{"query":"numbers","text":"Thanks, I will look at the sheet.","html":"<p>Thanks, I will look at the sheet.</p>"}' --expect-data '{"replies":4}'
   ```

3. Send the message:

   ```bash
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Answer the mail about the numbers.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Answer the mail about the numbers.' --reply 'The reply waits for your approval.'
   ```

4. Check the calls that the model made: the search, the read and the reply. The reply call's result
   is `queued`, with no action.

   ```bash
   bun verify db query "select outcome, action_id from (select sequence, json_extract(payload, '\$.outcome') as outcome, json_extract(payload, '\$.actionID') as action_id from records where kind = 'tool_result' and thread = 'conversation' order by sequence desc limit 3) order by sequence" --expect-data '{"rows":[{"outcome":"result","action_id":null},{"outcome":"result","action_id":null},{"outcome":"queued","action_id":null}]}'
   bun verify proposals --tool gmail.reply --waiting pending --wait-ms 10000
   ```

5. Script a text reply for the turn that the call's outcome starts, then open the approvals page.
   The page shows one collapsed item, with a checkbox "Select" and no approve button.

   ```bash
   bun verify action script-reply --text 'The reply is sent.'
   bun verify browser goto /proposals
   bun verify browser snapshot --until-text 'Routine' --until-text 'Conversation' --until-text 'Reply to reports@example.org from verify@example.test: ' --until-text 'Re: Q3 numbers' --until-text 'checkbox "Select"' --until-no-text 'Send reply'
   bun verify judge 'One collapsed item sits under Routine, in the group Conversation.'
   ```

6. Expand the item and check its card. The card shows the fields `from` `verify@example.test`, `to`
   `reports@example.org (no permission)`, `subject` "Re: Q3 numbers" and `text`, the text of the
   reply. It also shows the fields `message`, `connection`, `inReplyTo` and `replyWake`. The approve
   button reads "Send reply", beside "Trust this place to read", "Trust this place to act", "Always
   allow", "Defer" and "Decline", because the one recipient is one place. The card also shows the
   HTML version of the reply in a frame, and an "Edit" button.

   ```bash
   SNAPSHOT=$(bun verify browser snapshot --until-text 'Re: Q3 numbers' --get snapshot)
   ITEM_LINE=$(awk -v text='Reply to reports@example.org from verify@example.test: ' 'index($0, text) && index($0, "[cursor=pointer]") { print; exit }' <<<"$SNAPSHOT")
   [[ $ITEM_LINE =~ \[ref=([a-z0-9]+)\] ]]
   bun verify browser click --ref "${BASH_REMATCH[1]}"
   SNAPSHOT=$(bun verify browser snapshot --until-text 'button "Send reply"' --until-text 'button "Trust this place to read"' --until-text 'button "Trust this place to act"' --until-text 'button "Always allow"' --until-text 'button "Defer"' --until-text 'button "Decline"' --get snapshot)
   grep -Pzq 'term \[ref=\w+\]: from\n\s+- definition \[ref=\w+\]: verify@example\.test\n' <<<"$SNAPSHOT"
   grep -Pzq 'term \[ref=\w+\]: to\n\s+- definition \[ref=\w+\]: reports@example\.org \(no permission\)\n' <<<"$SNAPSHOT"
   grep -Pzq 'term \[ref=\w+\]: subject\n\s+- definition \[ref=\w+\]: "Re: Q3 numbers"\n' <<<"$SNAPSHOT"
   grep -Pzq 'term \[ref=\w+\]: text\n\s+- definition \[ref=\w+\]: Thanks, I will look at the sheet\.\n' <<<"$SNAPSHOT"
   grep -Pzq 'term \[ref=\w+\]: message\n\s+- definition \[ref=\w+\]: \w+\.\w+\n' <<<"$SNAPSHOT"
   grep -Pzq 'term \[ref=\w+\]: connection\n\s+- definition \[ref=\w+\]: \w+\n' <<<"$SNAPSHOT"
   grep -Pzq 'term \[ref=\w+\]: inReplyTo\n\s+- definition \[ref=\w+\]: [^\n]+\n' <<<"$SNAPSHOT"
   grep -Pzq 'term \[ref=\w+\]: replyWake\n\s+- definition \[ref=\w+\]: [^\n]+\n' <<<"$SNAPSHOT"
   grep -Pzq 'iframe \[ref=\w+\]:\n\s+- paragraph \[ref=\w+\]: Thanks, I will look at the sheet\.\n' <<<"$SNAPSHOT"
   ```

7. Edit the text of the reply, and approve it. The frame with the HTML version leaves the card, and
   the card says that the HTML version is dropped.

   ```bash
   bun verify browser click --role button --name 'Edit'
   bun verify browser type --role textbox --name 'Text' --value 'Thanks, I read the sheet and it is fine.'
   SNAPSHOT=$(bun verify browser snapshot --until-text 'The HTML version of this mail is dropped' --get snapshot)
   ! grep -q 'iframe' <<<"$SNAPSHOT"
   bun verify browser click --role button --name 'Send reply'
   ```

8. Check that the mail went out once. `gmail sent` fails with `check-failed` for a double send, for
   no send, for a mail to any other address, and for a subject, text or HTML part that differs from
   the edited mail.

   ```bash
   bun verify proposals --tool gmail.reply --waiting none --wait-ms 10000
   bun verify db query "select state from proposals where family = 'action'" --expect-data '{"rows":[{"state":"approved"}]}'
   bun verify db query "select json_extract(payload, '$.status') as status from records where kind = 'action.outcome' and json_extract(payload, '$.tool') = 'gmail.reply'" --expect-data '{"rows":[{"status":"done"}]}'
   bun verify gmail sent --count 1 --to reports@example.org --subject 'Re: Q3 numbers' --text 'Thanks, I read the sheet and it is fine.' --html without
   ```

## End state

- Step 4: the model searched, read and replied. The reply was held, with no action.
- Step 6: the card shows the whole text of the reply, its HTML version in a frame, and its
  recipient, the `Reply-To` address of the mail.
- Step 7: the card dropped the frame once the text changed.
- Step 8: the reply is approved and its action is done, and the fake Gmail holds one sent mail, to
  `reports@example.org`, with the edited text, the subject of the thread and no HTML part.
