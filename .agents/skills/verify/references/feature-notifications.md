# notifications

nixie sends each browser with notices on the words of what waits, one line each. It holds them while
the user looks at nixie and through quiet hours. A due reminder sends its name, and the model can
send a message of its own. The page is `/notices`.

## Sub-features

- turn on: one button for this browser. Signing out ends its notices.
- alert: a push with each card's question, sent once no page has been on screen for 2 minutes. A tap
  opens `/approvals`. Can't be driven: the test build's browser shows no notification, so nobody can
  tap one.
- silent change: after an answer, a push that replaces the text and makes no sound.
- message: `notifications_send` pushes its words at once, with no card. An urgent one passes quiet
  hours.
- reminder: a due reminder pushes its name at once, as the [reminders map](feature-reminders.md)
  says.
- quiet hours: an alert, a reminder's name or a message that isn't urgent waits until they end.
- blocked and unsupported browsers: the page says what to do. Can't be driven: the test build's
  browser always gives its permission.

## How a user reaches it

- Open "Notices" in the main navigation, and press "Turn on notices".

## How to drive it

```wringer
bun verify browser goto /notices
bun verify browser click --role button --name 'Turn on notices'
bun verify browser snapshot --until-text 'Notices are on for this browser.'
```

Then queue a mandate as in the [rules map](feature-rules.md), which raises a card, and move the
clock past the wait:

```wringer
bun verify action advance-clock --minutes 3
bun verify stream read app
```

Read each push in the `push.received` lines of the log. No push reaches the internet: the test build
decrypts it and prints what the browser would read.

To check the silence while the user looks, move the clock by 1 minute first, and check that the log
has no push.

To check quiet hours, fill in "From" and "Until" with hours that include now, press "Save", and
raise another card. Its push comes once you press "Clear" and move the clock again.

To see a silent change, open the card in `/approvals` with the button that holds its question, press
"Reject" twice, and move the clock. The first press shows the note field.

To send a message, queue the call, then send any message in the conversation. Its push comes without
moving the clock:

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"notifications_send","input":{"text":"The greenhouse is open."}}]}' --text 'I sent it to your phone.'
```

To check that signing out ends notices, raise a card, press "Sign out" before you move the clock,
and check that no push comes.

## Gotchas

- Each minute of real time, an open page tells nixie that it is on screen. So a push can wait a
  little longer than the time you moved the clock by. Read the log again before you call it missing.
- The first browser that turns notices on hears nothing of the cards that wait already, so the phone
  doesn't buzz for old cards.
