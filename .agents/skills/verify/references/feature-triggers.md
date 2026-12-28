# triggers

A trigger starts a task with nobody pressing anything.

## Sub-features

- at: a task starts at one time.
- repeats: a task starts on a schedule.
- quiet: a task starts once the conversation has been quiet.

## How a user reaches it

- Ask in the conversation for work at a time. The model creates the task with its trigger.
- Open "Tasks" in the main navigation to see the next time, and to stop the task.
- Press "Undo" on the conversation's line for what was scheduled.

## How to drive it

Queue the task with the reply of its first task run. Then send a message as the
[chat map](feature-chat.md) says:

```wringer
bun verify action script-reply --text 'I will write them every hour.' --task '{"name":"Harbour log","brief":"Write down the tides.","reply":"Tides noted.","actions":[],"when":{"on":"time.repeats","match":{"schedule":{"repeat":{"frequency":"hourly"}}}}}'
```

Once the model has created the task, move the clock to the task's next start. Follow the link in the
conversation to read the report on the task's page.

```wringer
bun verify browser snapshot --until-text 'I will write them every hour.'
bun verify action advance-to-task --name 'Harbour log'
bun verify browser snapshot --until-text 'Received a message from the task “Harbour log”'
bun verify browser click --role link --name 'Received a message from the task “Harbour log”'
bun verify browser snapshot --until-text 'Tides noted.'
bun verify task --name 'Harbour log'
```

The report doesn't start a turn in the conversation. Find the task run and its due time on the
task's page and under "Past runs".

For the other triggers, change `when` in the JSON of `--task`:

- For one time, use `{"on":"time.at","match":{"at":"<time>"}}`, with an ISO 8601 time ahead of
  nixie's clock, because nixie refuses a time that has passed.
- For a quiet conversation, use
  `{"on":"conversation.quiet","match":{"from":"00:00","to":"23:59","quietMinutes":30}}`, and put
  `"conversation.quiet"` in `actions`.

## Gotchas

- Use `advance-to-task` in place of `advance-clock`, and keep one task waiting at a time, because
  nixie skips a repeating task's start when the clock moves too far past its time.
- Queue the task's replies before any plain reply, because the task takes the first reply that fits
  its turn.
