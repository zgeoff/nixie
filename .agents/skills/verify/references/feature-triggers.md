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

The task runs at each full hour. Move the clock to just after the next one with
`bun verify action advance-clock --minutes <minutes>`: count the minutes from nixie's clock to the
next time on the tasks page, and add 1. nixie's clock shows the real time plus the minutes you moved
it since `up`. Then read that the task ran, its report came into the conversation, and the tasks
page shows a later time:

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
  nixie's clock.
- For a quiet conversation, use
  `{"on":"conversation.quiet","match":{"from":"00:00","to":"23:59","quietMinutes":30}}`, and move
  the clock 45 minutes.

## Gotchas

- nixie reads the times of a trigger in UTC on the test build, and the page shows them in the
  browser's own zone.
- A longer jump can pass the time: nixie skips a time that comes more than half the schedule's
  interval late, such as 30 minutes for an hourly task, and the task doesn't run. For a second task
  run, queue more replies and move the clock 60 minutes more.
- A message you send resets the quiet time.
- The task's reply waits in the queue until the trigger fires. Queue no plain reply ahead of the
  task's, because the task takes the first reply that fits its turn.
