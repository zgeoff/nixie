# reminders

The model sets a reminder for a time the user named. When the time comes, nixie puts the reminder's
words into the conversation, and the model reads them in a turn of its own. The user sees each
reminder that waits on the reminders page, and can cancel it there.

## Sub-features

- reminders-page: `/reminders` lists each reminder that waits, with its words, when it is due and a
  "Cancel" button. With none, it says "No reminder waits."
- ended: "Show delivered and cancelled reminders" adds the others.
- due: the conversation shows the reminder's words after "nixie · reminders", with the time it was
  set for.
- reschedule: the model can move a reminder that still waits to another time. Can't be driven: no
  flag of `script-reply` calls `reminders_reschedule`, and the page has no button for it.
- cancel: a cancelled reminder leaves the list and never comes due.

## How a user reaches it

- Ask in the conversation to be reminded of something at a time.
- Open "Reminders" in the main navigation.

## How to drive it

Queue a reply that sets a reminder due in 30 minutes, and send a message as the
[chat map](feature-chat.md) says. Then read the page and the stored reminder:

```wringer
bun verify action script-reply --reminder '{"text":"Check the bees","inMinutes":30}' --text 'I will remind you.'
bun verify browser goto /reminders
bun verify browser snapshot --until-text 'Check the bees'
bun verify db query "select * from reminders_items"
```

Queue the reply for the turn that the reminder starts, move the clock past its time, and read the
conversation:

```wringer
bun verify action script-reply --text 'Time to look at the bees.'
bun verify action advance-clock --minutes 31
bun verify browser goto /
bun verify browser snapshot --until-text 'Time to look at the bees.'
```

To cancel one, set another reminder, press "Cancel" on the page, then "Cancel the reminder". Then
move the clock past its time, and read that the conversation holds no new message.

## Gotchas

- A reminder is due on nixie's clock, which each `advance-clock` moves ahead of the real time.
- Forget the message that a reminder put into the conversation as the [chat map](feature-chat.md)
  says. The reminders page has no forget.
