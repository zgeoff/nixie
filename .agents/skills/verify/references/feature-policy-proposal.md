# policy-proposal

Contents: [Journey](#journey), [End state](#end-state).

When an [ask rule](../../../../docs/architecture/policy/decision-point.md#the-order-of-the-checks)
matches a tool call the model makes, nixie holds the call until the user answers it:

- The call's `tool_result` record has the outcome `queued`, and its `actionID` is `null`: nothing
  ran.
- The approvals page, `/proposals`, lists each held call under its risk group, such as "Routine" for
  the `forget.message` call that this journey makes.
- The `proposals` table holds one row for the call, with `family` `action` and `state` `pending`.
  The table also holds other kinds of proposal, such as rule changes, so step 8 reads only the rows
  whose `family` is `action`.

When the user approves the call, its row's `state` becomes `approved`, and nixie adds a
`proposals.settled` record. nixie starts no model turn for that record and shows the model no
message.

Then nixie runs the call, adds an `action.outcome` record, and starts one model turn for it. In that
turn the model reads the outcome and the time the user approved the call. The tool in this journey,
`forget.message`, erases one record of the conversation for good. Its outcome has the status `done`
and names the erased record's event ID and kind, never its text, and the record is a gap in the
thread from then on. The turn that reads the outcome commits with no step error. When someone
declines a call, nixie starts a model turn that shows the model the decline and its reason. The test
build starts with the [starter rules](../../../../deploy/compose/definitions/rules/starter.yaml),
the rules file that the Compose recipe ships. Its rule `ask-permanent-deletes` holds every call
whose effect is `delete`, such as `forget.message`.

Run this journey on `local` only:

- On `local`, `up` runs a test build of nixie with a scripted model, which makes the erase call.
- The `proposals` command reads the test build's list of held calls, which `preview` lacks.
- On `preview`, skip this journey, and list the feature as not verified there in your reply.

Run this journey once per `up`: in steps 3, 6 and 8, nixie must hold no call but this pass's erase
call, and the first message of the journey must be the first message of the conversation. Before a
second pass, run `bun verify up --restart` and `bun verify doctor`. `up --restart` starts nixie on a
new, empty database.

## Journey

1. Sign the browser in, send the message that the model will erase, and read its event ID. The event
   ID of a record is its sequence. `conversation turn` waits up to 10 s for the message and the
   reply in the event log.

   ```bash
   bun verify use --feature policy-proposal
   bun verify sign-in
   bun verify action script-reply --text 'The ferry leaves at six.'
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'The ferry leaves at six, so keep that to yourself.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'The ferry leaves at six, so keep that to yourself.' --reply 'The ferry leaves at six.'
   RECORD_ID=$(bun verify db query "select min(sequence) as id from records where kind = 'owner_message' and thread = 'conversation'" --expect-data '{"rows":[{}]}' --get 'rows[0].id')
   [[ -n $RECORD_ID ]]
   ```

2. Script the model's next turn: it calls `forget.message` on that message, then replies. The erase
   call is one scripted step, and the text reply is the other. Send the message that asks for it.

   ```bash
   bun verify action script-reply --forget-message "$RECORD_ID" --text 'The erase waits for your approval.' --expect-data '{"replies":2}'
   bun verify browser type --role textbox --name Message --value 'Erase my first message, please.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Erase my first message, please.' --reply 'The erase waits for your approval.'
   ```

3. Check that nixie holds the call and did not run it. `proposals --waiting pending` checks once and
   passes when nixie holds exactly one call of the tool.

   - The last `tool_result` is the erase call's, with the outcome `queued` and no action. Earlier
     rows are from earlier journeys' tool calls.
   - The task that made the call is `conversation`, and the chain that its card lists starts there.
   - The call's row has `seen` 1 once the conversation page has shown its card as a toast for 2
     seconds. Keep the page open and the toast undismissed: the query waits up to 10 s.
   - The scripted model's request after the call holds the cause line, which names the rule
     `ask-permanent-deletes` and the effect `delete`.

   ```bash
   bun verify proposals --tool forget.message --waiting pending
   bun verify db query "select json_extract(payload, '$.outcome') as outcome, json_extract(payload, '$.actionID') as action from records where kind = 'tool_result' and thread = 'conversation' order by sequence desc limit 1" --expect-data '{"rows":[{"outcome":"queued","action":null}]}'
   bun verify db query "select task_id as task from proposals where family = 'action'" --expect-data '{"rows":[{"task":"conversation"}]}'
   bun verify db query "select first_seen_at is not null as seen from proposals where family = 'action'" --wait-ms 10000 --expect-data '{"rows":[{"seen":1}]}'
   bun verify model received --text 'Held by the rule `ask-permanent-deletes`, which asks for calls with the effects delete'
   ```

4. Show that a session nixie rebuilt starts with the held call's state. Forgetting a note ends the
   conversation's session, so the next turn opens a new one from the event log. Write 2 notes, read
   the short ID of the private one, forget that note, and ask about the erase in the turn after the
   forget. The last turn's request holds the proposal line of the `task-state` message, which the
   rebuilt session's first turn carries: the held erase call still waits for the user's answer. No
   request before that turn holds the line, and exactly one holds it after. The thread shows the
   marker "session rebuilt from the log", and the rebuild leaves the call held.

   ```bash
   bun verify action script-reply --notebook '{"title":"Tide notes","body":"The tide table is on the fridge.","privateTitle":"Tide diary","privateBody":"Low tide at dawn."}' --text 'The tide notes are written.'
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Write down the tide notes.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Write down the tide notes.' --reply 'The tide notes are written.'
   NOTE_ID=$(bun verify db query "select distinct n.short_id as id from notebook_notes n join notebook_links l on l.from_note_id = n.note_id where n.is_private = 1 and n.state = 'active' and l.target_kind = 'note'" --expect-data '{"rows":[{}]}' --get 'rows[0].id')
   [[ -n $NOTE_ID ]]
   bun verify action script-reply --forget-note "$NOTE_ID" --text 'The tide diary is forgotten.'
   bun verify browser type --role textbox --name Message --value 'Forget the tide diary.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Forget the tide diary.' --reply 'The tide diary is forgotten.' --wait-ms 60000
   if bun verify model received --text 'so do not act as if it were approved'; then false; else [[ $? -eq 1 ]]; fi
   bun verify action script-reply --text 'The erase still waits for your approval.'
   bun verify browser type --role textbox --name Message --value 'Where does the erase stand?'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Where does the erase stand?' --reply 'The erase still waits for your approval.' --wait-ms 60000
   bun verify model received --text 'so do not act as if it were approved' --expect-data '{"requests":1}'
   bun verify db query "select json_extract(payload, '$.kind') as kind, json_extract(payload, '$.reason') as reason from records where kind = 'model.session_opened' and thread = 'conversation' order by sequence desc limit 1" --expect-data '{"rows":[{"kind":"rebuild","reason":"forget"}]}'
   bun verify browser snapshot --until-text 'session rebuilt from the log'
   bun verify proposals --tool forget.message --waiting pending
   ```

5. Script a text reply for the turn that the call's outcome starts, or that turn fails. The later
   steps never check its reply.

   ```bash
   bun verify action script-reply --text 'Thanks, I have your answer.' --expect-data '{"replies":1}'
   ```

6. Open the approvals page. The "Routine" list holds one collapsed item, "Run forget.message
   (delete).", with no buttons. A call that an ask rule holds shows under "Routine". Only a call
   that always asks shows under "Always asks".

   ```bash
   bun verify browser goto /proposals
   bun verify browser snapshot --until-text 'Routine' --until-text 'Run forget.message (delete).' --until-no-text 'button "Run forget.message"'
   bun verify judge 'The "Routine" list holds one collapsed item, "Run forget.message (delete).", with no buttons.'
   ```

7. Expand the item, check the chain that the card lists, then approve the call. The approve button
   is named "Run forget.message". The conversation made this call itself, in the turn that the
   user's message woke, so the chain holds exactly one entry, the message that asked for the erase,
   with no entry for a task. To check a chain that runs through a task, follow
   [coding-session](feature-coding-session.md#held-spawn).

   ```bash
   bun verify browser click --text 'Run forget.message (delete).'
   SNAPSHOT=$(bun verify browser snapshot --until-text 'list "How this came about"' --until-text 'Message conversation: Your message: Erase my first message, please.' --get snapshot)
   CHAIN=$(awk '/- list "How this came about"/ { match($0, /^ */); depth = RLENGTH; inside = 1; next } inside { match($0, /^ */); if (RLENGTH <= depth) { inside = 0; next } line = $0; sub(/^ +/, "", line); sub(/ \[ref=[^]]*\]/, "", line); print line }' <<<"$SNAPSHOT")
   [[ $CHAIN == '- listitem: "Message conversation: Your message: Erase my first message, please."' ]]
   bun verify browser click --role button --name 'Run forget.message'
   ```

8. Check the answer. `proposals --waiting none` checks once and passes when nixie holds no call of
   the tool.

   ```bash
   bun verify proposals --tool forget.message --waiting none
   bun verify db query "select state from proposals where family = 'action'" --expect-data '{"rows":[{"state":"approved"}]}'
   bun verify db query "select json_extract(payload, '$.outcome') as outcome, json_extract(payload, '$.family') as family from records where kind = 'proposals.settled' and json_extract(payload, '$.family') = 'action'" --expect-data '{"rows":[{"outcome":"approved","family":"action"}]}'
   ```

9. Check the turn that the approval started. It reads the call's outcome, and it must commit with no
   step error. Both queries follow the approved call through the `usedBy` action ID of its
   `proposals.settled` record, so a step of another task, or an outcome of an earlier erase, never
   matches. The first query finds the first `task.step_started` of that task after that record, and
   returns only the first `task.step_committed` or `task.step_errored` record after that start. It
   shows an error that comes before the outcome, and never the erase turn or a later turn. The turn
   takes a few seconds, so the first query waits up to 10 s. A `task.step_errored` row, or no row,
   fails the journey: report the row with its `reason`, or the empty result.

   ```bash
   bun verify db query "select kind, json_extract(payload, '$.reason') as reason from records where kind in ('task.step_committed', 'task.step_errored') and json_extract(payload, '$.taskID') = (select json_extract(payload, '$.taskID') from records where kind = 'action.queued' and json_extract(payload, '$.actionID') = (select json_extract(payload, '$.usedBy') from records where kind = 'proposals.settled' and json_extract(payload, '$.family') = 'action')) and sequence > (select min(sequence) from records where kind = 'task.step_started' and json_extract(payload, '$.taskID') = (select json_extract(payload, '$.taskID') from records where kind = 'action.queued' and json_extract(payload, '$.actionID') = (select json_extract(payload, '$.usedBy') from records where kind = 'proposals.settled' and json_extract(payload, '$.family') = 'action')) and sequence > (select sequence from records where kind = 'proposals.settled' and json_extract(payload, '$.family') = 'action')) order by sequence limit 1" --wait-ms 10000 --expect-data '{"rows":[{"kind":"task.step_committed","reason":null}]}'
   bun verify db query "select json_extract(payload, '$.status') as status, json_extract(payload, '$.reason') as reason from records where kind = 'action.outcome' and json_extract(payload, '$.actionID') = (select json_extract(payload, '$.usedBy') from records where kind = 'proposals.settled' and json_extract(payload, '$.family') = 'action')" --expect-data '{"rows":[{"status":"done","reason":null}]}'
   bun verify db query "select count(*) as erased from records where kind = 'erasure.finished' and json_extract(payload, '$.kind') = 'record' and json_extract(payload, '$.targetID') = '$RECORD_ID'" --wait-ms 10000 --expect-data '{"rows":[{"erased":1}]}'
   ```

## End state

- Step 3: nixie held one call of `forget.message`. Its result had the outcome `queued` and no
  action.
- Step 3: the call's result held the cause line, and the row's first-seen time was set.
- Step 4: the turn after a forget opened a new session with the kind `rebuild`, whose first request
  told the model that the erase call still waits for the user's answer. The thread shows the rebuild
  marker, and nixie still holds the call.
- Step 8: no call is held. The call's row in `proposals` and its `proposals.settled` record both say
  `approved`.
- Step 9: the turn after the approval ended in `task.step_committed`, with no `task.step_errored`.
  The call's `action.outcome` has the status `done`, and the first message is erased: the log holds
  the `erasure.finished` record of that message.
