# task-control

- [Journey](#journey): start a task, pause and resume it from its page, then stop it.
- [End state](#end-state): what the task's state and records show after each press.

The model can start a task, which works on a brief apart from the conversation. Each task has its
own thread in the event log, and its own page, `/tasks/<taskID>`, with a Pause button, a Resume
button and a Stop button:

| Press  | `state` in `tasks` | `resume_state` in `tasks`       | Last record on the thread |
| ------ | ------------------ | ------------------------------- | ------------------------- |
| Pause  | `paused`           | `waiting`, the state to restore | `task.paused`             |
| Resume | `waiting`          | `null`                          | `task.resumed`            |
| Stop   | `stopped`          | `waiting`, the state to restore | `task.run_ended`          |

The task also proposes a memory in its first turn. A stop withdraws that proposal, so no card for
the stopped task waits on the approvals page. The stop writes `task.stopped`, then
`proposals.settled` for the withdrawn proposal, then `task.run_ended`, which is the last record.

Run this journey on `local` only. It needs a scripted model to start the task, and the `task`
command, which reads the list of tasks from the harness that runs nixie on `local`. `preview` has
neither, so list this feature as not verified there.

Before you start, restart nixie when an earlier attempt since `up` pressed Send in step 2. That
press created a task named "Tide tables", and the `task` command fails while 2 tasks have that name.
Run `bun verify up --restart` and `bun verify doctor`, then start again at step 1.

## Journey

1. Sign the browser in, and script the model's 4 replies:
   - the conversation's turn starts the task, from the `--task` JSON;
   - the conversation's turn then replies with `--text`;
   - the task's first turn proposes the JSON's `memory`;
   - the task's first turn then replies to its brief with the JSON's `reply`.

   ```bash
   bun verify use --feature task-control
   bun verify sign-in
   bun verify action script-reply --text 'I started the tide tables.' --task '{"name":"Tide tables","brief":"Write down the tides.","reply":"Tides noted.","memory":"The harbour wall floods at spring tides"}' --expect-data '{"replies":4}'
   ```

2. Send the message. `conversation turn` waits up to 10 s for the message and the reply in the event
   log.

   ```bash
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Start a task that writes down the tides.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Start a task that writes down the tides.' --reply 'I started the tide tables.'
   ```

3. Check that the task finished its first turn. The `task` command passes when the task's state
   matches `--state` and the kind of its last record matches `--record`. It skips each
   `proposals.seen` record, which a page that shows the task's card writes at any time. It waits up
   to 10 s, because the task can still be in its turn. On a failure, `data.task` holds the task's
   `records`: report it.

   ```bash
   bun verify task --name 'Tide tables' --state waiting --record task.step_committed --wait-ms 10000
   ```

4. Open the task's page. It shows "Idle", and the group "Controls for Tide tables" holds a Pause
   button. The page labels a `waiting` task that has nothing to do as "Idle".

   ```bash
   TASK_ID=$(bun verify task --name 'Tide tables' --state waiting --record task.step_committed --get task.taskID)
   bun verify browser goto "/tasks/$TASK_ID"
   bun verify browser snapshot --until-text 'Idle' --until-text 'group "Controls for Tide tables"' --until-text 'button "Pause"'
   bun verify judge 'The group Controls for Tide tables holds a Pause button.'
   ```

5. Pause the task:

   ```bash
   bun verify browser click --role button --name Pause
   ```

6. Check the paused task. The page shows "Paused" and a Resume button.

   ```bash
   TASK_ID=$(bun verify task --name 'Tide tables' --state paused --record task.paused --wait-ms 10000 --get task.taskID)
   bun verify db query "select state, resume_state from tasks where task_id = '$TASK_ID'" --expect-data '{"rows":[{"state":"paused","resume_state":"waiting"}]}'
   bun verify browser snapshot --until-text 'Paused' --until-text 'button "Resume"'
   ```

7. Resume the task:

   ```bash
   bun verify browser click --role button --name Resume
   ```

8. Check the resumed task. Its `resume_state` is a database NULL, so the query returns `cleared` 1.

   ```bash
   TASK_ID=$(bun verify task --name 'Tide tables' --state waiting --record task.resumed --wait-ms 10000 --get task.taskID)
   bun verify db query "select state, resume_state is null as cleared from tasks where task_id = '$TASK_ID'" --expect-data '{"rows":[{"state":"waiting","cleared":1}]}'
   ```

9. Check that the task's memory proposal waits for an answer, before the stop. The "Memory" list of
   the approvals page holds one item with the text "The harbour wall floods at spring tides".

   ```bash
   TASK_ID=$(bun verify task --name 'Tide tables' --state waiting --record task.resumed --get task.taskID)
   bun verify db query "select state from proposals where family = 'memory' and thread = '$TASK_ID'" --expect-data '{"rows":[{"state":"pending"}]}'
   bun verify browser goto /proposals
   bun verify browser snapshot --until-text 'region "Memory"' --until-text 'listitem "The harbour wall floods at spring tides"'
   bun verify judge 'The Memory list holds one item with the text The harbour wall floods at spring tides.'
   ```

10. Stop the task from its page. Press Stop, then confirm:

    ```bash
    TASK_ID=$(bun verify task --name 'Tide tables' --state waiting --record task.resumed --get task.taskID)
    bun verify browser goto "/tasks/$TASK_ID"
    bun verify browser click --role button --name Stop
    bun verify browser click --role button --name 'Stop the task'
    ```

11. Check the stopped task and its proposal. The approvals page lists no item with the text "The
    harbour wall floods at spring tides".

    ```bash
    TASK_ID=$(bun verify task --name 'Tide tables' --state stopped --record task.run_ended --wait-ms 10000 --get task.taskID)
    bun verify db query "select state from proposals where family = 'memory' and thread = '$TASK_ID'" --expect-data '{"rows":[{"state":"withdrawn"}]}'
    bun verify browser goto /proposals
    bun verify browser snapshot --until-text 'heading "Approvals"' --until-text 'Nothing waits for your answer.' --until-no-text 'The harbour wall floods at spring tides'
    bun verify judge 'The approvals page has loaded, and no list holds an item with the text The harbour wall floods at spring tides.'
    ```

## End state

The feature works when these hold:

- After Pause, in step 6: the task is `paused`, its `resume_state` is `waiting`, its last record is
  `task.paused`, and its page shows "Paused".
- After Resume, in step 8: the task is `waiting`, its `resume_state` is `null`, and its last record
  is `task.resumed`.
- After Stop, in step 11: the task is `stopped`, its last record is `task.run_ended`, its memory
  proposal is `withdrawn`, and the approvals page shows no card for it.
