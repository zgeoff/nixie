# tasks

A task works on a brief apart from the conversation. The user can read, message, change and stop it
on its own page.

## Sub-features

- tasks-page: `/tasks` lists each open task with its state, what it waits for and its last report.
  The user can pause all of nixie there, and set how many times in a row tasks may wake each other,
  at its foot.
- task-page: the page of one task has its brief, its thread, and a box to write to it. "Waiting for
  its next start" lists what a one-off was sent between its starts. "Change" opens a form.
- plain-words: on the task's page, the brief and the user's own message show as they came. A code
  such as `12*34*56` keeps its stars, and a link shows its address. The page formats the task's
  replies.
- past-start: `/tasks/<ID>?thread=<thread ID>` shows one past start of a one-off, with a link to the
  newest.
- past-runs: `/tasks/ended` lists the task runs that ended, and the start times that came late or
  were skipped, each with why.
- report: a task reports to the conversation or to the task that started it. With any trigger, the
  report waits for the recipient's next turn (`next-turn`). Without a trigger, it wakes the
  recipient (`wake`). Set `report` to override either default. With `none`, the report stays on the
  task. A parent task gets only a notice that the child task ended.
- card: one card asks for all that a task on a trigger, or an ongoing one, may do without asking
  again. The task works while the card waits, and asks about each action.
- change: a change applies at once. One that gives the task more opens a card for what was added.
- starting: a task that was given `tasks_create` starts another one, whose page says "Started by"
  with a link.
- asking: a task asks another task or the conversation, waits, and goes on with the next message
  from the one it asked. When a one-off ends without an answer, the task that asked hears why.
- wake-limit: the user sets how many times in a row the conversation and tasks may wake each other.
  A message past that number arrives without waking its receiver, and nixie tells the conversation.
  Can't be driven: the line that the number can't be read, because no command damages a stored
  setting.
- used: the task's page and `/tasks/ended` show the turns and the cost of a task run. A model with
  no price gives "cost unknown".
- ongoing: a task that keeps one thread, and rests until a message comes.
- waiting: a one-off waits for something it set itself to wait for. The times of its schedule are
  skipped meanwhile.
- notices: the conversation has a line for each task that the assistant scheduled, changed or
  removed, with "Undo".
- file-handover: a task sends the user a file. To read it in another program, use the file's short
  ID as in the [files map](feature-files.md).
- fresh-reader: a task can start without a persona. Create a scheduled task with `tasks_create` in
  `--tool-calls`. Set `"context":{"persona":false}` and `"report":"none"`. Queue its reply with
  `--as`, advance to the task and read `bun verify model input` before another request replaces it.
- interrupt: the user ends the task's current turn with "Interrupt", or with the host command
  `task-interrupt` and the task's ID. The task then waits for the user's next message. When the task
  isn't working, the command says so.
- lapse: a card nobody answers lapses after 14 days, and the task goes on asking. Move the clock a
  day at a time, the most that `advance-clock` takes.
- restored: after you [restore a backup](feature-backups.md), check the list of interrupted tasks.

## How a user reaches it

- Ask in the conversation for work. The model creates the task.
- Open "Tasks" in the main navigation, then press a task's name for its page, or "Past runs".
- Press the name of a task in a line of the conversation. The name beside a message from a task
  opens the task's page at that message, on the start that sent it.
- Press a task run on `/tasks/ended` for the page of the task at that start.

## How to drive it

`script-reply --as` and the task reply in `--task` match the introduction in the system prompt, such
as `You are "Quay log", a task working for `. If a custom task frame or layout omits that
introduction, neither reply matches. To check the prompt, follow the
[instructions map](feature-instructions.md#how-to-drive-it). Restore the default frame and layout
before checking tasks in parallel.

Queue a reply that creates two tasks, an ongoing one and an hourly one. Then send a message as the
[chat map](feature-chat.md) says:

```wringer
bun verify action script-reply --text 'Both are set.' --tool-calls '{"calls":[{"name":"tasks_create","input":{"name":"Moon tables","brief":"Know the phases of the moon.","ongoing":true,"actions":[]}},{"name":"tasks_create","input":{"name":"Quay log","brief":"Ask for the phase of the moon, and write it down.","actions":[],"when":{"on":"time.repeats","match":{"schedule":{"repeat":{"frequency":"hourly"}}}}}}]}'
```

The task command returns the stored ID from `tasks.list`. Match each task's `data.task.taskID` to
the `subject_id` in the query result.

```wringer
bun verify task --name 'Moon tables'
bun verify task --name 'Quay log'
bun verify db query "select subject_id, short_id from events_short_ids where subject_type = 'tasks.task'"
```

Use each recipient's `short_id` in `to` so the assistant has to resolve it. Queue what each task
does with `--as` and the task's name. For the question, use `--as 'Quay log'` with
`--tool-calls '{"calls":[{"name":"tasks_message","input":{"to":"<Moon tables short ID>","text":"Which phase?","asks":true}}]}'`.
For the answer, use `--as 'Moon tables'` with a `tasks_message` to the short ID of "Quay log".
Include `--text` in both replies. Queue the last two replies, then move the clock to the hour. Omit
`--as` for the conversation reply because the "Moon tables" report wakes the conversation.

```wringer
bun verify action script-reply --as 'Quay log' --text 'The moon is full.'
bun verify action script-reply --text 'Noted.'
bun verify action advance-to-task --name 'Quay log'
bun verify browser goto /tasks/ended
bun verify browser snapshot --until-text 'The moon is full.'
```

The line of the task run says "cost unknown" after its turns, because the scripted model has no
price until the user types one in. To see an amount, do this before the task starts:

1. On `/models`, open "Models and prices" under "Your own model server", and press "Add a model".
2. Fill in "ID, as the provider writes it", "Context window, in tokens", and "Input" and "Output"
   under "Price, in dollars for a million tokens". Give a high price, such as 1000 and 2000, because
   a scripted turn is short. Press "Save it".
3. In the "Tasks" form, focus "Model" by its ref, and choose the new model with
   `browser press End --ref <ref>`. Press "Use it".

For `wake-limit`, type 1 into "Times in a row they may wake each other" at the foot of `/tasks`, and
press "Save". Expect: "Saved.", and 1 in the field after a reload. A 0 there turns "Save" off. Queue
the question and the answer again, and two more replies without `--as`, because the conversation
wakes twice: to hear that the number was passed, and for the report of "Moon tables". Run
`bun verify action advance-to-task --name 'Quay log'` for the next hour. The question wakes "Moon
tables", and its answer doesn't wake "Quay log". The page of "Quay log" shows the answer, and says
that too many messages in a row had woken it. Queue its report with `--as`, and send it a message
from its page. It then goes on. Set the number back to 20.

For the card, queue a task that names a tool, send a message, and open the card before you answer:

```wringer
bun verify action script-reply --task '{"name":"Tidy notes","brief":"Forget the old ones.","reply":"Tidied.","actions":["notebook_forget"],"when":{"on":"time.repeats","match":{"schedule":{"repeat":{"frequency":"hourly"}}}}}' --text 'Your card is open.'
bun verify browser snapshot --until-text 'Your card is open.'
bun verify browser goto /approvals
bun verify browser snapshot --until-text 'Tidy notes'
```

Add a passkey as the [sign-in map](feature-sign-in.md) says, right after `sign-in`, because the yes
takes a tap. To see the task work before the yes, run `action advance-to-task --name 'Tidy notes'`
once, because its first task run takes the `reply` in the JSON. Then queue a `notebook_forget` of a
note with `--as 'Tidy notes'`, and run `advance-to-task` again. The task asks about that one action.
Press "Approve" on the card of the task, and the same action in its next task run asks nothing.

For the card of a task that is there already, write a rule for `tasks.create` at `/rules/new`, as
the [rules map](feature-rules.md) says. Choose "Ask me first" before the first save, because a move
away from "Refuse it" takes a passkey: on "What nixie does", press `End`, then `ArrowUp`. Queue a
`tasks_create` with the name and brief of an open task, another `when` and a tool, and send a
message. On `/approvals`, press "Create a task". The card says "Already there", and lists the new
start, "Tools it keeps" and the "Tools" asked for. Queue one more reply, and press "Approve". The
task has the new start, and no second task is there.

For a change, open "Change" on the task's page and add a tool. A card comes for that tool alone. Say
no, and the next task run asks about that tool and nothing else. A new brief brings no card.

For a task that starts another, create the first with a `tasks_create` call in `--tool-calls`, and
give it `"actions":["tasks_create"]`. Before you send the message, queue its own `tasks_create` call
with `--as` and its name:

```wringer
bun verify action script-reply --as 'Garden round' --text 'It counts.' --tool-calls '{"calls":[{"name":"tasks_create","input":{"name":"Count the pears","brief":"Count them."}}]}'
```

- For a one-off that starts now, leave `when` out, or use `--task` as the
  [triggers map](feature-triggers.md) does. For a task with no persona, add `"persona":"none"` to
  the JSON of `--task`.
- For a one-off that waits by itself, name `triggers_set` and the trigger in `actions`, and queue
  its `triggers_set` call with `--as` and its name. Then move the clock past its next time, and read
  the skipped time on `/tasks/ended`.
- To pause, change, message, stop or forget a task, use the buttons and the box of its page.
- To see a task at work, to interrupt it, or to read "pause requested" after "Pause", queue its
  reply with `--hold-seconds 30`, which keeps the turn open. To interrupt it from the host, run the
  command as the [pause map](feature-pause.md) says, with the ID from
  `bun verify task --name '<task name>'`.
- To see what a stop cancels, press "Stop" while a card for one action of the task waits.
- To undo a change of the assistant, press "Undo" on its line in the conversation. When a card
  covers the line, press "Dismiss" first.
- To have a task send a file, start the test build with `NIXIE_VERIFY_CODE=1`, which needs Docker.
  In the hourly example from the [triggers map](feature-triggers.md), replace `"actions":[]` with
  `"actions":["code_run","files_send"]` before creating Harbour log. Approve the grant if asked.
  Advance to its first task run, which takes the `reply` in the JSON. With no other turns waiting,
  queue the program for the next hour:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"mkdir -p out && echo high,low > out/tides.csv","send":true}' --text 'The tide table is ready.'
bun verify action advance-to-task --name 'Harbour log'
```

## Gotchas

- Without `actions`, a task gets the task tools available to its creator. To delegate `tasks_create`
  or `tasks_stop`, list each one you want to grant. Use `[]` to grant no extra tools.
- The turns of a task run count each request to the model. A reply with one call in `--tool-calls`
  uses three, because the model searches for the tool first.
- Give each `script-reply` a `--text`, also beside `--tool-calls`, because the command refuses one
  without.
- Your answer to an action's card starts another turn of the task, so queue one more reply with
  `--as` before you answer.
- To script the first task run of a task, create it with `tasks_create` in `--tool-calls`. A task
  made with `--task` takes the `reply` in its JSON before any reply you queue later.
- Press "Reject" twice, because the first press opens a note.
- Run `up --restart` after you stop a task that never ran, because its reply stays in the queue.
- Give each task a new name, because when tasks share a name, `task --name` reads only the one that
  changed last.
