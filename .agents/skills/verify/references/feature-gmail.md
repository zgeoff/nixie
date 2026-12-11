# gmail

With a connected Google account, the assistant searches, reads and answers its Gmail with the
`gmail` tools, and a new mail can wake the conversation. A reply takes its recipients from the mail
it answers, and a send to a recipient with no permission waits on a card until the user approves it.

## Sub-features

- read: `gmail.search` and `gmail.read` return the mails, marked as outside content.
- held-reply: `gmail.reply` waits on the approvals page as a reply card, with the recipient, the
  account and the subject, and sends nothing until the user answers.
- edit: "Edit" on the card opens the textbox "Text". Once you change the text of a mail with an HTML
  version, a status under it says the HTML version is dropped and nixie sends your text alone.
- wake-rule: `gmail.wake_set` waits as a routine proposal. Once approved, the rule watches the
  account's mail.
- wake: nixie polls Gmail, and a new mail that a rule matches starts a turn. A mail that no rule
  matches leaves nothing behind.

## How a user reaches it

- Connect a Google account, as the [google-connections map](feature-google-connections.md) says.
- Ask in the conversation to answer or watch a mail, then answer the card on "Proposals".

## How to drive it

Connect the account first, with `bun verify action connect-google`. Gmail needs no start variable:
`NIXIE_VERIFY_MAIL=1` turns on the assistant's own mailbox, which the [mail map](feature-mail.md)
covers. The inbox holds a mail from `reports@example.org` about "Q3 numbers". Queue a reply that
answers the mail, send a message as the [chat map](feature-chat.md) says, wait for the card, then
queue the turn after the approval:

```wringer
bun verify action script-reply --text 'The reply waits for your approval.' --gmail-reply '{"query":"numbers","text":"Thanks, I will look at the sheet.","html":"<p>Thanks, I will look at the sheet.</p>"}'
bun verify proposals --tool gmail.reply
bun verify gmail sent
bun verify action script-reply --text 'The reply is sent.'
bun verify browser goto /proposals
```

The held call is in `data.proposals`, and `data.sent` holds no reply to "Q3 numbers". Expand the
entry, press "Edit", change the text, press "Send reply", and read the sent mails again:

```wringer
bun verify browser type --role textbox --name 'Text' --value 'Thanks, I read the sheet and it is fine.'
bun verify browser click --role button --name 'Send reply'
bun verify gmail sent
```

Now `data.sent` holds the reply to "Q3 numbers", with your edited text and no HTML part.

For a wake, queue `--gmail-watch '{"from":"@library.example.org"}'` and send a message. Queue the
reply for the turn that the approval starts, and approve the routine proposal with "Approve all
routine". Then queue the reply for the wake, deliver a mail whose subject no earlier check used, and
move the clock to the next poll:

```wringer
bun verify action script-reply --text 'Thanks, I have your answer.'
bun verify browser goto /proposals
bun verify browser click --role button --name 'Approve all routine'
bun verify action script-reply --text 'I saw the library mail.'
bun verify action deliver-gmail --from hello@library.example.org --subject 'Your sign-in code'
bun verify action advance-clock --minutes 3
bun verify model received --text 'Your sign-in code'
```

The model got the mail once `model received` with that subject reads more than 0 requests. Read it
again after a few seconds before you judge it, because the wake's turn can come after the poll.

## Gotchas

- Run `action advance-clock --minutes 3` once after the connection, so the first poll sets its
  cursor, and again after each delivery.
- A sent reply sets a wake rule on its own thread, so `wake_rules` holds a row for that thread
  beside the one you set.
- `gmail sent` lists every mail since the app started, so find your reply by its subject.
- "Approve all routine" approves every routine card on the page, including those other checks left,
  such as a held `computer.run`. Drive the wake on a new run, or answer the leftover cards first.
