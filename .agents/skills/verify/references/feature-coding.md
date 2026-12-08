# coding

The model can start a coding session in another program through the coding gateway. nixie asks
before every start, because the starter rule `ask-coding-sessions` holds each `coding.start`. Once
the user approves, nixie starts one session, binds it to a task of its own, and shows the session's
state on the tasks page as it changes. A stop of the task also stops its session.

## Sub-features

- held-start: the approvals page lists "Run coding.start (coding_start)." under "Routine". The
  button "Run coding.start" approves it.
- session-task: after the approval, a task with the coding task's name waits for the session's
  events, and shows "Idle" on its page.
- sessions-group: `/tasks` shows the region "Coding sessions", "These sessions run in another
  program, outside nixie.", and an entry per task with the line "Coding session, outside nixie:
  started by nixie · <state> · <last event>". The state reads Running, Waiting for you, Idle, Ended
  or Out of reach, and moves with no reload.
- stop: "Stop" on the task asks "Stop the task", with "This also stops its coding session.". The
  stop releases the session, and the entry reads "Stopped".
- close: "Close" on a stopped task asks to close it for good.
- held-spawn: on a start with `NIXIE_VERIFY_HOLD_SPAWNS=1`, a rule also asks before `coding.spawn`,
  so after the start's approval the spawn waits behind a card of its own.

## How a user reaches it

- Ask in the conversation for a coding session. The model calls `coding_start`.
- Open "Proposals" and approve the start, then open "Tasks".

## How to drive it

Run `up --restart` with `NIXIE_VERIFY_CODING=1`, which runs the coding gateway as a double. Queue a
reply that starts a coding task, send a message as the `chat` map says, and queue the reply for the
turn that the approval starts:

```wringer
bun verify action script-reply --text 'I asked to start the session.' --coding-task '{"name":"Login fix","brief":"Fix the login test.","repo":{"url":"https://example.net/acme/app.git","ref":"main"}}'
bun verify action script-reply --text 'Thanks, I have your answer.'
bun verify proposals --tool coding.start --waiting pending
```

Approve it on the approvals page with "Run coding.start (coding_start)." and "Run coding.start".
Then read the session and its task:

```wringer
bun verify task --name 'Login fix' --state waiting --record task.step_committed --wait-ms 15000
bun verify db query "select adapter, origin, unbound_at from coding_sessions"
bun verify browser goto /tasks
```

Move the session's state on the gateway, and watch the entry change on the open page:

```wringer
bun verify action set-session-state --state blocked
bun verify browser snapshot --wait-ms 10000 --until-text 'Waiting for you'
```

`--state done` moves it to Idle. Then press "Stop" in "Controls for Login fix" and "Stop the task",
and read `unbound_at` again.

## Gotchas

- The conversation also has a "Stop" button. Click the one inside the group "Controls for <name>",
  by its ref.
- Queue the reply for the turn after the approval before you approve, or that turn waits for one.
- A second coding check since `up` sees 2 calls of `coding.start` and 2 sessions. Run
  `up --restart`, or compare before and after.
- The gateway double reads the session's state every second or two, so give a snapshot 10 s.
