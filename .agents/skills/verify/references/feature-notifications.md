# notifications

nixie sends each browser with notices on a single notice with one line per waiting card and open
[platform issue](feature-health.md). Alerts wait while the user has nixie on screen. The model can
send a separate message.

## Sub-features

- The user can switch notifications on or off for this browser. Signing out ends its notices.
- alert: a push with each card's question, sent once no page has been on screen for 2 minutes. A tap
  opens `/approvals`. Can't be driven: the test build's browser shows no notification, so nobody can
  tap one.
- platform issue: a push with the issue's text. A tap opens the page that fixes it when everything
  waiting shares that page, and `/approvals` otherwise.
- silent change: after an answer, a push that replaces the text and makes no sound.
- message: on a fresh install, `notifications_send` sends a message without raising a card. An
  urgent message goes through during quiet hours.
- quiet hours: set one daily interval for all devices. Check that nixie shows the saved hours and
  marks unsaved edits. Ordinary messages and non-urgent alerts wait until quiet hours end.
- blocked and unsupported browsers: the page says what to do. Can't be driven: the test build's
  browser always gives its permission.

## How a user reaches it

- On the first visit after sign-in, press "Continue" with or without turning on "Notifications".
- In Tinker, open "This browser" for notifications and microphone access.
- Open "General" or follow "Set quiet hours" from "This browser". Check that the old addresses
  `/permissions` and `/notices` open the corresponding settings.

## How to drive it

Start on a fresh local test build. On the first visit, press "Continue" without turning on either
permission. Then turn on notices for this browser.

```wringer
bun verify browser goto /permissions
bun verify browser click --role switch --name Notifications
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

To check quiet hours, open `/general`. Check that it says "Quiet hours are off."

- Set "From" and "Until" to the same time. Check for "Choose a different end time."
- Set "From" to 22:00 and "Until" to 07:00. Check for "the next day" under "Unsaved changes".
- Press "Save". Wait for "Every day from 22:00 to 07:00 the next day." Reload and check the hours.
- In nixie's time zone, make sure the saved hours cover the next three minutes. Raise a non-urgent
  card. Advance the clock three minutes to go past the two-minute wait for an open browser.
- Read the log. Check that the card has no alert. Press "Clear". Advance the clock three more
  minutes and check for the alert in the log.

To check a silent change, open `/approvals` and press the button with the card's question. Press
"Reject" once to show the note field and again to reject the card. Then move the clock.

To send a message, queue this call, then send any message in the conversation. Expect the push
without moving the clock.

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"notifications_send","input":{"text":"The greenhouse is open."}}]}' --text 'I sent it to your phone.'
```

Raise a card. Open "Session controls" and press "Sign out". Move the clock and check that no push
arrives.

## Gotchas

- Each minute of real time, an open page tells nixie that it is on screen. So a push can wait a
  little longer than the time you moved the clock by. Read the log again before you call it missing.
- The first browser that turns notices on hears nothing of the cards that wait already, so the phone
  doesn't buzz for old cards.
