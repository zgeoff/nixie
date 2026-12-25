# tasks

A task works on a brief apart from the conversation, and its report comes into the conversation. The
user can read, message, change, limit and stop it on its own page.

## Sub-features

- tasks-page: `/tasks` lists each open task with its state, what it waits for and its last report,
  and sets the limits of every task.
- task-page: the page of one task has its brief, its runs, what it read and said, and a box to write
  to it. "Waiting for its next start" lists what a one-off was sent between its starts. "Change"
  opens a form.
- past-runs: `/tasks/ended` lists the runs that ended, and the start times that came late or were
  skipped.
- report: a task's report comes into the conversation. The report of a task that a time started
  waits there for the user's next message.
- card: one card asks for all that a task on a trigger, or an ongoing one, may do without asking
  again. Its starts wait for the answer. After a no, "Show me the card again" on its page opens the
  card once more.
- waiting-change: a change that gives a task more waits for a yes on a card, and the task goes on as
  it was until then.
- starting: a task starts another task, reads its report and goes on. The other's page says "Started
  by" with a link.
- asking: a task asks another task, waits, and goes on with the answer, which can be a message or
  the last words of the other's run. Its page marks a message that did not wake its reader.
- limits: a task run holds at its limit until the user raises the limit.
- ongoing: a task that keeps one thread, and rests until a message comes.
- notices: the conversation has a line for each task that the assistant scheduled, changed or
  removed, with "Undo".
- file-handover: a task sends the user a file. Can't be driven: the model opening that file, because
  no scripted reply opens one.
- fresh-reader: a task starts with no persona. Can't be driven: a read of what it was sent, because
  `model input` reads only the newest request.
- interrupt: "Interrupt" ends the turn that works. Can't be driven: the scripted model answers
  before the button can be pressed.
- restored: a list of the tasks that a restore cut off. Can't be driven: no command restores a
  backup.

## How a user reaches it

- Ask in the conversation for work. The model creates the task.
- Open "Tasks" in the main navigation, then press a task's name for its page, or "Past runs".
- Press the name of a task in a line of the conversation. The name beside a message from a task
  opens the task's page at that message, or at the newest one when an older start sent it.

## How to drive it

Queue a reply that creates two tasks, an ongoing one and an hourly one with a limit of 2 turns. Then
send a message as the [chat map](feature-chat.md) says:

```wringer
bun verify action script-reply --text 'Both are set.' --calls '[{"name":"tasks_create","input":{"name":"Moon tables","brief":"Know the phases of the moon.","ongoing":true,"actions":[]}},{"name":"tasks_create","input":{"name":"Quay log","brief":"Ask for the phase of the moon, and write it down.","actions":[],"limits":{"turns":2},"when":{"on":"time.repeats","match":{"schedule":{"repeat":{"frequency":"hourly"}}}}}}]'
```

A task writes to another by its ID, so read both IDs from `data.task.taskID`:

```wringer
bun verify task --name 'Moon tables'
bun verify task --name 'Quay log'
```

Queue what each task does with `--as` and the task's name. For the question, use `--as 'Quay log'`
with
`--calls '[{"name":"tasks_message","input":{"to":"<Moon tables ID>","text":"Which phase?","asks":true}}]'`.
For the answer, use `--as 'Moon tables'` with a `tasks_message` to the ID of "Quay log". Give each a
`--text` too. Then queue the last reply, and move the clock to the hour:

```wringer
bun verify action script-reply --as 'Quay log' --text 'The moon is full.'
bun verify action advance-to-task --name 'Quay log'
bun verify browser goto /tasks
bun verify browser snapshot --until-text 'paused at its limit'
```

Type a higher number into "New limit of turns", and press "Raise and go on". The task then reads the
answer and reports.

For the card, queue a task that names a tool, send a message, and move the clock before you answer:

```wringer
bun verify action script-reply --task '{"name":"Tidy notes","brief":"Forget the old ones.","reply":"Tidied.","actions":["notebook_forget"],"when":{"on":"time.repeats","match":{"schedule":{"repeat":{"frequency":"hourly"}}}}}' --text 'It waits for your yes.'
bun verify browser snapshot --until-text 'It waits for your yes.'
bun verify action advance-clock --minutes 60
bun verify browser goto /tasks
bun verify browser snapshot --until-text 'what it may do without asking'
```

Add a passkey as the [sign-in map](feature-sign-in.md) says, right after `sign-in`, because the yes
takes a tap. Press "Approve" on the card in `/approvals`. The run that waited then works and
reports. For a change that waits, open "Change" on the task's page, type a higher number into "Most
turns for each run", and add a tool.

For a task that starts another, give the first `"actions":["tasks_create"]`, and queue its
`tasks_create` call with `--as` and its name:

```wringer
bun verify action script-reply --as 'Garden round' --text 'It counts.' --calls '[{"name":"tasks_create","input":{"name":"Count the pears","brief":"Count them."}}]'
```

- For a one-off that starts now, leave `when` out, or use `--task` as the
  [triggers map](feature-triggers.md) does. For a task with no persona, add `"persona":"none"` to
  the JSON of `--task`.
- To pause, change, message, stop or forget a task, use the buttons and the box of its page.
- To have a task send a file, start the test build with `NIXIE_VERIFY_CODE=1`, which needs Docker.
  Create the hourly task of the [triggers map](feature-triggers.md), and let it run once, because
  its first task run takes the `reply` in the JSON. Then queue this, and move the clock again:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"mkdir -p out && echo high,low > out/tides.csv","send":true}' --text 'The tide table is ready.'
bun verify action advance-to-task --name 'Harbour log'
```

## Gotchas

- A task on a trigger, and an ongoing one, has to name its tools in `actions`. `[]` names none, and
  needs no card.
- The limit on turns counts each request to the model, so a reply with `--calls` uses two.
- Give each `script-reply` a `--text`, also beside `--calls`, because the command refuses one
  without.
- Run `up --restart` after you stop a task that never ran, because its reply stays in the queue.
- Give each task a new name, because when tasks share a name, `task --name` reads only the one that
  changed last.
