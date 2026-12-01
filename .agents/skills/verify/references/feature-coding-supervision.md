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

1. Record under this feature, then open the tasks page:

   ```bash
   bun verify use --feature coding-supervision
   bun verify browser goto /tasks
   S=$(bun verify browser snapshot --until-text 'Coding sessions' --until-text 'These sessions run in another program, outside nixie.' --until-text 'Coding session, outside nixie: started by nixie' --get snapshot)
   [[ $S == *'Login fix'* && $S =~ (Running|Idle) ]]
   bun verify judge 'The entry "Login fix" sits in the group "Coding sessions" and reads "Coding session, outside nixie: started by nixie", with its state "Running" or "Idle".'
   ```

2. Tell the coding gateway that the session waits for you. These `--state` values are session
   states. Do not run `browser goto` after this, so the next snapshot shows what the live stream
   moved. nixie reads the session's state about once a second, so the snapshot waits up to 10 s.

   ```bash
   bun verify action set-session-state --state blocked --expect-data '{"sessions":1}'
   bun verify browser snapshot --wait-ms 10000 --until-text 'Waiting for you'
   ```

3. Tell the gateway that the agent finished its turn:

   ```bash
   bun verify action set-session-state --state done --expect-data '{"sessions":1}'
   bun verify browser snapshot --wait-ms 10000 --until-text 'Idle' --until-text 'Last event'
   bun verify judge 'The entry "Login fix" reads "Idle" and shows "Last event" with a time.'
   ```

4. Press Stop of the task "Login fix", and read the confirmation. The conversation also offers Stop,
   so a click on the name alone matches both buttons. Find the Stop button inside the group
   "Controls for Login fix".

   ```bash
   S=$(bun verify browser snapshot --until-text 'Controls for Login fix' --get snapshot)
   STOP_LINE=$(awk '/group "Controls for Login fix"/ { g = 1; match($0, /^ */); ind = RLENGTH; next } g { match($0, /^ */); if (RLENGTH <= ind) exit; if ($0 ~ /button "Stop"/) { print; exit } }' <<<"$S")
   [[ $STOP_LINE =~ \[ref=([a-z0-9]+)\] ]]
   bun verify browser click --ref "${BASH_REMATCH[1]}"
   bun verify browser snapshot --until-text 'This also stops its coding session.'
   ```

5. Confirm the stop, then check the task, its session and the stop's outcome. The stop's outcome
   arrives after the task stops, as the stopped task's last record, `action.outcome`. Any status
   other than `done` means the stop failed, although `released` is 1 either way.

   ```bash
   bun verify browser click --role button --name 'Stop the task'
   bun verify task --name 'Login fix' --state stopped --record action.outcome --wait-ms 10000
   bun verify db query "select unbound_at is not null as released from coding_sessions" --wait-ms 10000 --expect-data '{"rows":[{"released":1}]}'
   bun verify db query "select json_extract(payload, '$.status') as status from records where kind = 'action.outcome' and json_extract(payload, '$.tool') = 'coding.stop'" --wait-ms 10000 --expect-data '{"rows":[{"status":"done"}]}'
   bun verify browser snapshot --until-text 'Login fix' --until-text 'Stopped' --until-text 'button "Close"' --until-no-text 'button "Restart"'
   bun verify judge 'The page still lists "Login fix" under "Coding sessions".'
   ```

6. Press Close of the task "Login fix", and read the confirmation. Find the Close button inside the
   group "Controls for Login fix". The stop already released the session, so the confirmation has no
   line that says the close stops it.

   ```bash
   S=$(bun verify browser snapshot --until-text 'Controls for Login fix' --get snapshot)
   CLOSE_LINE=$(awk '/group "Controls for Login fix"/ { g = 1; match($0, /^ */); ind = RLENGTH; next } g { match($0, /^ */); if (RLENGTH <= ind) exit; if ($0 ~ /button "Close"/) { print; exit } }' <<<"$S")
   [[ $CLOSE_LINE =~ \[ref=([a-z0-9]+)\] ]]
   bun verify browser click --ref "${BASH_REMATCH[1]}"
   bun verify browser snapshot --until-no-text 'This also stops its coding session.'
   bun verify judge 'A confirmation for the close shows, and it holds no line that says the close stops the session.'
   ```

## End state

- Step 1: "Login fix" shows in the group "Coding sessions", marked as a coding session outside
  nixie.
- Steps 2 and 3: the shown state moved to "Waiting for you" and then to "Idle", with no page load.
- Step 5: the task is `stopped`, its session row has an `unbound_at`, the `coding.stop` action
  finished with `done`, and the page offers only Close.
- Step 6: the close confirmation says nothing of stopping the session.
