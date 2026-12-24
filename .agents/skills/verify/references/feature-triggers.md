# triggers

A trigger starts a task with nobody pressing anything: at one time, on a schedule, or when the
conversation has been quiet for a while. The user asks for it in words, and the model writes the
trigger into the task it creates.

## Sub-features

- at: the task runs once at a time the user named.
- repeats: the task runs on a schedule, such as 09:00 each day. The tasks page shows the next time
  after each task run.
- quiet: the task runs once the conversation has been quiet for a number of minutes, inside a part
  of the day, and at most once each time that part of the day opens.
- stop: "Stop" on the tasks page ends the task, and its trigger with it.

## How a user reaches it

- Ask in the conversation for work at a time, such as "write the tides down each morning".
- Open "Tasks" in the main navigation to see when a task runs next.

## How to drive it

Queue a task on an hourly schedule, and a reply for the turn that its report starts. Send a message
as the [chat map](feature-chat.md) says, and read the next time on the tasks page:

```wringer
bun verify action script-reply --text 'I will write them every hour.' --task '{"name":"Harbour log","brief":"Write down the tides.","reply":"Tides noted.","when":{"on":"time.repeats","match":{"schedule":{"repeat":{"frequency":"hourly"}}}}}'
bun verify action script-reply --text 'The log is in.'
bun verify browser goto /tasks
bun verify browser snapshot --until-text 'Harbour log'
```

The task is due at each full hour. Move the clock to just after the next one: count the whole
minutes from nixie's clock to the next time on the tasks page, add 1, and pass the sum to
`bun verify action advance-clock --minutes <minutes>`. nixie's clock shows the real time plus the
minutes you moved it since `up`. Then read that the task ran, its report came into the conversation,
and the tasks page shows a later time:

```wringer
bun verify browser goto /
bun verify browser snapshot --until-text 'The log is in.'
bun verify task --name 'Harbour log'
bun verify db query "select state from tasks_runs order by opened_seq desc limit 1"
bun verify browser goto /tasks
bun verify browser snapshot --until-text 'Harbour log'
```

For the other triggers, change `when` in the JSON of `--task`:

- For one time, use `{"on":"time.at","match":{"at":"<time>"}}`, with an ISO 8601 time ahead of
  nixie's clock, and move the clock to just after that time.
- For a quiet conversation, use
  `{"on":"conversation.quiet","match":{"from":"00:00","to":"23:59","quietMinutes":30}}`, and move
  the clock 45 minutes.

## Gotchas

- nixie reads the times of a trigger in UTC on the test build, and the page shows them in the
  browser's own zone.
- Move the clock no further than just after the next full hour, because a longer jump can pass the
  time: nixie skips an hourly time that comes more than 30 minutes late. For a second task run, wait
  for the reply to the first report, queue more replies, and move the clock past the next full hour.
- A message you send resets the quiet time.
- The task's reply waits in the queue until the trigger fires. Queue no plain reply ahead of the
  task's, because the task takes the first reply that fits its turn.
