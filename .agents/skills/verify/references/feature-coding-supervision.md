# coding-supervision

Contents: [Journey](#journey), [End state](#end-state).

A coding task that nixie started shows on the tasks page in the group "Coding sessions", with a line
that says the session runs outside nixie. The line holds the session's state, which is Running,
Waiting for you, Idle, Ended or Out of reach, and the time of the session's last event. The state
moves on the open page when the session changes, with no reload. A stop of the task also stops the
session that nixie started, and the stop's confirmation says so.

Run this journey on `local` only, on the `up` of the [coding-session](feature-coding-session.md)
journey, after its steps 1 to 7 have passed. Keep the browser signed in, and keep the task "Login
fix" and its session in place. On `preview`, skip this journey, and list the feature as not verified
there in your reply.

## Journey

Each step reads the entry "Login fix" alone, as the lines under its `listitem "Login fix"`, so
another task's state or buttons cannot stand in for it. The entry's line "Coding session, outside
nixie: started by nixie · <state> · <last
event>" holds the session's state, and its own `generic` line holds the task's state.

1. Record under this feature, then open the tasks page:

   ```bash
   bun verify use --feature coding-supervision
   bun verify browser goto /tasks
   S=$(bun verify browser snapshot --until-text 'region "Coding sessions"' --until-text 'These sessions run in another program, outside nixie.' --until-text 'listitem "Login fix"' --get snapshot)
   SESSIONS=$(awk -v head='region "Coding sessions"' 'index($0, head) { g = 1; match($0, /^ */); ind = RLENGTH; print; next } g { match($0, /^ */); if (RLENGTH <= ind) exit; print }' <<<"$S")
   [[ $SESSIONS == *'listitem "Login fix"'* ]]
   ENTRY=$(awk -v head='listitem "Login fix"' 'index($0, head) { g = 1; match($0, /^ */); ind = RLENGTH; print; next } g { match($0, /^ */); if (RLENGTH <= ind) exit; print }' <<<"$S")
   [[ $ENTRY =~ "Coding session, outside nixie: started by nixie · "(Running|Idle)" · " ]]
   ```

2. Tell the coding gateway that the session waits for you. These `--state` values are session
   states. Do not run `browser goto` after this, so the next snapshot shows what the live stream
   moved. nixie reads the session's state about once a second, so the snapshot waits up to 10 s.

   ```bash
   bun verify action set-session-state --state blocked --expect-data '{"sessions":1}'
   S=$(bun verify browser snapshot --wait-ms 10000 --until-text 'Coding session, outside nixie: started by nixie · Waiting for you · ' --get snapshot)
   ENTRY=$(awk -v head='listitem "Login fix"' 'index($0, head) { g = 1; match($0, /^ */); ind = RLENGTH; print; next } g { match($0, /^ */); if (RLENGTH <= ind) exit; print }' <<<"$S")
   [[ $ENTRY == *'Coding session, outside nixie: started by nixie · Waiting for you · '* ]]
   ```

3. Tell the gateway that the agent finished its turn. The entry then shows the time of the last
   event.

   ```bash
   bun verify action set-session-state --state done --expect-data '{"sessions":1}'
   S=$(bun verify browser snapshot --wait-ms 10000 --until-text 'Coding session, outside nixie: started by nixie · Idle · Last event' --get snapshot)
   ENTRY=$(awk -v head='listitem "Login fix"' 'index($0, head) { g = 1; match($0, /^ */); ind = RLENGTH; print; next } g { match($0, /^ */); if (RLENGTH <= ind) exit; print }' <<<"$S")
   [[ $ENTRY =~ "Coding session, outside nixie: started by nixie · Idle · Last event "[^\"]*[0-9]{1,2}:[0-9]{2} ]]
   ```

4. Press Stop of the task "Login fix", and read the confirmation. The conversation also offers Stop,
   so a click on the name alone matches both buttons. Find the Stop button inside the group
   "Controls for Login fix".

   ```bash
   S=$(bun verify browser snapshot --until-text 'group "Controls for Login fix"' --get snapshot)
   STOP_LINE=$(awk '/group "Controls for Login fix"/ { g = 1; match($0, /^ */); ind = RLENGTH; next } g { match($0, /^ */); if (RLENGTH <= ind) exit; if ($0 ~ /button "Stop"/) { print; exit } }' <<<"$S")
   [[ $STOP_LINE =~ \[ref=([a-z0-9]+)\] ]]
   bun verify browser click --ref "${BASH_REMATCH[1]}"
   S=$(bun verify browser snapshot --until-text 'group "Stop the task"' --until-text 'This also stops its coding session.' --get snapshot)
   ENTRY=$(awk -v head='listitem "Login fix"' 'index($0, head) { g = 1; match($0, /^ */); ind = RLENGTH; print; next } g { match($0, /^ */); if (RLENGTH <= ind) exit; print }' <<<"$S")
   [[ $ENTRY == *'group "Stop the task"'*'This also stops its coding session.'* ]]
   ```

5. Confirm the stop, then check the task, its session and the stop's outcome. The stop's outcome
   arrives after the task stops, as the stopped task's last record, `action.outcome`. Any status
   other than `done` means the stop failed, although `released` is 1 either way.

   ```bash
   bun verify browser click --role button --name 'Stop the task'
   bun verify task --name 'Login fix' --state stopped --record action.outcome --wait-ms 10000
   bun verify db query "select unbound_at is not null as released from coding_sessions" --wait-ms 10000 --expect-data '{"rows":[{"released":1}]}'
   bun verify db query "select json_extract(payload, '$.status') as status from records where kind = 'action.outcome' and json_extract(payload, '$.tool') = 'coding.stop'" --wait-ms 10000 --expect-data '{"rows":[{"status":"done"}]}'
   S=$(bun verify browser snapshot --until-text 'listitem "Login fix"' --until-text ']: Stopped' --until-no-text 'group "Stop the task"' --get snapshot)
   SESSIONS=$(awk -v head='region "Coding sessions"' 'index($0, head) { g = 1; match($0, /^ */); ind = RLENGTH; print; next } g { match($0, /^ */); if (RLENGTH <= ind) exit; print }' <<<"$S")
   [[ $SESSIONS == *'listitem "Login fix"'* ]]
   ENTRY=$(awk -v head='listitem "Login fix"' 'index($0, head) { g = 1; match($0, /^ */); ind = RLENGTH; print; next } g { match($0, /^ */); if (RLENGTH <= ind) exit; print }' <<<"$S")
   [[ $ENTRY =~ generic\ \[ref=[a-z0-9]+\]:\ Stopped ]]
   [[ $ENTRY == *'button "Close"'* && $ENTRY != *'button "Restart"'* && $ENTRY != *'button "Stop"'* && $ENTRY != *'button "Pause"'* ]]
   ```

6. Press Close of the task "Login fix", and read the confirmation. Find the Close button inside the
   group "Controls for Login fix". The stop already released the session, so the confirmation holds
   only its question and its two buttons, with no line that says the close stops the session.

   ```bash
   S=$(bun verify browser snapshot --until-text 'group "Controls for Login fix"' --get snapshot)
   CLOSE_LINE=$(awk '/group "Controls for Login fix"/ { g = 1; match($0, /^ */); ind = RLENGTH; next } g { match($0, /^ */); if (RLENGTH <= ind) exit; if ($0 ~ /button "Close"/) { print; exit } }' <<<"$S")
   [[ $CLOSE_LINE =~ \[ref=([a-z0-9]+)\] ]]
   bun verify browser click --ref "${BASH_REMATCH[1]}"
   S=$(bun verify browser snapshot --until-text 'group "Close the task"' --until-no-text 'This also stops its coding session.' --get snapshot)
   CONFIRM=$(awk -v head='group "Close the task"' 'index($0, head) { g = 1; match($0, /^ */); ind = RLENGTH; next } g { match($0, /^ */); if (RLENGTH <= ind) exit; print }' <<<"$S")
   [[ $CONFIRM == *'Close Login fix for good?'* ]]
   [[ $(grep -c 'paragraph' <<<"$CONFIRM") -eq 1 ]]
   ```

## End state

- Step 1: "Login fix" shows in the group "Coding sessions", marked as a coding session outside
  nixie.
- Steps 2 and 3: the shown state moved to "Waiting for you" and then to "Idle", with no page load.
- Step 5: the task is `stopped`, its session row has an `unbound_at`, the `coding.stop` action
  finished with `done`, and the page offers only Close.
- Step 6: the close confirmation says nothing of stopping the session.
