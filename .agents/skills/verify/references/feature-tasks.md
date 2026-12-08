# tasks

The model can start a task, which works on a brief apart from the conversation, on a thread of its
own. A job is a task that a definition starts on a schedule. The user sees each task on the tasks
page and on a page of its own, and can pause, resume, stop or close it there. A job's definition can
list skills: its task gets the tools and the catalog of those skills only.

## Sub-features

- tasks-page: `/tasks` shows "Pause nixie", the filters "Definition" and "State", and the regions
  "Conversation", "Working" and "Held". Each task shows its name as a link, its state, such as
  "Idle", "Paused" or "Asleep", its last activity, its brief, and a group "Controls for <name>" with
  "Pause", "Stop" and "Close". A job shows its next run.
- task-page: `/tasks/<taskID>` shows the name, the state, the brief, "Show the whole prompt", the
  same controls, the switch "Close when it finishes", and the task's own "Conversation" list.
- pause-resume: "Pause" moves the task to "Paused" and shows "Resume". "Resume" moves it back to its
  earlier state.
- stop: "Stop" asks "Stop the task" or "Keep it running". A stop ends the task's run, and withdraws
  a proposal the task made that waits for an answer.
- task-message: the conversation shows "Received a message from <task>", which links to the message
  on the task's page.
- job-skills: a job's task pins the skills its definition lists. A `skill.read` call for a listed
  skill returns the skill, and one for any other skill fails. The model's system prompt lists the
  pinned skills' catalog.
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
proposes a memory, then send a message as the `chat` map says. Wait for the task's first turn, and
read the tasks page:

```wringer
bun verify action script-reply --text 'I started the tide tables.' --task '{"name":"Tide tables","brief":"Write down the tides.","reply":"Tides noted.","memory":"The harbour wall floods at spring tides"}'
bun verify task --name 'Tide tables' --state waiting --record task.step_committed --wait-ms 10000
bun verify browser goto /tasks
```

Open the task's page from its link, and press "Pause", "Resume", then "Stop" and "Stop the task".
After each press, read the state that the page shows and the task's last record, such as
`task.paused`, `task.resumed` or `task.run_ended`:

```wringer
bun verify task --name 'Tide tables' --state paused --record task.paused --wait-ms 10000
bun verify db query "select task_id, state, resume_state from tasks"
```

For job skills, start the run with `NIXIE_VERIFY_JOB_SKILLS=1`. It adds the skills `tide-tables` and
`bird-log` and the job "Water the tomatoes", which lists `tide-tables` and fires every 5 minutes.
Queue the job's reply, move the clock to its next fire, and read the pins and the catalog:

```wringer
bun verify action script-reply --text 'The tomatoes are watered.' --skill-read '{"names":["tide-tables","bird-log"]}'
bun verify action advance-clock --minutes 5
bun verify db query "select payload from records where kind = 'skills.pinned' order by sequence desc limit 1"
bun verify model input --in-system --contains 'tide-tables: Reads a tide table.'
```

## Gotchas

- The scripted model answers every turn from one queue. A check that ends before a task uses all its
  queued replies leaves them for the next turn, which then fails or answers the wrong message. Start
  a run with `up --restart` before a check that depends on its own replies.
- `task --name` fails while 2 tasks share the name. Use a new name, or start a new run.
- A mandate in force from the `mandates` map can cover the task's memory, so the approvals page
  shows no card for it.
- The job fires on the test build's clock, which only `action advance-clock` moves. Its run may take
  more than 10 s; read its state again before you judge it.
