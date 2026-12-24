# triggers

A trigger starts a task with nobody pressing anything.

## Sub-features

- at: a task starts at one time.
- repeats: a task starts on a schedule.
- quiet: a task starts once the conversation has been quiet.

## How a user reaches it

- Ask in the conversation for work at a time. The model creates the task with its trigger.
- Open "Tasks" in the main navigation to see the next time, and to stop the task.

## How to drive it

Queue the task and the reply for the turn that its report starts. Then send a message as the
[chat map](feature-chat.md) says:

```wringer
bun verify action script-reply --text 'I will write them every hour.' --task '{"name":"Harbour log","brief":"Write down the tides.","reply":"Tides noted.","when":{"on":"time.repeats","match":{"schedule":{"repeat":{"frequency":"hourly"}}}}}'
bun verify action script-reply --text 'The log is in.'
```

Once the model has created the task, move the clock to the task's next time, and read what it did:

```wringer
bun verify browser snapshot --until-text 'I will write them every hour.'
bun verify action advance-to-task --name 'Harbour log'
bun verify browser snapshot --until-text 'The log is in.'
bun verify task --name 'Harbour log'
```

For the other triggers, change `when` in the JSON of `--task`:

- For one time, use `{"on":"time.at","match":{"at":"<time>"}}`, with an ISO 8601 time ahead of
  nixie's clock.
- For a quiet conversation, use
  `{"on":"conversation.quiet","match":{"from":"00:00","to":"23:59","quietMinutes":30}}`.

## Gotchas

- Use `advance-to-task` in place of `advance-clock`, and keep one task waiting at a time, because
  nixie skips a repeating task's start when the clock moves too far past its time.
- Queue the task's replies before any plain reply, because the task takes the first reply that fits
  its turn.
