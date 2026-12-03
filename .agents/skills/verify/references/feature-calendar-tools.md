# calendar-tools

Contents: [Journey](#journey), [End state](#end-state).

With a connected Google account, the assistant lists and reads its events with the `calendar` tools.
Each result that holds an event's words counts as outside content. An invitation, a change or a
cancel of an event that has guests passes the decision point like any other send: when a guest has
no permission, nixie holds the call on a card, and Google emails the guests once the user approves.
A call for an event with no guests reaches no one, and asks Google to email no one.

Run this journey on `local` only. There, the test build reaches Google's endpoints at a fake Google
that the harness serves. The fake holds one event, "Team standup", and no other. `preview` and
`prod` reach the real Google. On them, skip this journey and run no `done`. In your reply, list the
feature as not verified there.

Run this journey once per `up`, because a deployment registers one client and the card of step 6
must be the only held call. Before you run it again, even after a failed pass, run
`bun verify up --restart` and `bun verify doctor`. Run this journey and
[drive-tools](feature-drive-tools.md) in either order, with that restart between them.

## Journey

1. Sign the browser in, then register the OAuth client and connect the account, as in steps 1 to 3
   of [google-connections](feature-google-connections.md):

   ```bash
   bun verify use --feature calendar-tools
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

2. Script the model's next turn: it lists the events of the lunch hour, invites a guest to a new
   event, and then answers.

   ```bash
   bun verify action script-reply --text 'The invitation waits for your approval.' --calendar-invite '{"title":"Lunch with Lee","start":"2026-12-02T12:00:00+11:00","end":"2026-12-02T13:00:00+11:00","guest":"lee@example.org"}' --expect-data '{"replies":3}'
   ```

3. Send the message:

   ```bash
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Invite Lee to lunch on Wednesday.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Invite Lee to lunch on Wednesday.' --reply 'The invitation waits for your approval.'
   ```

4. Check the calls that the model made. The list's result is `result`, and the invitation's is
   `queued`, with no action yet.

   ```bash
   bun verify db query "select outcome, action_id from (select sequence, json_extract(payload, '\$.outcome') as outcome, json_extract(payload, '\$.actionID') as action_id from records where kind = 'tool_result' and thread = 'conversation' order by sequence desc limit 2) order by sequence" --expect-data '{"rows":[{"outcome":"result","action_id":null},{"outcome":"queued","action_id":null}]}'
   bun verify proposals --tool calendar.create_event_with_guests --waiting pending
   bun verify calendar written --count 0
   ```

5. Script a text reply for the turn that the call's outcome starts, then open the approvals page. It
   holds one item for the invite, whose start the page shows in the browser's time zone. `date`
   builds the expected start in the same zone, because the browser takes the host's zone.

   ```bash
   bun verify action script-reply --text 'The invitation is sent.' --expect-data '{"replies":1}'
   bun verify browser goto /proposals
   START=$(date -d '2026-12-02T12:00:00+11:00' '+%a %-d %b %Y, %H:%M')
   SNAPSHOT=$(bun verify browser snapshot --until-text 'Invite lee@example.org to ' --until-text 'checkbox "Select"' --get snapshot)
   [[ $(grep -c '^ *- listitem "Invite lee@example.org to ' <<<"$SNAPSHOT") -eq 1 ]]
   grep -Fq "Invite lee@example.org to \\\"Lunch with Lee\\\" on $START " <<<"$SNAPSHOT"
   bun verify judge 'One collapsed item sits under "Routine", in the group "Conversation".'
   ```

6. Expand the item, check each field of its card, and approve it. Click the item by the ref of its
   line in a snapshot taken just before the click.

   ```bash
   START=$(date -d '2026-12-02T12:00:00+11:00' '+%a %-d %b %Y, %H:%M')
   END=$(date -d '2026-12-02T13:00:00+11:00' '+%a %-d %b %Y, %H:%M')
   SNAPSHOT=$(bun verify browser snapshot --until-text 'Invite lee@example.org to ' --get snapshot)
   ITEM_LINE=$(awk -v start="$START" 'index($0, "Invite lee@example.org to ") && index($0, "on " start " ") && index($0, "[cursor=pointer]") { print; exit }' <<<"$SNAPSHOT")
   [[ $ITEM_LINE =~ \[ref=([a-z0-9]+)\] ]]
   bun verify browser click --ref "${BASH_REMATCH[1]}"
   SNAPSHOT=$(bun verify browser snapshot --until-text 'button "Send invitations"' --until-text 'button "Trust this place to read"' --until-text 'button "Trust this place to act"' --until-text 'button "Defer"' --until-text 'button "Decline"' --get snapshot)
   grep -Pzq 'term \[ref=\w+\]: title\n\s+- definition \[ref=\w+\]: Lunch with Lee\n' <<<"$SNAPSHOT"
   grep -Pzq "term \\[ref=\\w+\\]: start\\n\\s+- definition \\[ref=\\w+\\]: $START [^\\n]+\\n" <<<"$SNAPSHOT"
   grep -Pzq "term \\[ref=\\w+\\]: end\\n\\s+- definition \\[ref=\\w+\\]: $END [^\\n]+\\n" <<<"$SNAPSHOT"
   grep -Pzq 'term \[ref=\w+\]: guests\n\s+- definition \[ref=\w+\]: lee@example\.org \(no permission\)\n' <<<"$SNAPSHOT"
   grep -Pzq 'term \[ref=\w+\]: connection\n\s+- definition \[ref=\w+\]: \w+\n' <<<"$SNAPSHOT"
   grep -Pzq 'term \[ref=\w+\]: calendar\n\s+- definition \[ref=\w+\]: primary\n' <<<"$SNAPSHOT"
   bun verify browser click --role button --name 'Send invitations'
   ```

7. Check that the invitation went out once, with the email to its guest. `calendar written` fails
   for a double write, for no write, for a write that emails no one, and for another guest.

   ```bash
   bun verify proposals --tool calendar.create_event_with_guests --waiting none
   bun verify db query "select state from proposals where family = 'action'" --expect-data '{"rows":[{"state":"approved"}]}'
   bun verify db query "select json_extract(payload, '$.status') as status from records where kind = 'action.outcome' and json_extract(payload, '$.tool') = 'calendar.create_event_with_guests'" --expect-data '{"rows":[{"status":"done"}]}'
   bun verify calendar written --count 1 --send-updates all --guest lee@example.org
   ```

## End state

- Step 4: the model listed the events and asked to invite the guest. The invitation was held, and
  the fake Calendar took no write.
- Step 6: the card shows the whole event and its guest, who has no permission.
- Step 7: the invitation is approved and its action is done, and the fake Calendar holds one write
  that emails the guests.
