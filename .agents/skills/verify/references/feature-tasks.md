# tasks

The model can create a task, which works on a brief apart from the conversation, on a thread of its
own. A task runs once now, or each time its trigger fires. The user sees each task on the tasks
page, and can stop it there. When a task finishes, its report comes into the conversation.

## Sub-features

- tasks-page: `/tasks` lists each open task with its name, when it was created, its state, its next
  time when it has one, and a "Stop" button. "Show tasks that ended" adds the others.
- report: the conversation shows the task's report after "nixie · tasks", and the model reads it in
  a turn of its own.
- file-handover: a task sends the user a file, and names the file's ID in its report so that the
  model can open the file in the conversation. You can drive the send. Can't be driven: the ID in
  the report, because you queue the report's text before the file has an ID, and the model opening
  the file, because no scripted reply opens one.
- stop: "Stop" ends the task, and withdraws a question the task asked that waits for an answer.
- task-memory: a task can save a memory, as the conversation does.
- fresh-reader: a task can start with none of the user's persona. Can't be seen: `model input` reads
  only the newest request, and the turn of the task's report replaces it.
- limits: a task run that reaches its turn or dollar limit waits for the user to raise it. Can't be
  driven: no reply uses up a limit.
- missed-start: an ongoing task keeps one thread, and a message wakes it between task runs. When its
  only start time comes while the task is paused or at its limit, the conversation shows a message
  about the missed start after "nixie · tasks". The tasks page shows the problem until a message or
  a raised limit wakes the task, or the task gets a new time. Can't be driven: `--task` creates only
  tasks that start fresh each time, "Pause nixie" pauses all of nixie, which makes the time wait,
  and no reply uses up a limit.

## How a user reaches it

- Ask in the conversation for work that a task does. The model creates it.
- Open "Tasks" in the main navigation.
- A task with a trigger starts with no press, as the [triggers map](feature-triggers.md) says.

## How to drive it

Queue the replies for a model that creates a task and for the task's first turn, which also saves a
memory. Then queue the reply for the turn that the task's report starts:

```wringer
bun verify action script-reply --text 'I started the tide tables.' --task '{"name":"Tide tables","brief":"Write down the tides.","reply":"Tides noted.","memory":"The harbour wall floods at spring tides"}'
bun verify action script-reply --text 'The tides are in.'
```

Send a message as the [chat map](feature-chat.md) says, wait for the last reply, and read the task
and its report:

```wringer
bun verify browser snapshot --until-text 'The tides are in.'
bun verify task --name 'Tide tables'
bun verify browser goto /tasks
bun verify browser click --role checkbox --name 'Show tasks that ended'
bun verify browser snapshot --until-text 'Tide tables'
```

To stop a task, create one that waits for a time, as the [triggers map](feature-triggers.md) says.
Press "Stop" on the tasks page, then "Stop the task", and read the task's state and last record in
`data.task`:

```wringer
bun verify task --name 'Harbour log'
```

To see a task send a file, start the test build with `NIXIE_VERIFY_CODE=1`, which needs Docker.
Create the hourly task of the [triggers map](feature-triggers.md), and move the clock to just after
the next full hour, as that map says. That first task run takes the `reply` in the JSON of `--task`.
Wait for the reply to its report. For the second task run, queue a program that writes a file and
sends it, then the reply for the turn that the report starts:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"mkdir -p out && echo high,low > out/tides.csv","send":true}' --text 'The tide table is ready.'
bun verify action script-reply --text 'I have the table.'
```

Move the clock to just after the next full hour again, because nixie skips an hourly time that comes
more than 30 minutes late. Check that the file came into the conversation, and that it is open to
the thread `conversation` as well as the task's own:

```wringer
bun verify browser goto /
bun verify browser snapshot --until-text 'I have the table.'
bun verify db query "select file_id, thread_id from files_opens"
```

To start a task with no persona, add `"persona":"none"` to the JSON of `--task`. Read that the task
ran, and name what it was sent in `--not-reached`.

## Gotchas

- A task you stop before it starts leaves its reply in the queue, and the next task takes it. Run
  `up --restart` after you stop one.
- A task's first turn can take a plain reply that you queued for the conversation, when that reply
  stands before the task's own. Queue the task's replies first.
- `task --name` reads the task with the name that changed last, which can be an earlier one. Use a
  new name, or run `up --restart`.
- nixie erases a task run's transcript after the run ends, or after the task ends when the task is
  ongoing. The transcript's messages are then gone from the tables.
