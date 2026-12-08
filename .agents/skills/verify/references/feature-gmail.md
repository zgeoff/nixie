# gmail

With a connected Google account, the assistant searches, reads and answers its Gmail with the
`gmail` tools, and a new mail can wake the conversation. Each result that holds a mail's words
counts as outside content. A reply takes its recipients from the mail it answers, and a send to a
recipient with no permission waits on a card until the user approves it. The sent mail carries the
action's ID in its `Message-ID`.

## Sub-features

- read: `gmail.search` and `gmail.read` return the mails, marked as outside content.
- held-reply: `gmail.reply` waits on the approvals page under "Routine", in the group
  "Conversation", as "Reply to <recipient> from <account>: "<subject>"". The card has "Send reply",
  "Trust this place to read", "Trust this place to act", "Always allow", "Defer" and "Decline".
- edit: "Edit" on the card opens the textbox "Text". An edit of a mail with an HTML part shows "The
  HTML version of this mail is dropped, and nixie sends your text alone.".
- wake-rule: `gmail.wake_set` waits as a routine proposal. Once approved, the rule's mailbox starts
  with `gmail:`.
- wake: nixie polls Gmail on a clock, and a new mail that a rule matches starts a turn. A mail that
  no rule matches leaves nothing behind.

## How a user reaches it

- Connect a Google account on the connections page, as the `google-connections` map says.
- Ask in the conversation to answer or watch a mail, then answer the card on "Proposals".

## How to drive it

Connect the fake Google account first. Its inbox holds a mail from `reports@example.org` about "Q3
numbers". Read the mails the fake Gmail already sent, in `data.sent`. Queue a reply that answers the
mail, send a message as the `chat` map says, wait for the card, then queue the turn after the
approval:

```wringer
bun verify gmail sent
bun verify action script-reply --text 'The reply waits for your approval.' --gmail-reply '{"query":"numbers","text":"Thanks, I will look at the sheet.","html":"<p>Thanks, I will look at the sheet.</p>"}'
bun verify proposals --tool gmail.reply --waiting pending --wait-ms 10000
bun verify action script-reply --text 'The reply is sent.'
bun verify browser goto /proposals
```

Run `bun verify gmail sent --count <n>`, with n the number of mails the first read listed: a held
reply sends nothing. Expand the entry by its ref, press "Edit", change the text, and press "Send
reply":

```wringer
bun verify browser type --role textbox --name 'Text' --value 'Thanks, I read the sheet and it is fine.'
bun verify browser click --role button --name 'Send reply'
```

Run
`bun verify gmail sent --count <n+1> --to reports@example.org --subject 'Re: Q3 numbers' --text 'Thanks, I read the sheet and it is fine.' --html without`:
one mail went out, with your text and no HTML part.

For a wake, queue `--gmail-watch '{"from":"@library.example.org"}'` and send a message. Queue the
reply for the turn that the approval starts, and approve the routine proposal with "Approve all
routine". Then queue the reply for the wake, deliver a mail and move the clock to the next poll:

```wringer
bun verify action script-reply --text 'Thanks, I have your answer.'
bun verify browser goto /proposals
bun verify browser click --role button --name 'Approve all routine'
bun verify action script-reply --text 'I saw the library mail.'
bun verify action deliver-gmail --from hello@library.example.org --subject 'Your sign-in code'
bun verify action advance-clock --minutes 3
bun verify model received --text 'Your sign-in code'
```

## Gotchas

- nixie polls Gmail only when the clock moves. Run `action advance-clock --minutes 3` once after the
  connection, so the first poll sets its cursor, and again after each delivery.
- A sent reply sets a wake rule on its own thread, so `wake_rules` holds a row with a `thread` match
  beside the one you set.
- `gmail sent` lists every mail since the app started, and checks `--to`, `--subject`, `--text` and
  `--html` against the last one. Pass `--count` from a read taken before the message, so a mail sent
  before the approval, or no new mail, fails the check.
- Queue a reply before each approval: the approval starts a turn, which takes the next queued reply.
