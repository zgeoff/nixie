# notifications

nixie tells each browser that the user turned on how many things wait, and never what they are. To a
browser that locks by itself, it says only that there is an update. It stays silent while the user
looks at nixie and through quiet hours. The page is `/notifications`.

## Sub-features

- turn on and off: one button for this browser.
- alert: a push with a count, once no page was on screen for the wait that the page sets. A tap
  opens the page where the things wait. Can't be driven: the test build's browser shows no
  notification, so nobody can tap one.
- silent change: after an answer, a push that replaces the count and makes no sound.
- quiet hours: an alert waits until they end.
- hidden count: what a browser that locks by itself reads in place of the number.
- blocked and unsupported browsers: the page says what to do. Can't be driven: the test build's
  browser always gives its permission.

## How a user reaches it

- Open "Notifications" in the main navigation, and press "Turn on".

## How to drive it

```wringer
bun verify browser goto /notifications
bun verify browser click --role button --name 'Turn on'
bun verify browser snapshot --until-text 'Notifications are on for this browser.'
```

Then raise a card, as the [rules map](feature-rules.md) does with a mandate, and move the clock past
the wait:

```wringer
bun verify action advance-clock --minutes 3
bun verify stream read app
```

Read each push in the `push.received` lines of the log. No push reaches the internet: the test build
decrypts it and prints what the browser would read.

To check the silence while the user looks, move the clock by 1 minute first, and read that the log
has no push. To check quiet hours, fill in "From" and "Until" with hours that hold now, press "Save"
in that form by its ref, and raise another card. Its push comes once you press "Clear" and move the
clock again.

To see a silent change, press "Reject" on the card in `/approvals`, and move the clock. To see the
hidden count, make the browser lock by itself before you raise a card, as the
[lock map](feature-lock.md) says.

## Gotchas

- An open page tells nixie each minute that it is on screen, in real time. So a push can wait a
  little longer than the clock you moved. Read the log again before you call it missing.
- The first browser that turns notifications on hears nothing of the cards that wait already, so the
  phone doesn't buzz for old cards.
