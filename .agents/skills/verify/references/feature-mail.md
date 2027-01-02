# mail

The assistant has a mailbox of its own. It sends mail from it, reads the mail that arrives, and
hears of an answer to a mail it sent. nixie asks the user before a mail goes to somebody they don't
know. On `local`, a stand-in answers in place of the mail service, so no real mail goes out.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- connect: the user types the mailbox's address and a token of the mail service on
  `/mailbox-settings`, and confirms with a passkey. The page then shows the address, with
  "Disconnect".
- list: switch between "Received" and "Sent". Search by subject or message, then try "Unread only"
  on received mail. You can see the subject, address, time and delivery state. To erase a message,
  open its actions and choose "Forget". Check the confirmation and press "Keep".
- send: a mail to an unknown address waits on a card, which shows each file with its size. The user
  can edit the subject and the text, or mark the address known. A mail to a known address goes at
  once, and one to a blocked address never goes.
- reply: an answer to a mail that the assistant sent starts a turn of the conversation.
- wait: any other mail starts a turn only when the assistant waits for it.
- attachment: the assistant saves a file from a mail, and can send it on.
- unsure: when the service never answers a send, nixie looks for the mail there. When it finds none,
  "Did it happen?" in Approvals asks the user.
- disconnect: the assistant loses its mail tools, and the page keeps its list of mail.
- real-service: a mail through the real service. Can't be driven: it needs a mailbox of the user's.
  On `prod`, you can only check the log for reads of the assistant's mailbox.

## How a user reaches it

- Open "Mailbox settings" in Tinker to connect or disconnect a mailbox.
- Open "Mailbox" in Stuff to read mail.
- Ask in the conversation for a mail to somebody, or to hear when a mail arrives.

## How to drive it

Drive this map on `local` alone, because on `preview` nixie would ask the real mail service. Only
[the last section](#the-mailbox-of-a-deployed-nixie) runs on `prod`.

Read the stand-in's address and token with `bun verify mail service`, and connect the mailbox with
them. The values below are the ones that it prints. On a browser with no passkey, a dialog then
opens, so press its button too:

```wringer
bun verify browser goto /mailbox-settings
bun verify browser type --role textbox --name Address --value nixie@mail.example
bun verify browser type --label 'API token' --value pearTreeOrchardGateLanternQuartz
bun verify browser click --role button --name Connect
bun verify browser click --role button --name 'Add a passkey'
```

Queue a reply that sends a mail, and send a message as the [chat map](feature-chat.md) says. Then
queue the reply for the turn that your answer starts, and answer the card as the
[approvals map](feature-approvals.md) says. Read each mail that went, and how often, with
`mail service`:

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"mail_send","input":{"to":["sam@example.org"],"subject":"Saturday","text":"Does 10 suit you?"}}]}' --text 'The card waits for you.'
bun verify mail service
```

Queue one more reply, and answer the newest mail as Sam:

```wringer
bun verify action script-reply --text 'Sam says yes.'
bun verify action deliver-mail --from sam@example.org --subject 'Re: Saturday' --text 'Yes, 10 suits me.' --reply
bun verify browser snapshot --until-text 'Sam says yes.' --wait-ms 40000
```

To wait for a mail that isn't an answer, queue a reply that sets the wait, and send a message. Queue
the next reply, then deliver a mail that matches:

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"triggers_set","input":{"when":{"on":"mail.arrived","match":{"subject":"invoice"}}}}]}' --text 'I will listen.'
bun verify action deliver-mail --from shop@seeds.example --subject 'Your invoice' --html '<p>Pay <a href="https://seeds.example/pay">here</a></p>' --attachment '{"name":"invoice.csv","words":"item,price"}'
```

To read a mail or save its file, queue calls to `mail_read` and `mail_save_attachment` with the
mail's ID as `mailID`. Read that ID in the message that woke the turn, with
`bun verify model input`.

To drive a send that the service never answers, make the stand-in lose it, and have the assistant
write to a known address:

```wringer
bun verify action answer-sends --as lost-in-silence
```

Then move the clock on by one minute, three times. nixie gives up on the send, looks for the mail
and asks the user one after the other, and each step needs a minute of its own. Open `/approvals`
for the question. At the end, have the stand-in take mail again:

```wringer
bun verify action advance-clock --minutes 1
bun verify action answer-sends --as taken
```

### The mailbox of a deployed nixie

After a release that touches mail, check the mailbox log for failures. Follow the
[prod check](prod-check.md) to set up the `prod` target. Ask the user to email the assistant and
tell you when they sent the message. Wait 60 seconds from that time. Set `--since` to the time the
user sent the message.

```wringer
bun verify prod mail --since 2027-03-09T04:30:00Z
```

Use an `info` or `debug` log from the container's start. Without a mailbox health entry, the command
reports `no health`. To pass, the last logged mailbox status must be `running`, with no read failure
logged since the time you set with `--since`. If the polling worker failed earlier, the log must
show that it recovered.

nixie logs health changes, so the last status can predate the check. Even after 60 seconds, you
can't tell from a pass whether a poll succeeded or the message arrived during the wait.

When it fails, report its message. When `mail.host_read_failed` is in the message, ask the user to
look up the `reason` of that line. Don't read it yourself, because a reason can quote a mail.

## Gotchas

- nixie asks the service for new mail every 30 seconds, so wait that long before you say that a mail
  did not arrive.
- nixie accepts a wrong token and shows no error, because it sends no request while it connects.
- `answer-sends` holds until you set it again, or until `action reset-data`, which empties the
  stand-in's mailbox too.
