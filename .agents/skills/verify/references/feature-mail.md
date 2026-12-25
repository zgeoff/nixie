# mail

The assistant has a mailbox of its own. It sends mail from it, reads the mail that arrives, and
hears of an answer to a mail it sent. nixie asks the user before a mail goes to somebody they don't
know. On `local`, a stand-in answers in place of the mail service, so no real mail goes out.

## Sub-features

- connect: the user types the mailbox's address and a token of the mail service on `/mailbox`, and
  confirms with a passkey.
- mailbox: once a mailbox is connected, the page shows its address, with "Replace the token" and
  "Disconnect".
- list: the page lists the mail that arrived, and under "Sent" the mail that went out. Each has its
  person, its subject, its time and "Forget". The page never shows the text of a mail.
- send: a mail to an unknown address puts a card in Approvals, where the user can edit the subject
  and the text, or mark the address known. A mail to a known address goes at once, and one to a
  blocked address never goes.
- reply: an answer to a mail that the assistant sent comes into the conversation and starts a turn.
- wait: any other mail does so only when the assistant waits for it.
- unknown: when the service takes a mail and says nothing, nixie looks for the mail there. When it
  finds none, Approvals asks the user whether it went.
- real-service: a mail at the real service. Can't be driven: it needs a mailbox of the user's.

## How a user reaches it

- Open "Mailbox" in the main navigation.
- Ask in the conversation for a mail to somebody, or to hear when a mail arrives.

## How to drive it

Read the stand-in's address and token, type them on the page, and press "Connect":

```wringer
bun verify mail service
bun verify browser goto /mailbox
bun verify browser type --role textbox --name Address --value nixie@mail.example
bun verify browser type --label 'API token' --value pearTreeOrchardGateLanternQuartz
```

On a new browser, "Connect" first opens "Add a passkey". Press the button of that name there.

Queue a reply that sends a mail, and send a message as the [chat map](feature-chat.md) says. Queue
the reply for the next turn, then answer the card as the [approvals map](feature-approvals.md) says:

```wringer
bun verify action script-reply --tool-uses '[{"name":"mail_send","input":{"to":["sam@example.org"],"subject":"Saturday","text":"Does 10 suit you?"}}]' --text 'The card waits for you.'
bun verify mail service
```

Queue one more reply, and answer the mail as Sam:

```wringer
bun verify action script-reply --text 'Sam says yes.'
bun verify action deliver-mail --from sam@example.org --subject 'Re: Saturday' --text 'Yes, 10 suits me.' --reply
```

To wait for a mail that answers none, queue a reply that sets the wait, and send a message. Then
deliver a mail that matches:

```wringer
bun verify action script-reply --tool-uses '[{"name":"triggers_set","input":{"when":{"on":"mail.arrived","match":{"subject":"invoice"}}}}]' --text 'I will listen.'
bun verify action deliver-mail --from shop@seeds.example --subject 'Your invoice' --html '<p>Pay <a href="https://seeds.example/pay">here</a></p>'
```

To have a send that nobody answers, make the stand-in lose it. Then approve a mail, and move the
clock a few minutes, one at a time:

```wringer
bun verify action answer-sends --as lost-in-silence
bun verify action advance-clock --minutes 1
```

## Gotchas

- nixie asks the service for new mail every 30 seconds, so wait that long before you say that a mail
  did not arrive.
- nixie saves a wrong token too, and sends no request as it does.
- `action reset-data` empties the stand-in too. `answer-sends` stays as you set it, so set it back
  to `taken`.
