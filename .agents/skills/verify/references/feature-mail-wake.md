# mail-wake

Contents: [Journey](#journey), [End state](#end-state).

The assistant has a mailbox of its own. A mail wakes the conversation only when a wake rule that the
model set matches it, and the model reads the mail with its mail tools. Each tool result that holds
a mail's sender, subject or text counts as outside content, and the model reads its links by number.

Run this journey on `local` only, on an `up` of its own:

- On `local`, `NIXIE_VERIFY_MAIL=1 bun verify up` runs a test build of nixie with a scripted model
  and a mailbox on a host in memory. `bun verify action deliver-mail` puts mail in that mailbox.
- On `preview`, skip this journey, and list the feature as not verified there in your reply.

Before you start, run `NIXIE_VERIFY_MAIL=1 bun verify up --restart` and `bun verify doctor`. Run
this journey once per `up`, because the counts in steps 4 and 6 start from an empty mailbox.

## Journey

1. Record every later command of this journey under this feature, and sign the browser in. Then
   script the model's next turn: it sets a wake rule for mail from the library's domain, then
   replies.

   ```bash
   bun verify use --feature mail-wake
   bun verify sign-in
   bun verify action script-reply --text 'I will watch for the mail.' --mail-watch '{"from":"@library.example.org"}' --expect-data '{"replies":2}'
   ```

2. Send the message:

   ```bash
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Watch for a mail from the library.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Watch for a mail from the library.' --reply 'I will watch for the mail.'
   ```

3. Check the rule. It stores the address in a list.

   ```bash
   bun verify db query "select json_extract(match, '$.from') as from_match, window_ms from wake_rules" --expect-data '{"rows":[{"from_match":"[\"@library.example.org\"]","window_ms":60000}]}'
   ```

4. Deliver a mail that no rule matches, and check that it wakes nothing. The mail takes up to a
   second to reach the mailbox, so the first query waits for it.

   ```bash
   bun verify action deliver-mail --from news@school.example.org --subject 'Term dates' --text 'Term starts on Monday.'
   bun verify db query "select count(*) as stored from mail_messages" --wait-ms 10000 --expect-data '{"rows":[{"stored":1}]}'
   bun verify db query "select count(*) as wakes from records where kind = 'trigger.mail_woke'" --expect-data '{"rows":[{"wakes":0}]}'
   ```

5. Script the turn that the next wake starts: the model lists the unread mail from the library,
   opens the newest, then replies. Then deliver the library's reset mail, which holds its link in an
   HTML body, and wait for the model to receive the opened mail.

   ```bash
   bun verify action script-reply --text 'I read the sign-in mail.' --mail-read '{"from":"@library.example.org"}' --expect-data '{"replies":3}'
   bun verify action deliver-mail --from hello@library.example.org --subject 'Reset your password' --text '' --html '<p>Tap <a href="https://library.example.org/reset?token=t0k3n">Reset password</a>.</p>'
   bun verify model received --text 'library.example.org/reset'
   ```

6. Check the wake and the outside content. The model's input holds the link in the text of the
   opened mail as a numbered tag, and never the URL with its token. `web_fetch_links` holds the full
   URL, which `web.fetch` opens by that number. The first mail is still unread, and the second is
   read.

   ```bash
   bun verify model input --contains 'Tap Reset password [L1 · library.example.org/reset].' --lacks 't0k3n'
   bun verify db query "select number, url from web_fetch_links" --expect-data '{"rows":[{"number":1,"url":"https://library.example.org/reset?token=t0k3n"}]}'
   bun verify db query "select count(*) as wakes from records where kind = 'trigger.mail_woke'" --expect-data '{"rows":[{"wakes":1}]}'
   bun verify db query "select content_source from records where kind = 'tool_result' order by sequence desc limit 2" --expect-data '{"rows":[{"content_source":"untrusted"},{"content_source":"untrusted"}]}'
   bun verify db query "select direction, unread from mail_messages order by received_at" --expect-data '{"rows":[{"direction":"in","unread":1},{"direction":"in","unread":0}]}'
   ```

## End state

- Step 3: the wake rule holds the library's domain, with a window of 1 minute.
- Step 4: the mail that no rule matches is stored and unread, and wakes nothing.
- Step 6: the matching mail woke the conversation once, the model read it with its link as a
  numbered ID, and the results that held the mail are marked untrusted.
