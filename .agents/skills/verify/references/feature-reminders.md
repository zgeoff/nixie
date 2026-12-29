# reminders

The model sets a reminder for one time or on a schedule. When a time comes, nixie puts the
reminder's note and name into the conversation, and the model reads them in a turn of its own. The
user sees the reminders that wait on the reminders page, and can cancel or forget one there.

## Sub-features

- reminders-page: `/reminders` lists each reminder that waits, the one set last first, with its
  name, its note, its time in words, its next time and the last 3 times it came. With none, it says
  "No reminder waits."
- came: a one-time reminder stays on the page for a day after it came, and says so.
- due: the conversation shows the note and the name after "nixie · reminders", with the time it was
  set for, and how late it came when that is over a minute. nixie also sends the name to each
  browser with notices on.
- change: the model edits a reminder, or skips or snoozes the next time of a repeat. The page has no
  button for these.
- cancel: "Cancel" cancels at the first press. The reminder leaves the page and never comes.
- forget: "Forget" asks first, then erases the name and the note.

## How a user reaches it

- Ask in the conversation to be reminded of something, once or again and again.
- Open "Reminders" in the main navigation.

## How to drive it

Queue a reply that sets a reminder, and send a message as the [chat map](feature-chat.md) says. Give
`inMinutes` for one time, or `schedule` for a repeat. Then read the page, and the reminder's short
ID in the list of short IDs:

```wringer
bun verify action script-reply --reminder '{"name":"Bees","note":"Check the bees","schedule":{"repeat":{"frequency":"weekly","byDay":["tue"],"at":["19:00"]}}}' --text 'I will remind you.'
bun verify browser goto /reminders
bun verify browser snapshot --until-text 'Check the bees'
bun verify db query "select short_id from events_short_ids where subject_type = 'reminders.reminder'"
```

Set the reminder to repeat every two minutes with `"repeat":{"frequency":"minutely","interval":2}`
in the schedule. Open "Reminders" and read the next time after each occurrence. Cancel the reminder
when you finish so it doesn't trigger during later checks.

Change it by that ID. After you queue each reply, send a message for it to answer. For the snooze,
read the next time on the page. Pick a time after it and before the one that follows, and give the
minutes from now to the time you picked:

```wringer
bun verify action script-reply --edit-reminder '{"reminderID":"rem_4k2p","note":"Feed the bees"}' --text 'I changed it.'
bun verify action script-reply --skip-reminder rem_4k2p --text 'I skipped one.'
bun verify action script-reply --snooze-reminder '{"reminderID":"rem_4k2p","inMinutes":12000}' --text 'I moved it.'
```

To see one arrive, queue the reply for the turn that the reminder starts, then move the clock past
the reminder's time. Add `--off` to keep nixie off while the clock moves, so the reminder comes
late, once. For a reminder set with `"inMinutes":30`, these commands bring it 30 minutes late:

```wringer
bun verify action script-reply --text 'Time to look at the bees.'
bun verify action advance-clock --minutes 60 --off
bun verify browser goto /
bun verify browser snapshot --until-text 'Time to look at the bees.'
```

Before you move the clock, [turn on notices](feature-notifications.md). After the reminder arrives,
run `bun verify stream read app` and look for the reminder's name in a `push.received` line.

## Gotchas

- A reminder is due on nixie's clock, which each `advance-clock` moves ahead of the real time. One
  call takes a day at most, so a weekly repeat can take 7 calls.
- nixie reads a schedule's times in the user's zone, which it takes from the browser.
- To forget the message that a reminder put into the conversation, press its own "Forget", as the
  [chat map](feature-chat.md) says. You can still read a delivered message after you forget the
  reminder.
