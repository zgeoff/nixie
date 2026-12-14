# tasks

The model can start a task, which works on a brief apart from the conversation, on a thread of its
own. A job is a task that a definition starts on a schedule. The user sees each task on the tasks
page and on a page of its own, and can pause, resume, stop or close it there. A job's definition, or
the `skills` option of `task.start`, lists the skills the task can read.

## Sub-features

- tasks-page: `/tasks` shows "Pause nixie", the filters "Definition" and "State", and the regions
  "Conversation", "Working" and "Held". Each task shows its name as a link, its state, its last
  activity, its brief, and a group "Controls for <name>" with "Pause", "Stop" and "Close". A job
  shows its next run.
- task-page: `/tasks/<taskID>` shows the name, the state, the brief, "Show the whole prompt", the
  same controls, the switch "Close when it finishes", and the task's own "Conversation" list.
- pause-resume: "Pause" moves the task to "Paused" and shows "Resume". "Resume" moves it back to its
  earlier state.
- stop: "Stop" asks you to confirm with "Stop the task" or "Keep it running". A stop ends the task's
  run, and withdraws a proposal the task made that waits for an answer.
- task-message: the conversation shows that a message came from the task, and links to it on the
  task's page.
- job-skills: the task can read the current version of each skill its definition lists. Check that
  the model sees those names in its catalog and cannot read a skill outside the list.
- module-skills: the assistant can use a module's skill in conversation. List the skill separately
  for each task that needs it.
- start-skills: the assistant can pass skills it can read through the `skills` option of
  `task.start`. A task with no persona and no memory can still read a listed skill and report what
  it says.
- ended-runs: `/tasks/ended` shows the "Trigger report" and the "Ended runs" list.
- definitions-and-reminders: `/definitions` lists each definition with its schedule and its next
  fire, and `/reminders` lists the reminders that wait.

## How a user reaches it

- Ask in the conversation for work that a task does. The model starts it, and the conversation shows
  the task's message.
- Open "Tasks", "Ended runs", "Definitions" or "Reminders" in the main navigation, then a task's
  name.
- A job starts on its schedule, with no press.

## How to drive it

On `local`, queue the replies for a model that starts a task and the task's first turn, which also
saves a memory, then send a message as the [chat map](feature-chat.md) says. Read the task until its
first turn has committed a step, and read the tasks page:

```wringer
bun verify action script-reply --text 'I started the tide tables.' --task '{"name":"Tide tables","brief":"Write down the tides.","reply":"Tides noted.","memory":"The harbour wall floods at spring tides"}'
bun verify task --name 'Tide tables'
bun verify browser goto /tasks
```

Open the task's page from its link, and press "Pause", "Resume", then "Stop" and "Stop the task".
After each press, read the state that the page shows, and the task's state and last record in
`data.task`:

```wringer
bun verify task --name 'Tide tables'
bun verify db query "select task_id, state, resume_state from tasks"
```

To check job skills, run `NIXIE_VERIFY_JOB_SKILLS=1 bun verify up --restart` and drive the job
first. Queue a reply for "Water the tomatoes" and advance the clock 5 minutes. Wait for the job to
finish, then check that the task could read `tide-tables` and could not read `bird-log`. Look for
`tide-tables` alone in the catalog.

```wringer
bun verify action script-reply --text 'The tomatoes are watered.' --skill-read '{"names":["tide-tables","bird-log"]}'
bun verify action advance-clock --minutes 5
bun verify db query "select json_extract(payload, '$.outcome') as outcome from records where kind = 'tool_result' and thread in (select thread from records where kind = 'task.definition_set')"
bun verify model input --in-system
```

Read the system prompt straight after the fire: `model input` reads the newest model request, and a
later turn replaces it. Each further 5 minutes fires the job again, and a fire with no reply queued
ends in `task.step_errored`.

To check a module skill, restart with `NIXIE_VERIFY_JOB_SKILLS=1`. Look for `devices:widgets` in the
conversation's skill list. Queue the `widget.write` call and [send a chat message](feature-chat.md).
Look for the page API in the model input. Check that the first attempt left no draft. Queue the same
call and send a second message, then check that the assistant wrote the draft.

```wringer
bun verify action script-reply --text 'I checked the widget instructions.' --mcp-call '{"tool":"widget.write","input":{"name":"Weather card","files":[{"path":"index.html","body":"<output>Clear</output>"}]}}'
bun verify model received --text 'nixie.onInputsChanged(draw)'
bun verify db query "select widget_id from device_widgets"
```

To check skills on a task the assistant starts, use `NIXIE_VERIFY_JOB_SKILLS=1` again. Queue a task
with access to `tide-tables` alone. Send a message asking the assistant to start the task, then
check the task's options and calls.

```wringer
bun verify action script-reply --text 'I started a fresh reader.' --task '{"name":"Fresh reader","brief":"Read the tide-tables skill and report what it tells you to do.","reply":"I reported what the skill says.","persona":"none","skills":["tide-tables"],"skillReads":["bird-log"],"skillReport":{"answer":"The fresh reader says the tide-tables skill tells you to read the table."}}'
bun verify task --name 'Fresh reader' --get task.taskID
bun verify model input
```

Then read the task's records with `bun verify db query`, using the task's ID as `<taskID>`:
`select kind, json_extract(payload, '$.options') as options, json_extract(payload, '$.outcome') as outcome, payload from records where thread = '<taskID>' and kind in ('task.created', 'tool_result') order by sequence`.

Check that the task closes after reporting. Expect no persona, no memory and only `tide-tables` in
the start options. Check that the task could not read `bird-log` and that the assistant received the
report with the text of `tide-tables`.

## Gotchas

- A check that ends before a task uses all its queued replies leaves them for the next turn. Start a
  run with `up --restart` before a check that depends on its own replies.
- `task --name` reads the task with the name that changed last, which can be an earlier one. Use a
  new name, or start a new run.
- A page that shows the task's card can add a `proposals.seen` record to its thread at any time.
  Skip it when you read the task's last record.
- A mandate in force from the [mandates map](feature-mandates.md) can cover the task's memory, so
  the approvals page shows no card for it.
- The job's run may take more than 10 s; read its state again before you judge it.
- The tasks page shows a task that rests between turns as "Idle", while `tasks.state` reads
  `waiting`.
- On `/tasks`, each task has its own "Pause", "Stop" and "Close". Press them on the task's own page,
  where each name is unique, or inside the group "Controls for <name>".
