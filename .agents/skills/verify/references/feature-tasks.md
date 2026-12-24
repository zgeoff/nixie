# tasks

A task works on a brief apart from the conversation, and its report comes into the conversation.

## Sub-features

- tasks-page: `/tasks` lists each open task, with a "Stop" button, and each ended one on request.
- report: a task's report comes into the conversation.
- file-handover: a task sends the user a file. Can't be driven: the model opening that file, because
  no scripted reply opens one.
- fresh-reader: a task starts with no persona. Can't be driven: a read of what it was sent, because
  `model input` reads only the newest request.
- limits: a task run waits at its limit. Can't be driven: no reply uses one up.
- ongoing: a task keeps one thread. Can't be driven: `--task` creates only tasks that start fresh.

## How a user reaches it

- Ask in the conversation for work. The model creates the task.
- Open "Tasks" in the main navigation to see each task, and to stop one.

## How to drive it

Queue the task, which also saves a memory, and the reply for the turn that its report starts. Then
send a message as the [chat map](feature-chat.md) says:

```wringer
bun verify action script-reply --text 'I started the tide tables.' --task '{"name":"Tide tables","brief":"Write down the tides.","reply":"Tides noted.","memory":"The harbour wall floods at spring tides"}'
bun verify action script-reply --text 'The tides are in.'
```

Wait for the last reply, read the task, and find it on its page:

```wringer
bun verify browser snapshot --until-text 'The tides are in.'
bun verify task --name 'Tide tables'
bun verify browser goto /tasks
bun verify browser click --role checkbox --name 'Show tasks that ended'
```

- For a task with no persona, add `"persona":"none"` to the JSON of `--task`.
- To stop a task, create one that waits, as the [triggers map](feature-triggers.md) says. Press
  "Stop" on the tasks page, then "Stop the task".
- To have a task send a file, start the test build with `NIXIE_VERIFY_CODE=1`, which needs Docker.
  Create the hourly task of the [triggers map](feature-triggers.md), and let it run once, because
  its first task run takes the `reply` in the JSON. Then queue these, and move the clock again:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"mkdir -p out && echo high,low > out/tides.csv","send":true}' --text 'The tide table is ready.'
bun verify action script-reply --text 'I have the table.'
bun verify action advance-to-task --name 'Harbour log'
```

## Gotchas

- Run `up --restart` after you stop a task that never ran, because its reply stays in the queue.
- Give each task a new name, because when tasks share a name, `task --name` reads only the one that
  changed last.
