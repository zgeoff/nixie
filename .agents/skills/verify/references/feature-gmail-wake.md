# gmail-wake

Contents: [Journey](#journey), [End state](#end-state).

With a connected Google account, nixie polls its Gmail for new mail. A new mail wakes the
conversation only when a wake rule that the model set matches it. A mail that no rule matches leaves
nothing behind.

Run this journey on `local` only. There, the test build reaches the fake Google that the harness
serves. `preview` and `prod` reach the real Google. On them, skip this journey and run no `done`. In
your reply, list the feature as not verified there.

Start from an `up` that no journey has used. A deployment registers only one OAuth client, and the
counts below start at 0. After any journey, run `bun verify up --restart` and `bun verify doctor`
first.

## Journey

1. Record every later command under this feature, and sign the browser in. Then register the OAuth
   client, connect the account, and move the clock past the poll interval, so the first poll reads
   the account's place in its history:

   ```bash
   bun verify use --feature gmail-wake
   bun verify sign-in
   bun verify browser goto /settings/connections
   bun verify browser type --role textbox --name 'Client ID' --value 'verify-client.apps.test'
   bun verify browser type --label 'Client secret' --value 'verify-secret-value'
   bun verify browser click --role button --name 'Register the client'
   bun verify browser snapshot --until-text 'Secret fingerprint'
   bun verify browser click --role button --name 'Connect a Google account'
   bun verify browser snapshot --until-text 'Scopes granted'
   bun verify action advance-clock --minutes 3
   ```

2. Script the model's next turn to set a wake rule for mail from the library's domain and then
   reply, and send the message. No starter rule allows the `gmail.wake_set` call, so it waits on the
   approvals page, under Routine.

   ```bash
   bun verify action script-reply --text 'I will watch for the mail.' --gmail-watch '{"from":"@library.example.org"}' --expect-data '{"replies":2}'
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Watch my Gmail for the library.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Watch my Gmail for the library.' --reply 'I will watch for the mail.'
   bun verify proposals --tool gmail.wake_set --waiting pending --wait-ms 10000
   bun verify browser goto /proposals
   bun verify browser snapshot --until-text 'Approve all routine'
   bun verify judge 'The call of gmail.wake_set sits under the Routine heading.'
   ```

3. Script the turn that the rule's outcome starts, then approve the rule:

   ```bash
   bun verify action script-reply --text 'The rule is set.'
   bun verify browser goto /proposals
   bun verify browser click --role button --name 'Approve all routine'
   bun verify proposals --tool gmail.wake_set --waiting none --wait-ms 10000
   ```

4. Check the rule: one row, for the library's domain, on a Gmail mailbox.

   ```bash
   bun verify db query "select json_extract(match, '$.from') as from_match, mailbox like 'gmail:%' as on_gmail from wake_rules" --expect-data '{"rows":[{"from_match":"[\"@library.example.org\"]","on_gmail":1}]}'
   ```

5. Deliver a mail that no rule matches, and let the account poll. Read the poll's cursor before and
   after, and count only once its `polledAt` has moved forward: a poll that has not committed leaves
   every count at 0 whatever the code does. The loop moves the clock again until it has.

   ```bash
   CURSOR_QUERY="select json_extract(c.value, '\$.polledAt') as polled_at from trigger_sources t, json_each(t.cursor) c where t.source_id = 'gmail'"
   BEFORE=$(bun verify db query "$CURSOR_QUERY" --get 'rows[0].polled_at')
   bun verify action deliver-gmail --from news@school.example.org --subject 'Term dates'
   bun verify action advance-clock --minutes 3
   AFTER=$(bun verify db query "$CURSOR_QUERY" --get 'rows[0].polled_at')
   for _ in 1 2 3 4 5; do
     [[ $AFTER -gt $BEFORE ]] && break
     bun verify action advance-clock --minutes 3
     AFTER=$(bun verify db query "$CURSOR_QUERY" --get 'rows[0].polled_at')
   done
   [[ $AFTER -gt $BEFORE ]]
   bun verify db query "select count(*) as arrivals from records where kind = 'trigger.mail_arrived'" --expect-data '{"rows":[{"arrivals":0}]}'
   bun verify db query "select count(*) as wakes from records where kind = 'trigger.mail_woke'" --expect-data '{"rows":[{"wakes":0}]}'
   ```

6. Script the turn that the wake starts, deliver the library's mail, and let the account poll. The
   last command fails unless the model received a request that holds the subject.

   ```bash
   bun verify action script-reply --text 'I saw the library mail.'
   bun verify action deliver-gmail --from hello@library.example.org --subject 'Your sign-in code'
   bun verify action advance-clock --minutes 3
   bun verify model received --text 'Your sign-in code'
   ```

7. Check the wake:

   ```bash
   bun verify db query "select count(*) as wakes from records where kind = 'trigger.mail_woke'" --expect-data '{"rows":[{"wakes":1}]}'
   bun verify model input --contains 'Your sign-in code'
   ```

## End state

- Step 4: the rule is on the Gmail mailbox of the connection, for the library's domain.
- Step 5: the poll committed, and the mail that no rule matches left no arrival and no wake.
- Step 7: the matching mail woke the conversation once, and the model received its subject.
