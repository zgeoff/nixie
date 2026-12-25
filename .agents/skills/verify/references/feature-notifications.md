# notifications

nixie tells each browser with notices on how many things wait, and never what they are. To a browser
that locks by itself, it says only that there is an update. It stays silent while the user looks at
nixie and through quiet hours. The page is `/notices`.

## Sub-features

- turn on: one button for this browser. Signing out ends its notices.
- alert: a push with a count, sent once no page has been on screen for 2 minutes. A tap opens
  `/approvals`. Can't be driven: the test build's browser shows no notification, so nobody can tap
  one.
- silent change: after an answer, a push that replaces the count and makes no sound.
- quiet hours: an alert waits until they end, then comes if anything still waits.
- hidden count: what a browser that locks by itself reads in place of the number.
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

To see a silent change, press "Reject" on the card in `/approvals`, and move the clock. To see the
hidden count, make the browser lock by itself before you raise a card, as in the
[lock map](feature-lock.md).

To check that signing out ends notices, raise a card, press "Sign out" before you move the clock,
and check that no push comes.

## Gotchas

- Each minute of real time, an open page tells nixie that it is on screen. So a push can wait a
  little longer than the time you moved the clock by. Read the log again before you call it missing.
- The first browser that turns notices on hears nothing of the cards that wait already, so the phone
  doesn't buzz for old cards.
