# task-skills

Contents: [Journey](#journey), [End state](#end-state).

The assistant can start a task with skills, by naming them in the `skills` option of `task.start`.
Each skill must be on the conversation's own skill list. The task pins the named skills on its own
thread with a `skills.pinned` record, and gets the skill tools and the catalog for those skills
only. A task with no persona and no memory may hold skills, so the assistant can ask a fresh reader
to read a new skill and report what it says. In this journey, the conversation starts such a task
with `tide-tables`, and the task calls `skill.read` for `tide-tables` and for `bird-log`, which is
off its list. The scripted task replies with text and sends no report, so you check the start's
options, the pin, and the outcome of each call on the task's thread.

Run this journey on `local` only. It needs the scripted model and the `task` command, which
`preview` lacks. It also needs a start with `NIXIE_VERIFY_JOB_SKILLS=1`, which puts the skills
`tide-tables` and `bird-log` in the definitions. The conversation's list holds both, because the
manifest lists no skills. The journey sends its message from the chat page.

Before you start, run `NIXIE_VERIFY_JOB_SKILLS=1 bun verify up --restart` and `bun verify doctor`.
Restart again when an earlier attempt since `up` pressed Send in step 2, because the `task` command
fails while 2 tasks are named "Fresh reader".

## Journey

1. Sign the browser in, and script the model's 5 replies:
   - the conversation's turn starts the task with no persona, no memory and the skill `tide-tables`;
   - the conversation's turn then replies with `--text`;
   - the task's first turn reads `tide-tables`, then `bird-log`;
   - the task's first turn then replies to its brief with the JSON's `reply`.

   ```bash
   bun verify use --feature task-skills
   bun verify sign-in
   bun verify action script-reply --text 'I started a fresh reader.' --task '{"name":"Fresh reader","brief":"Read the tide-tables skill and report what it tells you to do.","reply":"The tide-tables skill says to read the tide table.","persona":"none","skills":["tide-tables"],"skillReads":["bird-log"]}' --expect-data '{"replies":5}'
   ```

2. Send the message. `conversation turn` waits up to 10 s for the message and the reply in the event
   log.

   ```bash
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Ask a fresh reader to read the tide skill.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Ask a fresh reader to read the tide skill.' --reply 'I started a fresh reader.'
   ```

3. Check that the task finished its first turn. The command waits up to 10 s, because the task can
   still be in its turn.

   ```bash
   bun verify task --name 'Fresh reader' --state waiting --record task.step_committed --wait-ms 10000
   ```

4. Check the options the start stored: no persona, no memory, and the one skill.

   ```bash
   TASK_ID=$(bun verify task --name 'Fresh reader' --state waiting --record task.step_committed --get task.taskID)
   bun verify db query "select json_extract(payload, '$.options.persona') as persona, json_extract(payload, '$.options.memory') as memory, json_extract(payload, '$.options.skills') as skills from records where kind = 'task.created' and thread = '$TASK_ID'" --expect-data '{"rows":[{"persona":"none","memory":"none","skills":"[\"tide-tables\"]"}]}'
   ```

5. Count the pins on the task's thread that name each skill:

   ```bash
   TASK_ID=$(bun verify task --name 'Fresh reader' --state waiting --record task.step_committed --get task.taskID)
   bun verify db query "select count(*) as pins from records where kind = 'skills.pinned' and thread = '$TASK_ID' and payload like '%tide-tables%'" --expect-data '{"rows":[{"pins":1}]}'
   bun verify db query "select count(*) as pins from records where kind = 'skills.pinned' and thread = '$TASK_ID' and payload like '%bird-log%'" --expect-data '{"rows":[{"pins":0}]}'
   ```

6. Read the outcome of each skill call on the task's thread, in the order the task made them:
   `result` for `tide-tables`, and `error` for `bird-log`, which is off its list.

   ```bash
   TASK_ID=$(bun verify task --name 'Fresh reader' --state waiting --record task.step_committed --get task.taskID)
   bun verify db query "select json_extract(payload, '$.outcome') as outcome from records where kind = 'tool_result' and thread = '$TASK_ID' order by sequence" --expect-data '{"rows":[{"outcome":"result"},{"outcome":"error"}]}'
   ```

## End state

The feature works when the task that the conversation started holds `tide-tables` and nothing else:

- In step 4, the task's start stored persona `none`, memory `none` and the skills `["tide-tables"]`.
- In step 5, the first query counted 1 `skills.pinned` record on the task's thread that names
  `tide-tables`, and the second counted none that names `bird-log`.
- In step 6, the task read `tide-tables` and got an error for `bird-log`.
