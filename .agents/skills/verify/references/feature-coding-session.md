# coding-session

Contents: [Journey](#journey), [End state](#end-state), [Held spawn](#held-spawn).

When the model starts a coding task, nixie holds the start until you approve it, because the starter
rule `ask-coding-sessions` makes nixie ask before every `coding.start`. After you approve, nixie
starts one session on the coding gateway, binds the session to a task of its own, and the task waits
for the session's events:

- The model's `coding_start` call has the policy name `coding.start`. You find it under "Routine" on
  the approvals page, `/proposals`.
- When you approve it, nixie adds an `action.queued` record for `coding.spawn`, a `task.created`
  record whose `runner` is `atc`, and a `coding.session_bound` record whose `origin` is `started`.
- The `coding_sessions` table holds one row for the session, with `adapter` `atc`.
- The task reads as "Idle" on its page, like any waiting task.

Run this journey on `local` only, on an `up` of its own:

- On `local`, `NIXIE_VERIFY_CODING=1 bun verify up` runs a test build of nixie with a scripted model
  and a double of the coding gateway. On that `up`, the conversation holds the `coding_start` tool
  beside `task_start`, and the scripted model calls `coding_start`. Run only this journey on it.
- On `preview`, skip this journey, and list the feature as not verified there in your reply.

Before you start:

- Run `NIXIE_VERIFY_CODING=1 bun verify up --restart` and `bun verify doctor`.
- Run this journey once per `up`, because in step 4 nixie must hold exactly one call of
  `coding.start`.

## Journey

1. Sign the browser in, then script the model's next turn: it starts a coding task with
   `coding_start`, then replies.

   ```bash
   bun verify use --feature coding-session
   bun verify sign-in
   bun verify action script-reply --text 'I asked to start the session.' --coding-task '{"name":"Login fix","brief":"Fix the login test.","repo":{"url":"https://example.net/acme/app.git","ref":"main"}}' --expect-data '{"replies":2}'
   ```

2. Send the message:

   ```bash
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Start a coding session on the login test.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Start a coding session on the login test.' --reply 'I asked to start the session.'
   ```

3. Script a text reply for the turn that nixie starts after you approve, or that turn fails:

   ```bash
   bun verify action script-reply --text 'Thanks, I have your answer.' --expect-data '{"replies":1}'
   ```

4. Check that nixie holds the start, then open the approvals page:

   ```bash
   bun verify proposals --tool coding.start --waiting pending
   bun verify browser goto /proposals
   bun verify browser snapshot --until-text 'Run coding.start (coding_start).'
   bun verify judge 'The "Routine" list holds one collapsed item, which reads "Run coding.start (coding_start).".'
   ```

5. Expand the item, then approve it:

   ```bash
   bun verify browser click --text 'Run coding.start (coding_start).'
   bun verify browser click --role button --name 'Run coding.start'
   ```

6. Check the started task. The task can still be in its first step, so the commands wait up to 10 s.

   ```bash
   TASK_ID=$(bun verify task --name 'Login fix' --state waiting --record task.step_committed --wait-ms 10000 --get task.taskID)
   [[ -n $TASK_ID ]]
   RECORDS=$(bun verify task --name 'Login fix' --state waiting --record task.step_committed --wait-ms 10000 --get task.records)
   [[ $RECORDS == *'"coding.session_bound"'* ]]
   bun verify db query "select adapter, origin from coding_sessions" --wait-ms 10000 --expect-data '{"rows":[{"adapter":"atc","origin":"started"}]}'
   bun verify db query "select json_extract(payload, '$.runner') as runner from records where kind = 'task.created' and json_extract(payload, '$.runner') = 'atc'" --expect-data '{"rows":[{"runner":"atc"}]}'
   ```

7. Open the task's page:

   ```bash
   TASK_ID=$(bun verify task --name 'Login fix' --state waiting --record task.step_committed --get task.taskID)
   [[ -n $TASK_ID ]]
   bun verify browser goto "/tasks/$TASK_ID"
   bun verify browser snapshot --until-text 'Idle' --until-text 'Controls for Login fix'
   ```

## End state

- Step 4: nixie held one call of `coding.start`.
- Step 6: the task "Login fix" waits, its session is bound with the origin `started`, and the task's
  runner is `atc`.
- Step 7: the task's page shows it as idle, with its controls.

## Held spawn

When a rule asks before `coding.spawn`, nixie holds the spawn that follows an approved coding start
behind a card of its own. The coding runner queued that spawn, with no model call behind it. When
you approve its card, nixie releases the held action and it runs:

- The approvals page lists the spawn as "Run coding.spawn".
- The `action.queued` record of the spawn has `isRunner` set, and nixie adds an `action.released`
  record when you approve the card.
- The `coding_sessions` table gets its row only after that approval.

Run this part on `local` only, because the coding gateway double exists only there. Run it after the
journey above has passed, on an `up` of its own:

- Run `NIXIE_VERIFY_CODING=1 NIXIE_VERIFY_HOLD_SPAWNS=1 bun verify up --restart` and
  `bun verify doctor`. The extra variable adds the rule that asks before `coding.spawn`.
- Run this part once per `up`, because step 5 expects no session yet and step 7 expects exactly one
  `action.released` record, and an earlier run on the same `up` leaves both false.
- The verdict of the feature comes from the journey above. When this part fails, report the step
  that failed.

1. Sign the browser in, then script the model's next turn: it starts a coding task with
   `coding_start`, then replies.

   ```bash
   bun verify use --feature coding-session
   bun verify sign-in
   bun verify action script-reply --text 'I asked to start the session.' --coding-task '{"name":"Login fix","brief":"Fix the login test.","repo":{"url":"https://example.net/acme/app.git","ref":"main"}}' --expect-data '{"replies":2}'
   ```

2. Send the message:

   ```bash
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Start a coding session on the login test.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Start a coding session on the login test.' --reply 'I asked to start the session.'
   ```

3. Script a text reply for the turn that nixie starts after you approve, or that turn fails:

   ```bash
   bun verify action script-reply --text 'Thanks, I have your answer.' --expect-data '{"replies":1}'
   ```

4. Open the approvals page, expand the start, and approve it:

   ```bash
   bun verify browser goto /proposals
   bun verify browser snapshot --until-text 'Run coding.start (coding_start).'
   bun verify browser click --text 'Run coding.start (coding_start).'
   bun verify browser click --role button --name 'Run coding.start'
   ```

5. Check that the spawn waits behind its own card, and that no session exists yet:

   ```bash
   bun verify proposals --tool coding.spawn --waiting pending --wait-ms 10000
   bun verify db query "select count(*) as sessions from coding_sessions" --expect-data '{"rows":[{"sessions":0}]}'
   ```

6. Open the approvals page again, expand the spawn, check the chain that its card lists, and approve
   it. The coding task asked for the spawn, and no session is bound yet, so its entry reads "Task".

   ```bash
   bun verify browser goto /proposals
   bun verify browser snapshot --until-text 'Run coding.spawn'
   bun verify browser click --text 'Run coding.spawn'
   bun verify browser snapshot --until-text 'How this came about' --until-text 'Message conversation: Your message: Start a coding session on the login test.' --until-text 'Login fix'
   bun verify judge 'The list "How this came about" holds 2 entries: "Message conversation: Your message: Start a coding session on the login test.", then "Task" followed by the short ID of the coding task and "Login fix".'
   bun verify browser click --role button --name 'Run coding.spawn'
   bun verify judge 'The page shows no refusal.'
   ```

7. Check that the held spawn ran. The session can take a few seconds to bind.

   ```bash
   bun verify proposals --tool coding.spawn --waiting none --wait-ms 10000
   bun verify db query "select adapter, origin from coding_sessions" --wait-ms 10000 --expect-data '{"rows":[{"adapter":"atc","origin":"started"}]}'
   bun verify db query "select count(*) as released from records where kind = 'action.released'" --wait-ms 10000 --expect-data '{"rows":[{"released":1}]}'
   ```

At the end, nixie held the `coding.spawn` action and had started no session at step 5, and the
approval at step 6 released the action, so the session is bound with the origin `started`.
