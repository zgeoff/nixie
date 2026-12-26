# google

The user connects a Google account on the "Google" page, `/google`. The assistant then works in that
account's Gmail, Calendar and Drive. `local` stands in for Google, with the invented accounts
`fern@example.org` and `moss@example.org`.

## Sub-features

- client: the user saves the ID and the secret of a client from their own Google project. Until
  then, the page lists the steps to make one.
- connect: the user leaves for Google's page, allows an account there and comes back. The page lists
  the account with its state and its permissions. When the user cancels on Google's page, nixie says
  that it is not signed in.
- sign-in-again: the user signs in again to an account in the list. nixie refuses another account.
- off: the assistant has no Google tools while the only account is off. "Turn on" needs no new
  sign-in.
- forget: "Forget" opens a question, and "Forget for good" erases the account. The page then says
  under "Forgotten accounts" whether Google ended the sign-in.
- answer-mail: a reply to somebody the user doesn't know waits on a card with the whole mail. "Edit"
  changes its text. An edited mail goes without its HTML, and the card hides the line "As HTML"
  while the text differs and after the user approves. To bring the line back, the user puts the old
  text back or presses "Cancel edit".
- wait-for-mail: the assistant waits for a sender, and a mail from that sender starts a turn. Other
  mail stays silent.
- calendar: an event with a guest whom the user doesn't know waits on a card, and Google mails the
  guest. An event with no guest needs no card.
- files: the assistant makes a file in Drive with no card.
- missing-permission: the page names a permission that the user left out, and the tools that need
  it. Can't be driven: the stand-in's page has no permissions to untick.
- ended-sign-in: nixie tells the user on the page, and the assistant, that Google ended a sign-in.
  Can't be driven: no command ends one.
- answer-wakes: an answer to a mail that the assistant sent starts a turn. Can't be driven:
  `deliver-gmail` starts a new mail thread each time.

## How a user reaches it

- Open "Google" in the main navigation to connect an account, turn it off or forget it.
- Ask in the conversation for something in Gmail, Calendar or Drive.

## How to drive it

Connect an account first. `connect-google` presses what the user presses, from saving a client to
"Allow" on Google's page:

```wringer
bun verify action connect-google --account fern@example.org
```

To cancel a sign-in, press "Connect a Google account" yourself, then "Cancel" on Google's page.
Press "Sign in again", "Turn off", "Turn on" and "Forget" on the "Google" page. Leave the account on
for the rest of this section.

Queue one of these replies, and send a message as the [chat map](feature-chat.md) says. For
`--gmail-reply`, deliver a mail first, because the model searches the mail and answers the newest
that it finds:

```wringer
bun verify action deliver-gmail --from heron@marsh.example --subject 'The tide' --text 'When do we meet?'
bun verify action script-reply --gmail-reply '{"query":"from:heron@marsh.example","text":"I will be there at six."}' --text 'The answer waits for you.'
bun verify action script-reply --calendar-create '{"title":"Seed fair","start":"2027-01-06T09:00:00Z","end":"2027-01-06T10:00:00Z","guests":["otter@marsh.example"]}' --text 'The invitation waits for you.'
bun verify action script-reply --drive-create '{"name":"Tide table","text":"High water is at six."}' --text 'The table is in Drive.'
```

Add `html` to `--gmail-reply` for a mail with HTML too. Leave `guests` out of `--calendar-create`
for an event with no card. Answer a card as the [approvals map](feature-approvals.md) says. Then
read what reached Google:

```wringer
bun verify gmail sent
bun verify calendar written
bun verify drive files
```

To see a mail start a turn, queue a reply that waits for a sender, and send a message:

```wringer
bun verify action script-reply --gmail-watch '{"from":"bittern@marsh.example"}' --text 'I will tell you.'
```

Once the page shows that reply, deliver a mail from the sender. Queue the reply for the turn that
the mail starts, and move the clock past nixie's next look for new mail:

```wringer
bun verify action deliver-gmail --from bittern@marsh.example --subject 'The reeds' --text 'The reeds are cut.'
bun verify action script-reply --text 'The bittern wrote about the reeds.'
bun verify action advance-clock --minutes 3
```

## Gotchas

- Keep only one account connected when you queue a Google reply. The scripted calls name no account,
  so nixie refuses them when two could fit.
- Run `up --restart` to empty the stand-in's mail, events and files. `action reset-data` leaves them
  as they are.
- Leave the links to Google's console on the page alone. The browser blocks every address of
  `google.com` but the sign-in page, which the stand-in answers.
- On `preview`, Google has no stand-in, so check this feature on `local`.
